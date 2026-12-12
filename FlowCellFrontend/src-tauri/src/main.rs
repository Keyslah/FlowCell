#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

mod button_document_transport;
mod button_state;
mod krita_brushes;
mod main_memory;
mod commands;
#[cfg(windows)]
mod hotkey_input_recovery;
#[cfg(windows)]
mod main_window_resize;
mod program_sources;

use commands::bindings::*;
use commands::button_hotkeys::*;
use commands::execution::*;
use commands::filesystem::*;
use commands::image_palette::*;
use commands::layouts::*;
use commands::macros::*;
use commands::program_packages::*;
use commands::programs::*;
use commands::screen_color::*;
use commands::theme_archive::*;
use commands::themes::*;
use commands::tool_packages::*;
use commands::windows::*;
use commands::windows_setup::*;

use image::imageops::FilterType;
use rfd::FileDialog;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::env;
#[cfg(windows)]
use std::ffi::c_void;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
#[cfg(windows)]
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
use tauri::Manager;
use tauri::{AppHandle, Emitter, State, WebviewWindow};
#[cfg(windows)]
use windows::Win32::Foundation::HWND as Win32Hwnd;
#[cfg(windows)]
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND,
    DWM_WINDOW_CORNER_PREFERENCE,
};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::{SetForegroundWindow, ShowWindowAsync, SW_RESTORE};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::{
    SetWindowPos, HWND_BOTTOM, HWND_NOTOPMOST, HWND_TOP, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE,
    SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_SHOWWINDOW, SW_SHOWNOACTIVATE,
};
#[cfg(windows)]
use windows_sys::Win32::Foundation::{
    CloseHandle, GetLastError, BOOL, ERROR_ALREADY_EXISTS, FILETIME, HANDLE, HWND, LPARAM, POINT,
};
#[cfg(windows)]
#[cfg(windows)]
use windows_sys::Win32::System::Threading::{
    CreateMutexW, GetProcessTimes, OpenProcess, QueryFullProcessImageNameW, ReleaseMutex, WaitForSingleObject,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
#[cfg(windows)]
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON, VK_SPACE,
};
#[cfg(windows)]
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowW, GetAncestor, GetClassNameW, GetCursorPos, GetForegroundWindow,
    GetSystemMetrics, GetWindow, GetWindowLongPtrW, GetWindowThreadProcessId, IsIconic, IsWindow,
    IsWindowVisible, SetForegroundWindow as SetForegroundWindowSys, SetWindowLongPtrW,
    ShowWindow, WindowFromPoint, GA_ROOT, GWLP_HWNDPARENT, GWL_EXSTYLE,
    GW_HWNDNEXT, SM_SWAPBUTTON, SW_RESTORE as SW_RESTORE_SYS, WS_EX_TOPMOST,
};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;
#[cfg(windows)]
const SCOPED_TOPMOST_POLL_MS: u64 = 180;
const DEFAULT_BLENDER_BRIDGE_TIMEOUT_SECONDS: u64 = 20;
const BLENDER_BRIDGE_RESPONSE_POLL_MS: u64 = 4;
const BLENDER_BRIDGE_NOT_RUNNING_MESSAGE: &str = "Open Blender first, then run the button again.";
const FLOWCELL_CONTROLLER_SCRIPT_TIMEOUT_SECONDS: u64 = 25;
#[cfg(windows)]
struct FlowCellInstanceGuard {
    handle: HANDLE,
}

#[cfg(windows)]
impl Drop for FlowCellInstanceGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = ReleaseMutex(self.handle);
            let _ = CloseHandle(self.handle);
        }
    }
}

#[cfg(windows)]
fn focus_existing_flowcell_window() {
    let mut title = flowcell_frontend_window_title().encode_utf16().collect::<Vec<_>>();
    title.push(0);
    // The other instance can still be creating its hidden main window.
    for _ in 0..1200 {
        let window = unsafe { FindWindowW(std::ptr::null(), title.as_ptr()) };
        if !window.is_null() {
            unsafe {
                let _ = ShowWindow(window, SW_RESTORE_SYS);
                let _ = SetForegroundWindowSys(window);
            }
            return;
        }
        thread::sleep(Duration::from_millis(25));
    }
}

/// Serializes a normal launch's window handover with a hidden helper's exit.
#[cfg(windows)]
fn acquire_frontend_handover_guard() -> Result<FlowCellInstanceGuard, String> {
    let mut name = format!("{}-handover", flowcell_frontend_instance_mutex())
        .encode_utf16().collect::<Vec<_>>();
    name.push(0);
    let handle = unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) };
    if handle.is_null() { return Err(format!("Cannot create frontend handover lock: {}", std::io::Error::last_os_error())); }
    let result = unsafe { WaitForSingleObject(handle, 10_000) };
    // WAIT_OBJECT_0 and WAIT_ABANDONED both grant ownership.
    if result != 0 && result != 0x80 {
        unsafe { let _ = CloseHandle(handle); }
        return Err(format!("Cannot acquire frontend handover lock: {result}"));
    }
    Ok(FlowCellInstanceGuard { handle })
}

#[cfg(windows)]
fn acquire_flowcell_instance_guard(focus_existing: bool) -> Result<Option<FlowCellInstanceGuard>, String> {
    let mut name = flowcell_frontend_instance_mutex()
        .encode_utf16()
        .collect::<Vec<_>>();
    name.push(0);
    let handle = unsafe { CreateMutexW(std::ptr::null(), 1, name.as_ptr()) };
    if handle.is_null() {
        return Err(format!(
            "Failed to create FlowCell single-instance mutex: {}",
            std::io::Error::last_os_error()
        ));
    }
    let already_exists = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
    if already_exists {
        unsafe {
            let _ = CloseHandle(handle);
        }
        if focus_existing {
            focus_existing_flowcell_window();
        }
        return Ok(None);
    }
    Ok(Some(FlowCellInstanceGuard { handle }))
}

fn main() {
    #[cfg(windows)]
    if env::args().any(|arg| arg == "--flowcell-snapshot-startup-toolsets"
        || arg.starts_with("--flowcell-startup-toolset=")) {
        // A previous backend can still send obsolete requests until restarted.
        // They must never open a normal FlowCell window.
        return;
    }
    #[cfg(windows)]
    let recovery = match hotkey_input_recovery::requested_binding_id() {
        Ok(value) => value,
        Err(error) => { hotkey_input_recovery::report_error(&error); return; }
    };
    #[cfg(windows)]
    let request = match recovery {
        Some(id) => match hotkey_input_recovery::enqueue(id) {
            Ok(path) => Some(path),
            Err(error) => { hotkey_input_recovery::report_error(&error); return; }
        },
        None => None,
    };
    #[cfg(windows)]
    let handover = if recovery.is_none() {
        match acquire_frontend_handover_guard() {
            Ok(guard) => Some(guard),
            Err(error) => { hotkey_input_recovery::report_error(&error); return; }
        }
    } else { None };
    #[cfg(windows)]
    let _instance_guard = loop {
        match acquire_flowcell_instance_guard(recovery.is_none())
            .expect("failed to initialize FlowCell single-instance protection") {
            Some(guard) => break guard,
            None if request.is_none() => return,
            None if !request.as_ref().unwrap().exists() => return,
            None => thread::sleep(Duration::from_millis(350)),
        }
    };
    #[cfg(windows)]
    if request.as_ref().is_some_and(|path| !path.exists()) { return; }
    #[cfg(windows)]
    drop(handover);

    #[cfg(windows)]
    if recovery.is_some() {
        // Do not register frontend-owned global shortcuts while this is only
        // a hidden first-use helper. Startup bindings stay owned by AHK.
        env::set_var("FLOWCELL_HOTKEY_RECOVERY", "1");
    }

    let mut context = tauri::generate_context!();
    #[cfg(windows)]
    if recovery.is_some() {
        // First-use setup may need native dialogs but must not open the main app.
        for window in &mut context.config_mut().app.windows {
            window.visible = false;
        }
    }
    if flowcell_backend_role() == "development" {
        // Tauri derives the default WebView profile for every window from this
        // identifier. Keep source windows out of the installed app's profile.
        context.config_mut().identifier.push_str(".development");
    }

    tauri::Builder::default()
        .manage(ToolSetHotkeyRegistry::default())
        .manage(ScopedTopmostRegistry::default())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    handle_tool_set_hotkey(app, shortcut, event);
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            main_memory::set_main_webview_memory_target,
            set_host_window_topmost,
            register_scoped_window_topmost,
            show_installed_page_without_focus,
            refresh_scoped_window_topmost,
            set_button_fan_expanded,
            unregister_scoped_window_topmost,
            get_scoped_window_input_state,
            refresh_frontend_host,
            get_foreground_process_info,
            forward_program_undo,
            get_native_input_snapshot,
            publish_button_hover_shapes,
            clear_button_hover_shapes,
            commands::monitor_transition::get_monitor_layout_transition,
            show_save_layout_dialog,
            show_open_layout_dialog,
            show_open_file_dialog,
            show_open_folder_dialog,
            show_save_file_dialog,
            sample_image_palette,
            pick_screen_color,
            save_tool_field_file,
            load_tool_field_file,
            resolve_tool_package_root,
            save_tool_package,
            load_tool_package,
            list_tool_packages,
            save_layout_snapshot,
            load_layout_snapshot,
            authorize_flowcell_theme_asset,
            get_flowcell_theme_directory,
            save_flowcell_theme_file,
            load_flowcell_theme_file,
            list_flowcell_themes,
            delete_flowcell_theme,
            get_theme_migration_path_map,
            get_theme_tool_descriptors,
            export_flowcell_theme_archive,
            package_flowcell_theme_archive,
            save_portable_theme,
            validate_flowcell_theme_assets,
            prepare_theme_archive_sources,
            finish_theme_archive_sources,
            read_flowcell_theme_archive,
            materialize_flowcell_theme_archive,
            program_sources::installed_page::resolve_theme_contribution,
            list_program_folders,
            get_program_git_scripts_directory,
            list_panel_folders,
            list_available_program_packages,
            preflight_add_program_plan,
            import_program_package,
            apply_add_program_plan,
            prepare_add_program_canonical_commit,
            finalize_add_program_plan,
            list_program_setup_statuses,
            get_windows_setup_requirement,
            recheck_program_setup,
            commands::blender_update::detect_blender_installations,
            commands::blender_update::install_latest_blender,
            commands::blender_update::sync_blender_installation,
            rollback_add_program_plan,
            preflight_add_panel_plan,
            apply_add_panel_plan,
            prepare_add_panel_canonical_commit,
            finalize_add_panel_plan,
            rollback_add_panel_plan,
            rename_program_folder,
            rollback_program_rename,
            finalize_program_rename,
            recover_program_rename,
            begin_program_unregistration,
            rollback_program_unregistration,
            finalize_program_unregistration,
            rename_panel_folder,
            prepare_panel_deletion,
            rollback_panel_deletion,
            finalize_panel_deletion,
            list_panel_script_files,
            load_binds_workspace,
            save_bind_shortcut,
            save_core_action_shortcut,
            save_program_action_shortcut,
            get_cursor_position,
            is_space_key_down,
            is_primary_mouse_button_down,
            list_frontend_macros,
            list_frontend_panel_macros,
            load_frontend_macro,
            load_frontend_macro_from_path,
            get_frontend_macro_directory,
            save_frontend_macro,
            delete_frontend_macro,
            run_frontend_macro,
            record_frontend_macro,
            save_macro_shortcut,
            button_state::load_button_state,
            button_state::commit_button_state,
            button_state::set_button_bootstrap_failure,
            button_state::get_button_editor_directory,
            button_state::get_button_skin_directory,
            button_state::open_button_skin_directory,
            button_state::list_button_skin_files,
            button_state::get_button_settings_directory,
            button_state::initialize_button_settings_default,
            button_state::load_button_skin_file,
            button_state::load_button_settings_default,
            button_state::load_button_settings_file,
            button_state::button_settings_file_exists,
            button_state::load_button_placement_file,
            button_state::save_button_settings_file,
            button_state::save_button_placement_file,
            button_state::update_button_settings_default,
            button_state::save_button_skin_file,
            program_sources::install::install_button_source,
            program_sources::install::toolset_package::export_installed_toolset,
            krita_brushes::start_krita_brush_watch,
            krita_brushes::pending_krita_brush_buttons,
            krita_brushes::prepare_krita_brush_button,
            krita_brushes::acknowledge_krita_brush_button,
            program_sources::install::update_button_source,
            program_sources::install::finalize_button_source_update,
            program_sources::install::rollback_button_source_update,
            program_sources::synchronize::synchronize_bundled_program_sources,
            program_sources::delete::uninstall_button_source,
            program_sources::migrate::prepare_legacy_button_bootstrap,
            run_panel_script_response,
            run_panel_button_event,
            run_toolset_action,
            query_toolset_state,
            connect_running_layout_programs,
            program_sources::execute::run_program_capability_action,
            program_sources::execute::set_program_capability_state,
            program_sources::installed_page::resolve_installed_page,
            program_sources::installed_page::run_installed_page_action,
            program_sources::installed_page::complete_installed_page_core_action,
            program_sources::installed_page::authorize_installed_page_generated_stage,
            program_sources::installed_page::discard_installed_page_generated_stage,
            program_sources::installed_page_webview::mount_installed_page_webview,
            program_sources::installed_page_webview::resize_installed_page_webview,
            program_sources::installed_page_webview::post_installed_page_webview_message,
            program_sources::installed_page_webview::unmount_installed_page_webview
        ])
        .setup(move |app| {
            initialize_runtime_paths().map_err(std::io::Error::other)?;
            if let Some(window) = app.get_webview_window("main") {
                window.set_title(flowcell_frontend_window_title()).map_err(std::io::Error::other)?;
            }
            program_sources::rename::recover_rename_transactions_on_startup()
                .map_err(std::io::Error::other)?;
            let recovered_program_renames =
                button_state::recover_program_rename_transactions_on_startup()
                    .map_err(std::io::Error::other)?;
            if recovered_program_renames > 0 {
                restart_flowcell_headless_backend().map_err(std::io::Error::other)?;
            }
            program_sources::install::recover_install_transactions_on_startup()
                .map_err(std::io::Error::other)?;
            button_state::recover_button_source_transactions_on_startup()
                .map_err(std::io::Error::other)?;
            program_sources::pending_install::recover_pending_canonical_installs_on_startup(
                app.handle(),
            )
            .map_err(std::io::Error::other)?;
            program_sources::installed_page::recover_generated_stage_cleanup_journals_on_startup()
                .map_err(std::io::Error::other)?;
            let recovered_deletions = recover_delete_lifecycle_transactions_on_startup()
                .map_err(std::io::Error::other)?;
            if recovered_deletions > 0 {
                restart_flowcell_headless_backend().map_err(std::io::Error::other)?;
            }
            recover_add_program_transactions_on_startup(app.handle())
                .map_err(std::io::Error::other)?;
            recover_add_panel_transactions_on_startup().map_err(std::io::Error::other)?;
            if let Err(error) = migrate_theme_libraries_on_startup() {
                append_flowcell_local_log("themes.log", &format!("Theme migration will resume on next startup: {error}"));
            }
            if let Err(error) = retire_old_flowcell_content_on_startup() {
                append_flowcell_local_log("themes.log", &format!("Retired themes and skins will be removed on next startup: {error}"));
            }
            match button_state::refresh_button_descriptions_from_scripts_on_startup() {
                Ok(0) => {}
                Ok(count) => append_flowcell_local_log("button_descriptions.log", &format!("Updated {count} Button descriptions from their scripts.")),
                Err(error) => append_flowcell_local_log("button_descriptions.log", &format!("Button descriptions will be read from their scripts on next startup: {error}")),
            }
            start_flowcell_backend().map_err(std::io::Error::other)?;

            #[cfg(windows)]
            hotkey_input_recovery::start_worker(app.handle().clone(), recovery.is_some());

            if let Err(error) = synchronize_tool_set_hotkeys(app.handle()) {
                let message =
                    format!("Tool Set hotkeys could not be synchronized at startup: {error}");
                eprintln!("{message}");
                append_flowcell_local_log("child_hotkeys.log", &message);
            }

            #[cfg(windows)]
            if let Some(window) = app.get_webview_window("main") {
                apply_square_corner_preference(&window);
                main_window_resize::install(&window).map_err(std::io::Error::other)?;
            }

            #[cfg(windows)]
            {
                let registry = app.state::<ScopedTopmostRegistry>().inner().clone();
                start_scoped_topmost_worker(app.handle().clone(), registry);
                start_native_input_worker(app.handle().clone());
            }

            Ok(())
        })
        .run(context)
        .expect("failed to run FlowCell");
}
