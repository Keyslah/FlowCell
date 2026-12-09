use crate::*;

#[cfg(windows)]
use windows_sys::Win32::Foundation::{
    ERROR_BROKEN_PIPE, ERROR_IO_PENDING, GENERIC_READ, GENERIC_WRITE, INVALID_HANDLE_VALUE,
    WAIT_TIMEOUT,
};
#[cfg(windows)]
use windows_sys::Win32::Storage::FileSystem::{
    CreateFileW, ReadFile, WriteFile, FILE_ATTRIBUTE_NORMAL, FILE_FLAG_OVERLAPPED, OPEN_EXISTING,
};
#[cfg(windows)]
use windows_sys::Win32::System::Threading::CreateEventW;
#[cfg(windows)]
use windows_sys::Win32::System::IO::{
    CancelIoEx, GetOverlappedResult, GetOverlappedResultEx, OVERLAPPED,
};

pub(crate) static BLENDER_BRIDGE_REQUEST_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
pub(crate) static FUSION_BRIDGE_REQUEST_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
const BLENDER_THEME_APPLY_TIMEOUT_SECONDS: u64 = 20;
static BUTTON_INPUT_SETUP_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn lock_blender_bridge_request(
    lock: &Mutex<()>,
    deadline: Option<Instant>,
    skip_if_busy: bool,
) -> Result<std::sync::MutexGuard<'_, ()>, String> {
    if deadline.is_none() && !skip_if_busy {
        return lock.lock()
            .map_err(|_| "Blender bridge request lock was poisoned.".to_string());
    }
    loop {
        if deadline.is_some_and(|limit| Instant::now() >= limit) {
            return Err("FLOWCELL_THEME_NOT_STARTED: Blender Theme could not start within 20 seconds because another request is running. No Theme request was sent.".into());
        }
        match lock.try_lock() {
            Ok(guard) => return Ok(guard),
            Err(std::sync::TryLockError::Poisoned(_)) => {
                return Err("Blender bridge request lock was poisoned.".into());
            }
            Err(std::sync::TryLockError::WouldBlock) if skip_if_busy => {
                return Err("Blender bridge status request skipped because another request is running.".into());
            }
            Err(std::sync::TryLockError::WouldBlock) => {
                thread::sleep(Duration::from_millis(BLENDER_BRIDGE_RESPONSE_POLL_MS));
            }
        }
    }
}

const DEFAULT_FUSION_BRIDGE_TIMEOUT_SECONDS: u64 = 20;
const FUSION_BRIDGE_RESPONSE_POLL_MS: u64 = 4;
const FUSION_BRIDGE_NOT_RUNNING_MESSAGE: &str =
    "Open Fusion 360 with the FlowCell add-in enabled, then run the button again.";

#[cfg(windows)]
const ILLUSTRATOR_BRIDGE_PIPE_PATH: &str = r"\\.\pipe\FlowCell.Illustrator.Bridge.v2";
#[cfg(windows)]
const ILLUSTRATOR_BRIDGE_PROTOCOL_VERSION: u64 = 2;
#[cfg(windows)]
const ILLUSTRATOR_BRIDGE_STARTUP_WAIT_MS: u64 = 4_000;
#[cfg(windows)]
const ILLUSTRATOR_BRIDGE_ACTION_WAIT_MS: u64 = 25_000;
#[cfg(windows)]
const ILLUSTRATOR_BRIDGE_POLL_MS: u64 = 40;
#[cfg(windows)]
const ILLUSTRATOR_BRIDGE_MAX_RESPONSE_BYTES: usize = 1024 * 1024;
#[cfg(windows)]
const ILLUSTRATOR_BRIDGE_COMPLETION_RESPONSE_WAIT_MS: u64 = 10 * 60 * 1_000;
#[cfg(windows)]
const ILLUSTRATOR_BRIDGE_READ_BUFFER_BYTES: usize = 8 * 1024;
#[cfg(windows)]
static ILLUSTRATOR_BRIDGE_START_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
#[cfg(windows)]
static ILLUSTRATOR_BRIDGE_PREWARM_IN_PROGRESS: AtomicBool = AtomicBool::new(false);
#[cfg(windows)]
const WINDOWS_ERROR_PIPE_BUSY: i32 = 231;

#[derive(Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PanelScriptChildRecord {
    pub(crate) slot: String,
    pub(crate) label: String,
    pub(crate) tooltip: String,
}

#[derive(Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PanelButtonEventActionRecord {
    #[serde(rename = "type", default, skip_serializing_if = "String::is_empty")]
    pub(crate) action_type: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) action: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) data: Option<Value>,
}

pub(crate) type PanelButtonEventsRecord = BTreeMap<String, PanelButtonEventActionRecord>;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PanelScriptFileRecord {
    pub(crate) file_name: String,
    pub(crate) label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) tooltip: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) execution_target: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) bridge_action: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) bridge_data: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) events: Option<PanelButtonEventsRecord>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) children: Option<Vec<PanelScriptChildRecord>>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BlenderAutomationConfig {
    #[serde(default)]
    pub(crate) bridge_folder: String,
    pub(crate) response_timeout_seconds: Option<u64>,
    #[serde(default)]
    pub(crate) custom_actions_file_name: String,
    #[serde(default)]
    pub(crate) addon_actions_file_name: String,
    #[serde(default)]
    pub(crate) addon_bridge_file_name: String,
    #[serde(default)]
    pub(crate) addon_display_name: String,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BlenderBridgeConfigFile {
    #[serde(default)]
    pub(crate) automation: BlenderAutomationConfig,
}

pub(crate) fn write_last_action_status_message(message: &str) {
    let Ok(local_root) = resolve_flowcell_local_root() else {
        return;
    };
    let status_path = local_root.join("logs").join("last_action_status.txt");
    if let Some(parent) = status_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(status_path, message);
}

pub(crate) fn resolve_blender_config_path() -> Result<PathBuf, String> {
    let repo_root = resolve_repo_root().ok_or_else(|| {
        "FlowCell repo root could not be resolved for Blender config.".to_string()
    })?;
    let local_config_path = resolve_flowcell_local_root()?
        .join("private")
        .join("blender.config.local.json");
    if local_config_path.is_file() {
        return Ok(local_config_path);
    }

    let repo_config_path = resolve_programs_root()?
        .join("Blender")
        .join("config.json");
    if repo_config_path.is_file() {
        return Ok(repo_config_path);
    }

    Ok(repo_root.join("Blender").join("config.json"))
}

pub(crate) fn read_blender_bridge_config() -> Result<BlenderAutomationConfig, String> {
    let config_path = resolve_blender_config_path()?;
    let raw = fs::read_to_string(&config_path).map_err(|error| {
        format!(
            "Blender config not found at {}: {error}",
            config_path.display()
        )
    })?;
    let mut config = serde_json::from_str::<BlenderBridgeConfigFile>(&raw).map_err(|error| {
        format!(
            "Blender config at {} is not valid JSON: {error}",
            config_path.display()
        )
    })?;
    if config.automation.response_timeout_seconds.is_none() {
        config.automation.response_timeout_seconds = Some(DEFAULT_BLENDER_BRIDGE_TIMEOUT_SECONDS);
    }
    Ok(config.automation)
}

pub(crate) fn resolve_blender_bridge_leaf_name(config: &BlenderAutomationConfig) -> String {
    let configured_bridge_root = config.bridge_folder.trim();
    if !configured_bridge_root.is_empty() {
        if let Some(file_name) = Path::new(configured_bridge_root).file_name() {
            let leaf_name = file_name.to_string_lossy().trim().to_string();
            if !leaf_name.is_empty() {
                return leaf_name;
            }
        }
    }

    let signals = [
        config.custom_actions_file_name.as_str(),
        config.addon_actions_file_name.as_str(),
        config.addon_bridge_file_name.as_str(),
        config.addon_display_name.as_str(),
    ]
    .join(" ")
    .to_ascii_lowercase();

    if signals.contains("flowcell") {
        "blender_bridge_flowcell".to_string()
    } else {
        "blender_bridge".to_string()
    }
}

pub(crate) fn resolve_blender_bridge_root(config: &BlenderAutomationConfig) -> Option<PathBuf> {
    let configured_bridge_root = config.bridge_folder.trim();
    if !configured_bridge_root.is_empty() {
        return Some(PathBuf::from(configured_bridge_root));
    }

    let blender_appdata_root = env::var_os("APPDATA")
        .map(PathBuf::from)?
        .join("Blender Foundation")
        .join("Blender");
    if !blender_appdata_root.is_dir() {
        return None;
    }

    let bridge_leaf_name = resolve_blender_bridge_leaf_name(config);
    let mut version_directories = fs::read_dir(&blender_appdata_root)
        .ok()?
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| {
            let file_type = entry.file_type().ok()?;
            if !file_type.is_dir() {
                return None;
            }
            Some(entry.path())
        })
        .collect::<Vec<_>>();
    version_directories.sort();
    version_directories.reverse();

    for version_directory in &version_directories {
        let candidate = version_directory
            .join("scripts")
            .join("addons")
            .join(&bridge_leaf_name);
        if candidate.is_dir() {
            return Some(candidate);
        }
    }

    version_directories.first().map(|version_directory| {
        version_directory
            .join("scripts")
            .join("addons")
            .join(bridge_leaf_name)
    })
}

pub(crate) fn resolve_blender_bridge_runtime_status_file_name(bridge_root: &Path) -> &'static str {
    match bridge_root
        .file_name()
        .map(|value| value.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default()
        .as_str()
    {
        "blender_bridge_flowcell" => "flowcell_bridge_runtime_status.json",
        _ => "flowcell_bridge_runtime_status.json",
    }
}

pub(crate) fn read_blender_bridge_runtime_pid(bridge_root: &Path) -> Option<u32> {
    let status_path =
        bridge_root.join(resolve_blender_bridge_runtime_status_file_name(bridge_root));
    let raw = fs::read_to_string(status_path).ok()?;
    let payload = serde_json::from_str::<Value>(&raw).ok()?;
    let pid_value = payload
        .get("last_event")
        .and_then(|value| value.get("pid"))
        .and_then(|value| value.as_u64())?;
    u32::try_from(pid_value).ok()
}

pub(crate) fn fusion_addin_root_candidates(application_data_root: &Path) -> Vec<PathBuf> {
    vec![
        application_data_root
            .join("Autodesk")
            .join("Autodesk Fusion 360")
            .join("API")
            .join("AddIns")
            .join("FlowCellFusionBridge"),
        application_data_root
            .join("Autodesk")
            .join("Autodesk Fusion")
            .join("API")
            .join("AddIns")
            .join("FlowCellFusionBridge"),
        application_data_root
            .join("Autodesk")
            .join("FusionAddins")
            .join("FlowCellFusionBridge"),
    ]
}

pub(crate) fn resolve_fusion_addin_root() -> Option<PathBuf> {
    let application_data_root = env::var_os("APPDATA").map(PathBuf::from)?;
    fusion_addin_root_candidates(&application_data_root)
        .into_iter()
        .find(|candidate| candidate.is_dir())
}

pub(crate) fn resolve_fusion_bridge_root() -> Option<PathBuf> {
    resolve_fusion_addin_root().map(|root| root.join("Bridge"))
}

fn fusion_runtime_status_process_id(status_path: &Path) -> Option<u32> {
    let directory_process_id = status_path
        .parent()?
        .file_name()?
        .to_string_lossy()
        .parse::<u32>()
        .ok()?;
    let raw = fs::read_to_string(status_path).ok()?;
    let payload = serde_json::from_str::<Value>(&raw).ok()?;
    let recorded_process_id = payload
        .get("pid")
        .or_else(|| payload.get("processId"))
        .and_then(Value::as_u64)
        .or_else(|| {
            payload
                .get("last_event")
                .and_then(|value| value.get("pid"))
                .and_then(Value::as_u64)
        })
        .and_then(|value| u32::try_from(value).ok())
        .unwrap_or(directory_process_id);
    (recorded_process_id == directory_process_id).then_some(directory_process_id)
}

pub(crate) fn read_fusion_bridge_runtime_process_ids(bridge_root: &Path) -> Vec<u32> {
    let mut process_ids = fs::read_dir(bridge_root)
        .ok()
        .into_iter()
        .flat_map(|entries| entries.filter_map(Result::ok))
        .filter_map(|entry| entry.file_type().ok()?.is_dir().then_some(entry.path()))
        .filter_map(|directory| {
            fusion_runtime_status_process_id(&directory.join("runtime_status.json"))
        })
        .collect::<Vec<_>>();
    process_ids.sort_unstable_by(|left, right| right.cmp(left));
    process_ids.dedup();
    process_ids
}

pub(crate) fn build_blender_bridge_request_id() -> String {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    format!(
        "flowcell-{pid}-{secs}-{nanos}",
        pid = std::process::id(),
        secs = timestamp.as_secs(),
        nanos = timestamp.subsec_nanos()
    )
}

pub(crate) fn wait_for_blender_bridge_response(
    response_path: &Path,
    request_id: &str,
    timeout: Duration,
    mut dialog_is_open: impl FnMut() -> bool,
) -> Option<Value> {
    let mut deadline = Instant::now() + timeout;
    let mut next_dialog_check = Instant::now();
    loop {
        let now = Instant::now();
        if now >= next_dialog_check {
            // Native script prompts run on Blender's UI thread. Give the action
            // its normal completion budget after the user answers the prompt.
            if dialog_is_open() {
                deadline = now + timeout;
            }
            next_dialog_check = now + timeout.min(Duration::from_millis(100));
        }
        if now >= deadline {
            return None;
        }
        if let Ok(raw) = fs::read_to_string(response_path) {
            if let Ok(response) = serde_json::from_str::<Value>(&raw) {
                let response_id = response
                    .get("id")
                    .and_then(|value| value.as_str())
                    .unwrap_or_default();
                if response_id.eq(request_id) {
                    return Some(response);
                }
            }
        }
        thread::sleep(Duration::from_millis(BLENDER_BRIDGE_RESPONSE_POLL_MS));
    }

}

#[cfg(windows)]
fn blender_process_has_visible_dialog(target_process_id: u32) -> bool {
    struct DialogSearch {
        process_id: u32,
        found: bool,
    }
    unsafe extern "system" fn find_dialog(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let search = &mut *(lparam as *mut DialogSearch);
        let mut process_id = 0;
        GetWindowThreadProcessId(hwnd, &mut process_id);
        if process_id == search.process_id && IsWindowVisible(hwnd) != 0 {
            let mut class_name = [0u16; 32];
            let length = GetClassNameW(hwnd, class_name.as_mut_ptr(), class_name.len() as i32);
            if length > 0 && String::from_utf16_lossy(&class_name[..length as usize]) == "#32770" {
                search.found = true;
                return 0;
            }
        }
        1
    }
    let mut search = DialogSearch { process_id: target_process_id, found: false };
    unsafe { EnumWindows(Some(find_dialog), &mut search as *mut DialogSearch as LPARAM); }
    search.found
}

#[cfg(not(windows))]
fn blender_process_has_visible_dialog(_target_process_id: u32) -> bool {
    false
}

fn fusion_bridge_response_matches_request(response: &Value, request_id: &str) -> bool {
    response
        .get("requestId")
        .or_else(|| response.get("id"))
        .and_then(Value::as_str)
        .is_some_and(|value| value == request_id)
}

pub(crate) fn wait_for_fusion_bridge_response(
    response_path: &Path,
    request_id: &str,
    timeout: Duration,
) -> Option<Value> {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if let Ok(raw) = fs::read_to_string(response_path) {
            if let Ok(response) = serde_json::from_str::<Value>(&raw) {
                if fusion_bridge_response_matches_request(&response, request_id) {
                    return Some(response);
                }
            }
        }
        thread::sleep(Duration::from_millis(FUSION_BRIDGE_RESPONSE_POLL_MS));
    }
    None
}

#[cfg(windows)]
fn publish_fusion_bridge_request(staged_path: &Path, request_path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };

    let staged = staged_path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect::<Vec<_>>();
    let request = request_path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect::<Vec<_>>();
    let replaced = unsafe {
        MoveFileExW(
            staged.as_ptr(),
            request.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if replaced == 0 {
        return Err(format!(
            "Failed to publish Fusion bridge request at {}: {}",
            request_path.display(),
            std::io::Error::last_os_error()
        ));
    }
    Ok(())
}

#[cfg(not(windows))]
fn publish_fusion_bridge_request(staged_path: &Path, request_path: &Path) -> Result<(), String> {
    fs::rename(staged_path, request_path).map_err(|error| {
        format!(
            "Failed to publish Fusion bridge request at {}: {error}",
            request_path.display()
        )
    })
}

pub(crate) fn did_blender_bridge_response_succeed(response: &Value) -> bool {
    did_bridge_response_succeed(response)
}

pub(crate) fn did_bridge_response_succeed(response: &Value) -> bool {
    let normalized_status = response
        .get("status")
        .and_then(|value| value.as_str())
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    normalized_status.is_empty()
        || matches!(normalized_status.as_str(), "ok" | "finished" | "success")
}

pub(crate) fn extract_blender_bridge_response_message(response: &Value) -> String {
    extract_bridge_response_message(response, "Blender")
}

pub(crate) fn extract_bridge_response_message(response: &Value, bridge_label: &str) -> String {
    response
        .get("display")
        .and_then(|value| value.as_str())
        .filter(|value| !value.trim().is_empty())
        .or_else(|| {
            response
                .get("message")
                .and_then(|value| value.as_str())
                .filter(|value| !value.trim().is_empty())
        })
        .map(|value| value.trim().to_string())
        .unwrap_or_else(|| format!("{bridge_label} action completed."))
}

pub(crate) fn normalize_panel_button_event_name(name: &str) -> Option<String> {
    let normalized = name
        .trim()
        .replace(['_', '-', ' '], "")
        .to_ascii_lowercase();
    match normalized.as_str() {
        "click" => Some("click".to_string()),
        "doubleclick" => Some("doubleClick".to_string()),
        "contextmenu" | "rightclick" => Some("contextMenu".to_string()),
        "hoverenter" | "pointerenter" | "mouseenter" => Some("hoverEnter".to_string()),
        "hoverleave" | "pointerleave" | "mouseleave" => Some("hoverLeave".to_string()),
        "pressdown" | "pointerdown" | "mousedown" => Some("pressDown".to_string()),
        "pressup" | "pointerup" | "mouseup" | "pointercancel" | "mousecancel" => {
            Some("pressUp".to_string())
        }
        "focus" => Some("focus".to_string()),
        "blur" => Some("blur".to_string()),
        _ => None,
    }
}

pub(crate) fn resolve_flowcell_backend_script_path() -> Result<PathBuf, String> {
    let repo_root = resolve_repo_root().ok_or_else(|| {
        "FlowCell repo root could not be resolved for backend execution.".to_string()
    })?;
    let backend_script_path = repo_root
        .join("flowcellbackend")
        .join("FlowCellBackend.ahk");
    if backend_script_path.is_file() {
        Ok(backend_script_path)
    } else {
        Err(format!(
            "FlowCell backend adapter was not found at {}.",
            backend_script_path.display()
        ))
    }
}

pub(crate) fn resolve_flowcell_command_backend_script_path() -> Result<PathBuf, String> {
    let repo_root = resolve_repo_root().ok_or_else(|| {
        "FlowCell repo root could not be resolved for command backend execution.".to_string()
    })?;
    let backend_path = repo_root
        .join("flowcellbackend")
        .join("FlowCellCommandBackend.ps1");
    if backend_path.is_file() {
        Ok(backend_path)
    } else {
        Err(format!(
            "FlowCell command backend was not found at {}.",
            backend_path.display()
        ))
    }
}

pub(crate) fn resolve_flowcell_backend_start_helper_path() -> Result<PathBuf, String> {
    let repo_root = resolve_repo_root().ok_or_else(|| {
        "FlowCell repo root could not be resolved for backend launch.".to_string()
    })?;
    let launcher_path = repo_root
        .join("flowcellbackend")
        .join("helpers")
        .join("Start-FlowCellBackend.ps1");
    if launcher_path.is_file() {
        Ok(launcher_path)
    } else {
        Err(format!(
            "FlowCell backend launcher was not found at {}.",
            launcher_path.display()
        ))
    }
}

pub(crate) fn resolve_flowcell_autohotkey_exe_path() -> Result<PathBuf, String> {
    let repo_root = resolve_repo_root()
        .ok_or_else(|| "FlowCell repo root could not be resolved for AutoHotkey.".to_string())?;
    let flowcell_root = repo_root.join("flowcellbackend");
    let candidates = [
        flowcell_root.join("runtime").join("AutoHotkey64.exe"),
        flowcell_root.join("runtime").join("AutoHotkey.exe"),
        flowcell_root
            .join("local")
            .join("bin")
            .join("AutoHotkey64.exe"),
        flowcell_root
            .join("local")
            .join("bin")
            .join("AutoHotkey.exe"),
        PathBuf::from(r"C:\Program Files\AutoHotkey\v2\AutoHotkey64.exe"),
        PathBuf::from(r"C:\Program Files\AutoHotkey\v2\AutoHotkey.exe"),
        PathBuf::from(r"C:\Program Files\AutoHotkey\AutoHotkey64.exe"),
        PathBuf::from(r"C:\Program Files\AutoHotkey\AutoHotkey.exe"),
    ];

    candidates
        .into_iter()
        .find(|candidate| candidate.is_file())
        .ok_or_else(|| {
            "AutoHotkey v2 runtime was not found for FlowCell backend execution.".to_string()
        })
}

pub(crate) fn read_last_action_status_message() -> Option<String> {
    let status_path = resolve_flowcell_local_root()
        .ok()?
        .join("logs")
        .join("last_action_status.txt");
    let message = fs::read_to_string(status_path).ok()?;
    let trimmed = message.trim().to_string();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

pub(crate) fn append_flowcell_local_log(file_name: &str, message: &str) {
    let Ok(local_root) = resolve_flowcell_local_root() else {
        return;
    };
    let log_root = local_root.join("logs");
    if fs::create_dir_all(&log_root).is_err() {
        return;
    }
    let log_path = log_root.join(file_name);
    let Ok(mut file) = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
    else {
        return;
    };
    let _ = writeln!(file, "[{}] {}", current_timestamp_string(), message);
}

pub(crate) fn build_flowcell_controller_script_command(
    script_path: &Path,
    program_key: &str,
    pipe_output: bool,
) -> Result<Command, String> {
    let backend_script_path = resolve_flowcell_backend_script_path()?;
    let ahk_exe = resolve_flowcell_autohotkey_exe_path()?;
    let flowcell_root = backend_script_path
        .parent()
        .ok_or_else(|| "FlowCell backend root could not be resolved.".to_string())?;

    let mut command = build_gated_autohotkey_command(&ahk_exe, flowcell_root, &[
        "/ErrorStdOut".into(),
        backend_script_path.to_string_lossy().into_owned(),
        format!("--backend-role={}", flowcell_backend_role()),
        format!("--run-script-path={}", script_path.display()),
        format!("--run-script-program={program_key}"),
        "--run-script-program-tab-id=0".into(),
    ])?;

    if pipe_output {
        command.stdout(Stdio::piped()).stderr(Stdio::piped());
    } else {
        command.stdout(Stdio::null()).stderr(Stdio::null());
    }

    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);

    Ok(command)
}

fn autohotkey_arguments_hex(arguments: &[String]) -> Result<String, String> {
    let json = serde_json::to_vec(arguments).map_err(|error| error.to_string())?;
    Ok(json.iter().map(|byte| format!("{byte:02x}")).collect())
}

fn build_gated_autohotkey_command(
    executable: &Path,
    working_directory: &Path,
    arguments: &[String],
) -> Result<Command, String> {
    let root = resolve_repo_root().ok_or("FlowCell resource root could not be resolved.")?;
    let helper = root.join("flowcellbackend/helpers/Start-FlowCellAutoHotkey.ps1");
    if !helper.is_file() {
        return Err(format!("AutoHotkey launch helper was not found at {}.", helper.display()));
    }
    let mut command = Command::new(resolve_powershell_path());
    command.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
        .arg(windows_child_process_path(&helper))
        .arg("-ExecutablePath").arg(windows_child_process_path(executable))
        .arg("-ArgumentsHex").arg(autohotkey_arguments_hex(arguments)?)
        .arg("-WorkingDirectory").arg(windows_child_process_path(working_directory));
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);
    Ok(command)
}

#[cfg(windows)]
enum IllustratorBridgeSendFailure {
    Busy(String),
    Unavailable(String),
    Failed(String),
}

#[cfg(windows)]
struct IllustratorBridgeHandle(HANDLE);

#[cfg(windows)]
impl Drop for IllustratorBridgeHandle {
    fn drop(&mut self) {
        if !self.0.is_null() && self.0 != INVALID_HANDLE_VALUE {
            unsafe {
                let _ = CloseHandle(self.0);
            }
        }
    }
}

#[cfg(windows)]
#[derive(Debug)]
enum IllustratorBridgeIoFailure {
    BrokenPipe,
    TimedOut,
    Failed(std::io::Error),
}

#[cfg(windows)]
fn illustrator_bridge_response_timeout(request: &Value) -> Duration {
    let command = request
        .get("command")
        .and_then(Value::as_str)
        .unwrap_or("run");
    if command == "ping" {
        return Duration::from_millis(ILLUSTRATOR_BRIDGE_STARTUP_WAIT_MS);
    }
    if command == "run"
        && request
            .get("wait")
            .and_then(Value::as_bool)
            .unwrap_or(false)
    {
        return Duration::from_millis(ILLUSTRATOR_BRIDGE_COMPLETION_RESPONSE_WAIT_MS);
    }
    Duration::from_millis(ILLUSTRATOR_BRIDGE_ACTION_WAIT_MS)
}

#[cfg(windows)]
fn open_illustrator_bridge_pipe(
    pipe_path: &str,
) -> Result<IllustratorBridgeHandle, std::io::Error> {
    let mut wide_path = pipe_path.encode_utf16().collect::<Vec<_>>();
    wide_path.push(0);
    let handle = unsafe {
        CreateFileW(
            wide_path.as_ptr(),
            GENERIC_READ | GENERIC_WRITE,
            0,
            std::ptr::null(),
            OPEN_EXISTING,
            FILE_ATTRIBUTE_NORMAL | FILE_FLAG_OVERLAPPED,
            std::ptr::null_mut(),
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        Err(std::io::Error::last_os_error())
    } else {
        Ok(IllustratorBridgeHandle(handle))
    }
}

#[cfg(windows)]
fn create_illustrator_bridge_overlapped(
) -> Result<(IllustratorBridgeHandle, OVERLAPPED), IllustratorBridgeIoFailure> {
    let event = unsafe { CreateEventW(std::ptr::null(), 1, 0, std::ptr::null()) };
    if event.is_null() {
        return Err(IllustratorBridgeIoFailure::Failed(
            std::io::Error::last_os_error(),
        ));
    }
    let event = IllustratorBridgeHandle(event);
    let mut overlapped = unsafe { std::mem::zeroed::<OVERLAPPED>() };
    overlapped.hEvent = event.0;
    Ok((event, overlapped))
}

#[cfg(windows)]
fn illustrator_bridge_io_failure_from_last_error() -> IllustratorBridgeIoFailure {
    let error = std::io::Error::last_os_error();
    if error.raw_os_error() == Some(ERROR_BROKEN_PIPE as i32) {
        IllustratorBridgeIoFailure::BrokenPipe
    } else {
        IllustratorBridgeIoFailure::Failed(error)
    }
}

#[cfg(windows)]
fn cancel_illustrator_bridge_io(handle: HANDLE, overlapped: &OVERLAPPED) {
    unsafe {
        let _ = CancelIoEx(handle, overlapped);
        let mut ignored = 0u32;
        let _ = GetOverlappedResult(handle, overlapped, &mut ignored, 1);
    }
}

#[cfg(windows)]
fn complete_illustrator_bridge_io(
    handle: HANDLE,
    overlapped: &OVERLAPPED,
    started: BOOL,
    deadline: Instant,
) -> Result<u32, IllustratorBridgeIoFailure> {
    let mut transferred = 0u32;
    if started != 0 {
        let completed = unsafe { GetOverlappedResult(handle, overlapped, &mut transferred, 0) };
        return if completed != 0 {
            Ok(transferred)
        } else {
            Err(illustrator_bridge_io_failure_from_last_error())
        };
    }

    let start_error = std::io::Error::last_os_error();
    if start_error.raw_os_error() != Some(ERROR_IO_PENDING as i32) {
        return if start_error.raw_os_error() == Some(ERROR_BROKEN_PIPE as i32) {
            Err(IllustratorBridgeIoFailure::BrokenPipe)
        } else {
            Err(IllustratorBridgeIoFailure::Failed(start_error))
        };
    }

    let Some(remaining) = deadline.checked_duration_since(Instant::now()) else {
        cancel_illustrator_bridge_io(handle, overlapped);
        return Err(IllustratorBridgeIoFailure::TimedOut);
    };
    let timeout_ms = remaining.as_millis().max(1).min(u32::MAX as u128) as u32;
    let completed =
        unsafe { GetOverlappedResultEx(handle, overlapped, &mut transferred, timeout_ms, 0) };
    if completed != 0 {
        return Ok(transferred);
    }
    let error = std::io::Error::last_os_error();
    if error.raw_os_error() == Some(WAIT_TIMEOUT as i32) {
        cancel_illustrator_bridge_io(handle, overlapped);
        Err(IllustratorBridgeIoFailure::TimedOut)
    } else if error.raw_os_error() == Some(ERROR_BROKEN_PIPE as i32) {
        Err(IllustratorBridgeIoFailure::BrokenPipe)
    } else {
        Err(IllustratorBridgeIoFailure::Failed(error))
    }
}

#[cfg(windows)]
fn illustrator_bridge_io_error(
    failure: IllustratorBridgeIoFailure,
    operation: &str,
    request_id: &str,
    timeout: Duration,
) -> IllustratorBridgeSendFailure {
    match failure {
        IllustratorBridgeIoFailure::TimedOut => IllustratorBridgeSendFailure::Failed(format!(
            "Illustrator bridge response timed out after {} seconds for request '{request_id}' while {operation}. The local pipe operation was cancelled; Illustrator may still be completing the action.",
            timeout.as_secs()
        )),
        // The bridge dispatches only after it has read one complete newline-
        // terminated request. A broken pipe during the write therefore did
        // not acknowledge this request and can safely use the existing
        // reconnect/start path. A broken pipe while reading remains terminal:
        // Illustrator may already have performed a mutating action.
        IllustratorBridgeIoFailure::BrokenPipe if operation == "writing the request" => {
            IllustratorBridgeSendFailure::Unavailable(format!(
                "Illustrator bridge closed the pipe while {operation} for request '{request_id}'."
            ))
        }
        IllustratorBridgeIoFailure::BrokenPipe => IllustratorBridgeSendFailure::Failed(format!(
            "Illustrator bridge closed the pipe while {operation} for request '{request_id}'."
        )),
        IllustratorBridgeIoFailure::Failed(error) => IllustratorBridgeSendFailure::Failed(
            format!("Illustrator bridge failed while {operation} for request '{request_id}': {error}"),
        ),
    }
}

#[cfg(windows)]
fn write_illustrator_bridge_request(
    pipe: &IllustratorBridgeHandle,
    request_line: &[u8],
    deadline: Instant,
) -> Result<(), IllustratorBridgeIoFailure> {
    let mut written = 0usize;
    while written < request_line.len() {
        let (_event, mut overlapped) = create_illustrator_bridge_overlapped()?;
        let remaining = &request_line[written..];
        let byte_count = u32::try_from(remaining.len()).map_err(|_| {
            IllustratorBridgeIoFailure::Failed(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "Illustrator bridge request is too large.",
            ))
        })?;
        let started = unsafe {
            WriteFile(
                pipe.0,
                remaining.as_ptr(),
                byte_count,
                std::ptr::null_mut(),
                &mut overlapped,
            )
        };
        let transferred = complete_illustrator_bridge_io(pipe.0, &overlapped, started, deadline)?;
        if transferred == 0 {
            return Err(IllustratorBridgeIoFailure::Failed(std::io::Error::new(
                std::io::ErrorKind::WriteZero,
                "Illustrator bridge accepted no request bytes.",
            )));
        }
        written += transferred as usize;
    }
    Ok(())
}

#[cfg(windows)]
fn read_illustrator_bridge_response(
    pipe: &IllustratorBridgeHandle,
    deadline: Instant,
) -> Result<String, IllustratorBridgeIoFailure> {
    let mut response = Vec::<u8>::new();
    loop {
        if response.len() > ILLUSTRATOR_BRIDGE_MAX_RESPONSE_BYTES {
            return Err(IllustratorBridgeIoFailure::Failed(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                format!(
                    "Illustrator bridge response exceeded {ILLUSTRATOR_BRIDGE_MAX_RESPONSE_BYTES} bytes."
                ),
            )));
        }
        let remaining_capacity = ILLUSTRATOR_BRIDGE_MAX_RESPONSE_BYTES + 1 - response.len();
        let mut buffer = [0u8; ILLUSTRATOR_BRIDGE_READ_BUFFER_BYTES];
        let read_capacity = remaining_capacity.min(buffer.len());
        let (_event, mut overlapped) = create_illustrator_bridge_overlapped()?;
        let started = unsafe {
            ReadFile(
                pipe.0,
                buffer.as_mut_ptr(),
                read_capacity as u32,
                std::ptr::null_mut(),
                &mut overlapped,
            )
        };
        let transferred =
            match complete_illustrator_bridge_io(pipe.0, &overlapped, started, deadline) {
                Ok(transferred) => transferred as usize,
                Err(IllustratorBridgeIoFailure::BrokenPipe) if !response.is_empty() => break,
                Err(failure) => return Err(failure),
            };
        if transferred == 0 {
            break;
        }
        response.extend_from_slice(&buffer[..transferred]);
        if let Some(line_end) = response.iter().position(|byte| *byte == b'\n') {
            response.truncate(line_end);
            break;
        }
    }
    if response.len() > ILLUSTRATOR_BRIDGE_MAX_RESPONSE_BYTES {
        return Err(IllustratorBridgeIoFailure::Failed(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            format!(
                "Illustrator bridge response exceeded {ILLUSTRATOR_BRIDGE_MAX_RESPONSE_BYTES} bytes."
            ),
        )));
    }
    String::from_utf8(response).map_err(|error| {
        IllustratorBridgeIoFailure::Failed(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            format!("Illustrator bridge response was not valid UTF-8: {error}"),
        ))
    })
}

#[cfg(windows)]
fn parse_illustrator_bridge_response(raw: &str, request: &Value) -> Result<Value, String> {
    let request_id = request
        .get("requestId")
        .and_then(Value::as_str)
        .ok_or_else(|| "Illustrator bridge request is missing requestId.".to_string())?;
    let response = serde_json::from_str::<Value>(raw.trim())
        .map_err(|error| format!("Illustrator bridge returned invalid JSON: {error}"))?;
    let protocol_version = response
        .get("protocolVersion")
        .and_then(Value::as_u64)
        .unwrap_or_default();
    if protocol_version != ILLUSTRATOR_BRIDGE_PROTOCOL_VERSION {
        return Err(format!(
            "Illustrator bridge protocol mismatch: expected {ILLUSTRATOR_BRIDGE_PROTOCOL_VERSION}, received {protocol_version}."
        ));
    }
    if !response.get("ok").and_then(Value::as_bool).unwrap_or(false) {
        return Err(response
            .get("error")
            .and_then(Value::as_str)
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("Illustrator bridge rejected the action.")
            .to_string());
    }
    let response_id = response
        .get("requestId")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if response_id != request_id {
        return Err(format!(
            "Illustrator bridge response did not match request '{request_id}'."
        ));
    }
    let is_async_run = request
        .get("command")
        .and_then(Value::as_str)
        .is_some_and(|value| value == "run")
        && !request
            .get("wait")
            .and_then(Value::as_bool)
            .unwrap_or(false);
    if is_async_run
        && !response
            .get("accepted")
            .and_then(Value::as_bool)
            .unwrap_or(false)
    {
        return Err("Illustrator bridge did not acknowledge the action as accepted.".to_string());
    }
    Ok(response)
}

#[cfg(windows)]
fn try_send_illustrator_bridge_request(
    request: &Value,
) -> Result<Value, IllustratorBridgeSendFailure> {
    let request_id = request
        .get("requestId")
        .and_then(Value::as_str)
        .ok_or_else(|| {
            IllustratorBridgeSendFailure::Failed(
                "Illustrator bridge request is missing requestId.".to_string(),
            )
        })?;
    let pipe = open_illustrator_bridge_pipe(ILLUSTRATOR_BRIDGE_PIPE_PATH).map_err(|error| {
        let message = format!("Illustrator bridge pipe is unavailable: {error}");
        if error.raw_os_error() == Some(WINDOWS_ERROR_PIPE_BUSY) {
            IllustratorBridgeSendFailure::Busy(message)
        } else {
            IllustratorBridgeSendFailure::Unavailable(message)
        }
    })?;
    let response_timeout = illustrator_bridge_response_timeout(request);
    let deadline = Instant::now() + response_timeout;
    let mut request_line = serde_json::to_string(request).map_err(|error| {
        IllustratorBridgeSendFailure::Failed(format!(
            "Failed to encode Illustrator bridge request: {error}"
        ))
    })?;
    request_line.push('\n');
    write_illustrator_bridge_request(&pipe, request_line.as_bytes(), deadline).map_err(
        |failure| {
            illustrator_bridge_io_error(
                failure,
                "writing the request",
                request_id,
                response_timeout,
            )
        },
    )?;
    let response = read_illustrator_bridge_response(&pipe, deadline).map_err(|failure| {
        illustrator_bridge_io_error(
            failure,
            "waiting for the response",
            request_id,
            response_timeout,
        )
    })?;
    parse_illustrator_bridge_response(&response, request)
        .map_err(IllustratorBridgeSendFailure::Failed)
}

pub(crate) fn require_running_program(
    manifest: &program_sources::manifest::ProgramManifest,
) -> Result<(), String> {
    if crate::commands::windows::find_running_process_executable(&manifest.process_names).is_some() {
        Ok(())
    } else {
        Err(format!("Open {}, then run the button again.", manifest.label))
    }
}

#[cfg(windows)]
fn spawn_illustrator_bridge_process() -> Result<(), String> {
    let programs_root = resolve_programs_root()?;
    let repo_root = programs_root.parent().ok_or("Missing Programs parent.")?.to_path_buf();
    let bridge_script = repo_root
        .join("Programs")
        .join("Illustrator")
        .join("SupportScripts")
        .join("Start-IllustratorFlowCellBridge.ps1");
    if !bridge_script.is_file() {
        return Err(format!(
            "Illustrator bridge script was not found at {}.",
            bridge_script.display()
        ));
    }
    let launch_script = windows_child_process_path(&bridge_script);
    let launch_root = windows_child_process_path(&repo_root);
    let mut command = Command::new(resolve_powershell_path());
    command
        .arg("-NoLogo")
        .arg("-NoProfile")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-Sta")
        .arg("-File")
        .arg(&launch_script)
        .arg("-RepoRoot")
        .arg(&launch_root)
        .arg("-NoPrewarm")
        .current_dir(launch_script.parent().unwrap_or_else(|| Path::new(".")))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW);
    command
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Failed to start Illustrator bridge: {error}"))
}

#[cfg(windows)]
fn wait_for_illustrator_bridge_request(
    request: &Value,
    timeout: Duration,
) -> Result<Value, String> {
    let started = Instant::now();
    loop {
        let unavailable = match try_send_illustrator_bridge_request(request) {
            Ok(response) => return Ok(response),
            Err(IllustratorBridgeSendFailure::Failed(error)) => return Err(error),
            Err(IllustratorBridgeSendFailure::Busy(error))
            | Err(IllustratorBridgeSendFailure::Unavailable(error)) => error,
        };
        if started.elapsed() >= timeout {
            return Err(format!(
                "Illustrator bridge did not become ready. {unavailable}"
            ));
        }
        thread::sleep(Duration::from_millis(ILLUSTRATOR_BRIDGE_POLL_MS));
    }
}

#[cfg(windows)]
fn illustrator_bridge_ping_request() -> Value {
    json!({
        "command": "ping",
        "requestId": format!("illustrator-bridge-ping-{}", current_precise_timestamp_token())
    })
}

#[cfg(windows)]
pub(crate) fn ensure_illustrator_bridge_started() -> Result<(), String> {
    match try_send_illustrator_bridge_request(&illustrator_bridge_ping_request()) {
        Ok(_) => return Ok(()),
        Err(IllustratorBridgeSendFailure::Failed(error)) => return Err(error),
        Err(IllustratorBridgeSendFailure::Busy(_)) => return Ok(()),
        Err(IllustratorBridgeSendFailure::Unavailable(_)) => {}
    }
    let start_lock = ILLUSTRATOR_BRIDGE_START_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = start_lock
        .lock()
        .map_err(|_| "Illustrator bridge start lock is unavailable.".to_string())?;
    match try_send_illustrator_bridge_request(&illustrator_bridge_ping_request()) {
        Ok(_) => return Ok(()),
        Err(IllustratorBridgeSendFailure::Failed(error)) => return Err(error),
        Err(IllustratorBridgeSendFailure::Busy(_)) => return Ok(()),
        Err(IllustratorBridgeSendFailure::Unavailable(_)) => {}
    }
    spawn_illustrator_bridge_process()?;
    wait_for_illustrator_bridge_request(
        &illustrator_bridge_ping_request(),
        Duration::from_millis(ILLUSTRATOR_BRIDGE_STARTUP_WAIT_MS),
    )?;
    append_flowcell_local_log(
        "command_host.log",
        "Started persistent Illustrator bridge for native Button dispatch.",
    );
    Ok(())
}

#[cfg(windows)]
struct IllustratorBridgePrewarmGuard;

#[cfg(windows)]
impl Drop for IllustratorBridgePrewarmGuard {
    fn drop(&mut self) {
        ILLUSTRATOR_BRIDGE_PREWARM_IN_PROGRESS.store(false, Ordering::Release);
    }
}

#[cfg(windows)]
fn prewarm_illustrator_bridge() -> Result<u32, String> {
    ILLUSTRATOR_BRIDGE_PREWARM_IN_PROGRESS.store(true, Ordering::Release);
    let _prewarm_guard = IllustratorBridgePrewarmGuard;
    ensure_illustrator_bridge_started()?;

    let request = json!({
        "command": "prewarm",
        "requestId": format!("illustrator-bridge-prewarm-{}", current_precise_timestamp_token())
    });
    let response = match try_send_illustrator_bridge_request(&request) {
        Ok(response) => response,
        Err(IllustratorBridgeSendFailure::Failed(error)) => return Err(error),
        Err(IllustratorBridgeSendFailure::Busy(_))
        | Err(IllustratorBridgeSendFailure::Unavailable(_)) => wait_for_illustrator_bridge_request(
            &request,
            Duration::from_millis(ILLUSTRATOR_BRIDGE_ACTION_WAIT_MS),
        )?,
    };
    let bridge_process_id = response
        .get("pid")
        .and_then(Value::as_u64)
        .and_then(|value| u32::try_from(value).ok())
        .ok_or_else(|| "Illustrator bridge prewarm returned no live bridge PID.".to_string())?;
    append_flowcell_local_log(
        "command_host.log",
        &format!(
            "Attached to existing Illustrator through the persistent bridge. BridgePid={bridge_process_id}"
        ),
    );
    Ok(bridge_process_id)
}

fn prepare_running_program_connection(program_name: &str) -> Result<(), String> {
    let manifest = program_sources::manifest::load_program_manifest(program_name)?;
    if require_running_program(&manifest).is_err() {
        return Ok(());
    }
    // These transports belong to the already-running host. Never run an action
    // or install/start a host merely to prepare its layout's connection.
    match manifest.runner.kind.as_str() {
        "illustrator-direct" => {
            #[cfg(windows)]
            prewarm_illustrator_bridge()?;
        }
        "blender-bridge" => {
            let config = read_blender_bridge_config()?;
            let root = resolve_blender_bridge_root(&config)
                .ok_or_else(|| BLENDER_BRIDGE_NOT_RUNNING_MESSAGE.to_string())?;
            resolve_target_blender_process_id(&root)?;
        }
        "fusion-bridge" => {
            let root = resolve_fusion_bridge_root()
                .ok_or_else(|| FUSION_BRIDGE_NOT_RUNNING_MESSAGE.to_string())?;
            resolve_target_fusion_process_id(&root)?;
        }
        // Stateless COM/local-script runners attach during the action or the
        // restored panel's initial read; there is no separate session to start.
        "photoshop-direct" | "windows-script" => {}
        kind => return Err(format!("Unsupported program runner '{kind}'.")),
    }
    Ok(())
}

fn connect_layout_programs_once(
    program_names: &[String],
    mut connect: impl FnMut(&str) -> Result<(), String>,
) -> Vec<String> {
    let mut visited = std::collections::BTreeSet::new();
    let mut errors = Vec::new();
    for name in program_names.iter().map(|name| name.trim()).filter(|name| !name.is_empty()) {
        if visited.insert(name.to_ascii_lowercase()) {
            if let Err(error) = connect(name) {
                errors.push(format!("{name}: {error}"));
            }
        }
    }
    errors
}

#[tauri::command]
pub(crate) async fn connect_running_layout_programs(program_names: Vec<String>) -> Result<(), String> {
    // One attempt for every program in the layout. Failures cannot prevent
    // another program from connecting or cause an automatic retry loop.
    let errors = tauri::async_runtime::spawn_blocking(move || {
        connect_layout_programs_once(&program_names, prepare_running_program_connection)
    })
    .await
    .map_err(|error| format!("Layout program connection failed: {error}"))?;
    if errors.is_empty() { Ok(()) } else { Err(errors.join("\n")) }
}

pub(crate) fn run_illustrator_bridge_action_direct(
    script_path: &Path,
    action_id: &str,
    args: Option<Value>,
    wait: bool,
) -> Result<Value, String> {
    if !script_path.is_file() {
        return Err(format!(
            "Script file was not found at {}.",
            script_path.display()
        ));
    }
    if action_id.trim().is_empty() {
        return Err("Illustrator bridge actionId cannot be empty.".to_string());
    }

    #[cfg(windows)]
    {
        let dispatch_started = Instant::now();
        let request_id = format!("illustrator-bridge-{}", current_precise_timestamp_token());
        let mut request = json!({
            "command": "run",
            "requestId": request_id,
            "actionId": action_id.trim(),
            "scriptPath": windows_child_process_path(script_path).display().to_string(),
            "wait": wait
        });
        if let Some(args) = args {
            request
                .as_object_mut()
                .expect("Illustrator bridge request is an object")
                .insert("args".to_string(), args);
        }

        let response = match try_send_illustrator_bridge_request(&request) {
            Ok(response) => response,
            Err(IllustratorBridgeSendFailure::Failed(error)) => return Err(error),
            Err(IllustratorBridgeSendFailure::Busy(_)) => {
                if wait || ILLUSTRATOR_BRIDGE_PREWARM_IN_PROGRESS.load(Ordering::Acquire) {
                    return wait_for_illustrator_bridge_request(
                        &request,
                        Duration::from_millis(ILLUSTRATOR_BRIDGE_ACTION_WAIT_MS),
                    );
                }
                return Err(
                    "Illustrator bridge is already running an action. Nothing was queued; wait for it to finish and click again."
                        .to_string(),
                );
            }
            Err(IllustratorBridgeSendFailure::Unavailable(unavailable)) => {
                let start_lock = ILLUSTRATOR_BRIDGE_START_LOCK.get_or_init(|| Mutex::new(()));
                let _guard = start_lock
                    .lock()
                    .map_err(|_| "Illustrator bridge start lock is unavailable.".to_string())?;
                match try_send_illustrator_bridge_request(&request) {
                    Ok(response) => response,
                    Err(IllustratorBridgeSendFailure::Failed(error)) => return Err(error),
                    Err(IllustratorBridgeSendFailure::Busy(_)) => {
                        if wait || ILLUSTRATOR_BRIDGE_PREWARM_IN_PROGRESS.load(Ordering::Acquire) {
                            drop(_guard);
                            return wait_for_illustrator_bridge_request(
                                &request,
                                Duration::from_millis(ILLUSTRATOR_BRIDGE_ACTION_WAIT_MS),
                            );
                        }
                        return Err(
                            "Illustrator bridge is already running an action. Nothing was queued; wait for it to finish and click again."
                                .to_string(),
                        );
                    }
                    Err(IllustratorBridgeSendFailure::Unavailable(_)) => {
                        spawn_illustrator_bridge_process()?;
                        wait_for_illustrator_bridge_request(
                            &request,
                            Duration::from_millis(ILLUSTRATOR_BRIDGE_STARTUP_WAIT_MS),
                        )
                        .map_err(|error| format!("{error} Initial connection: {unavailable}"))?
                    }
                }
            }
        };
        append_flowcell_local_log(
            "command_host.log",
            &format!(
                "Illustrator action accepted by persistent bridge in {} ms. ActionId={}; Wait={wait}; Script={}",
                dispatch_started.elapsed().as_millis(),
                action_id.trim(),
                script_path.display()
            ),
        );
        Ok(response)
    }

    #[cfg(not(windows))]
    {
        let _ = (script_path, action_id, args, wait);
        Err("Illustrator bridge execution is available only on Windows.".to_string())
    }
}

#[cfg(all(test, windows))]
fn illustrator_bridge_test_response(request_id: &str) -> String {
    json!({
        "ok": true,
        "accepted": true,
        "protocolVersion": ILLUSTRATOR_BRIDGE_PROTOCOL_VERSION,
        "requestId": request_id,
        "actionId": "flowcell_button_test"
    })
    .to_string()
}

#[cfg(all(test, windows))]
mod illustrator_bridge_tests {
    use super::{
        illustrator_bridge_io_error, illustrator_bridge_response_timeout,
        illustrator_bridge_test_response,
        open_illustrator_bridge_pipe, parse_illustrator_bridge_response,
        read_illustrator_bridge_response, write_illustrator_bridge_request,
        IllustratorBridgeHandle, IllustratorBridgeIoFailure, IllustratorBridgeSendFailure,
        ILLUSTRATOR_BRIDGE_ACTION_WAIT_MS, ILLUSTRATOR_BRIDGE_COMPLETION_RESPONSE_WAIT_MS,
        ILLUSTRATOR_BRIDGE_STARTUP_WAIT_MS,
    };
    use serde_json::json;
    use std::sync::mpsc;
    use std::thread;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Foundation::{ERROR_PIPE_CONNECTED, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{ReadFile, PIPE_ACCESS_DUPLEX};
    use windows_sys::Win32::System::Pipes::{
        ConnectNamedPipe, CreateNamedPipeW, PIPE_READMODE_BYTE, PIPE_TYPE_BYTE, PIPE_WAIT,
    };

    fn async_request(request_id: &str) -> serde_json::Value {
        json!({
            "command": "run",
            "requestId": request_id,
            "wait": false
        })
    }

    #[test]
    fn bridge_response_requires_exact_request_identity() {
        let response = illustrator_bridge_test_response("request-a");
        assert!(parse_illustrator_bridge_response(&response, &async_request("request-a")).is_ok());
        assert!(parse_illustrator_bridge_response(&response, &async_request("request-b")).is_err());
    }

    #[test]
    fn bridge_response_surfaces_bridge_errors() {
        let response = r#"{"protocolVersion":2,"ok":false,"error":"Illustrator failed."}"#;
        assert_eq!(
            parse_illustrator_bridge_response(response, &async_request("request-a")).unwrap_err(),
            "Illustrator failed."
        );
    }

    #[test]
    fn asynchronous_bridge_response_requires_acceptance() {
        let response = r#"{"protocolVersion":2,"ok":true,"requestId":"request-a"}"#;
        assert_eq!(
            parse_illustrator_bridge_response(response, &async_request("request-a")).unwrap_err(),
            "Illustrator bridge did not acknowledge the action as accepted."
        );
        let waited_request = json!({
            "command": "run",
            "requestId": "request-a",
            "wait": true
        });
        assert!(parse_illustrator_bridge_response(response, &waited_request).is_ok());
    }

    #[test]
    fn bridge_response_deadlines_are_finite_and_allow_completion_waits() {
        let ping = json!({ "command": "ping", "requestId": "ping" });
        assert_eq!(
            illustrator_bridge_response_timeout(&ping),
            Duration::from_millis(ILLUSTRATOR_BRIDGE_STARTUP_WAIT_MS)
        );
        assert_eq!(
            illustrator_bridge_response_timeout(&async_request("async")),
            Duration::from_millis(ILLUSTRATOR_BRIDGE_ACTION_WAIT_MS)
        );
        let waited_request = json!({
            "command": "run",
            "requestId": "waited",
            "wait": true
        });
        assert_eq!(
            illustrator_bridge_response_timeout(&waited_request),
            Duration::from_millis(ILLUSTRATOR_BRIDGE_COMPLETION_RESPONSE_WAIT_MS)
        );
    }

    #[test]
    fn write_side_broken_pipe_reconnects_but_response_side_does_not_replay() {
        let writing = illustrator_bridge_io_error(
            IllustratorBridgeIoFailure::BrokenPipe,
            "writing the request",
            "request-a",
            Duration::from_secs(1),
        );
        assert!(matches!(
            writing,
            IllustratorBridgeSendFailure::Unavailable(message)
                if message.contains("closed the pipe while writing the request")
        ));

        let reading = illustrator_bridge_io_error(
            IllustratorBridgeIoFailure::BrokenPipe,
            "waiting for the response",
            "request-a",
            Duration::from_secs(1),
        );
        assert!(matches!(
            reading,
            IllustratorBridgeSendFailure::Failed(message)
                if message.contains("closed the pipe while waiting for the response")
        ));
    }

    #[test]
    fn layout_prepares_every_program_once_and_continues_after_an_unavailable_bridge() {
        let names = ["Blender", "Illustrator", "Fusion 360", "Krita", "Fresco", "Photoshop", "My Custom App", "Windows", " illustrator ", ""]
            .map(str::to_string);
        let mut attempted = Vec::new();
        let failures = super::connect_layout_programs_once(&names, |name| {
            attempted.push(name.to_string());
            if name == "Blender" { Err("bridge unavailable".to_string()) } else { Ok(()) }
        });
        assert_eq!(attempted, &names[..8]);
        assert_eq!(failures, ["Blender: bridge unavailable"]);
    }

    #[test]
    fn empty_layout_does_not_initialize_any_program() {
        assert!(super::connect_layout_programs_once(&[], |_| panic!("no connection expected")).is_empty());
    }

    #[test]
    fn closed_host_error_uses_manifest_identity_for_any_program() {
        let mut manifest: crate::program_sources::manifest::ProgramManifest =
            serde_json::from_str(include_str!("../../../../Programs/Fresco/flowcell.program.json"))
                .expect("program manifest");
        manifest.process_names = vec![format!("flowcell-absent-host-{}", std::process::id())];
        for name in ["Blender", "Illustrator", "Fusion 360", "Krita", "Fresco", "Photoshop", "Custom Host"] {
            manifest.label = name.to_string();
            assert_eq!(super::require_running_program(&manifest), Err(format!("Open {name}, then run the button again.")));
        }
    }

    #[test]
    fn silent_connected_bridge_read_is_cancelled_at_deadline() {
        let pipe_path = format!(
            r"\\.\pipe\FlowCell.Illustrator.Bridge.TimeoutTest.{}.{}",
            std::process::id(),
            crate::current_precise_timestamp_token()
        );
        let server_pipe_path = pipe_path.clone();
        let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<(), String>>(1);
        let (release_tx, release_rx) = mpsc::sync_channel::<()>(1);
        let server = thread::spawn(move || -> Result<(), String> {
            let mut wide_path = server_pipe_path.encode_utf16().collect::<Vec<_>>();
            wide_path.push(0);
            let handle = unsafe {
                CreateNamedPipeW(
                    wide_path.as_ptr(),
                    PIPE_ACCESS_DUPLEX,
                    PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT,
                    1,
                    4 * 1024,
                    4 * 1024,
                    0,
                    std::ptr::null(),
                )
            };
            if handle == INVALID_HANDLE_VALUE {
                let message = format!(
                    "Failed to create silent Illustrator test pipe: {}",
                    std::io::Error::last_os_error()
                );
                let _ = ready_tx.send(Err(message.clone()));
                return Err(message);
            }
            let _server_handle = IllustratorBridgeHandle(handle);
            ready_tx
                .send(Ok(()))
                .map_err(|error| format!("Failed to publish test-pipe readiness: {error}"))?;
            let connected = unsafe { ConnectNamedPipe(handle, std::ptr::null_mut()) };
            if connected == 0 {
                let error = std::io::Error::last_os_error();
                if error.raw_os_error() != Some(ERROR_PIPE_CONNECTED as i32) {
                    return Err(format!(
                        "Failed to connect silent Illustrator test pipe: {error}"
                    ));
                }
            }
            let mut request = [0u8; 4 * 1024];
            let mut bytes_read = 0u32;
            let read = unsafe {
                ReadFile(
                    handle,
                    request.as_mut_ptr(),
                    request.len() as u32,
                    &mut bytes_read,
                    std::ptr::null_mut(),
                )
            };
            if read == 0 {
                return Err(format!(
                    "Failed to read the silent Illustrator test request: {}",
                    std::io::Error::last_os_error()
                ));
            }
            release_rx
                .recv_timeout(Duration::from_secs(2))
                .map_err(|error| {
                    format!("Silent Illustrator test pipe was not released: {error}")
                })?;
            Ok(())
        });

        ready_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("silent Illustrator test pipe did not become ready")
            .expect("silent Illustrator test pipe could not be created");
        let pipe =
            open_illustrator_bridge_pipe(&pipe_path).expect("test pipe client could not connect");
        write_illustrator_bridge_request(
            &pipe,
            b"{\"command\":\"ping\",\"requestId\":\"timeout-test\"}\n",
            Instant::now() + Duration::from_secs(1),
        )
        .expect("test pipe request could not be written");

        let started = Instant::now();
        let response =
            read_illustrator_bridge_response(&pipe, Instant::now() + Duration::from_millis(50));
        release_tx
            .send(())
            .expect("silent Illustrator test pipe could not be released");
        let failure = response
            .err()
            .expect("silent test pipe unexpectedly returned a response");
        assert!(matches!(failure, IllustratorBridgeIoFailure::TimedOut));
        assert!(started.elapsed() < Duration::from_secs(1));
        drop(pipe);
        server
            .join()
            .expect("silent Illustrator test-pipe thread panicked")
            .expect("silent Illustrator test-pipe thread failed");
    }
}

pub(crate) fn clear_last_action_status_file() -> Result<(), String> {
    let status_path = resolve_flowcell_local_root()?
        .join("logs")
        .join("last_action_status.txt");
    let _ = fs::remove_file(&status_path);
    Ok(())
}

pub(crate) fn run_flowcell_controller_script(
    script_path: &Path,
    program_key: &str,
) -> Result<String, String> {
    if !script_path.is_file() {
        return Err(format!(
            "Script file was not found at {}.",
            script_path.display()
        ));
    }

    clear_last_action_status_file()?;
    let mut command = build_flowcell_controller_script_command(script_path, program_key, true)?;

    let child = command
        .spawn()
        .map_err(|error| format!("Failed to start FlowCell backend runner: {error}"))?;
    let output = wait_for_child_output_with_timeout(
        child,
        Duration::from_secs(FLOWCELL_CONTROLLER_SCRIPT_TIMEOUT_SECONDS),
        &format!(
            "FlowCell backend runner timed out after {} seconds while running {}.",
            FLOWCELL_CONTROLLER_SCRIPT_TIMEOUT_SECONDS,
            script_path
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("script")
        ),
    )?;
    let status_message = read_last_action_status_message();

    if output.status.success() {
        return Ok(status_message.unwrap_or_else(|| {
            format!(
                "Started {}.",
                script_path
                    .file_name()
                    .and_then(|value| value.to_str())
                    .unwrap_or("script")
            )
        }));
    }

    if let Some(message) = status_message {
        return Err(message);
    }

    Err(format_process_failure(
        &output,
        "FlowCell backend runner reported a script failure.",
    ))
}

pub(crate) fn run_flowcell_macro_action(action_id: &str) -> Result<String, String> {
    let validated_action_id = validate_frontend_macro_id(action_id)?;
    let command_backend_path = resolve_flowcell_command_backend_script_path()?;
    let local_root = resolve_flowcell_local_root()?;
    let status_path = local_root.join("logs").join("last_action_status.txt");
    let _ = fs::remove_file(&status_path);
    let temp_dir = local_root.join("temp");
    fs::create_dir_all(&temp_dir).map_err(|error| {
        format!(
            "Failed to create FlowCell temp folder at {}: {error}",
            temp_dir.display()
        )
    })?;
    let stamp = current_timestamp_token();
    let envelope_path = temp_dir.join(format!(
        "flowcell_run_macro_{}_{}.json",
        validated_action_id, stamp
    ));
    let result_path = temp_dir.join(format!(
        "flowcell_run_macro_{}_{}_result.json",
        validated_action_id, stamp
    ));
    let envelope = json!({
        "command_id": "flowcell.run_macro",
        "program_id": 0,
        "panel_id": "",
        "button_id": validated_action_id,
        "source_surface": "PanelMacroButton",
        "request_id": format!("macro-{}-{}", validated_action_id, stamp),
        "timestamp": current_command_timestamp(),
        "payload": {
            "kind": FRONTEND_MACRO_KIND,
            "target": validated_action_id,
            "label": validated_action_id
        }
    });
    let envelope_text = serde_json::to_string_pretty(&envelope)
        .map_err(|error| format!("Failed to serialize macro command envelope: {error}"))?;
    fs::write(&envelope_path, envelope_text).map_err(|error| {
        format!(
            "Failed to write macro command envelope at {}: {error}",
            envelope_path.display()
        )
    })?;

    let arguments = vec![
        "-File".to_string(),
        command_backend_path.display().to_string(),
        "-EnvelopePath".to_string(),
        envelope_path.display().to_string(),
        "-ResultPath".to_string(),
        result_path.display().to_string(),
    ];
    let output = spawn_powershell_output(&arguments)?;
    let status_message = read_last_action_status_message();
    let command_result = fs::read_to_string(&result_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<FlowCellCommandBackendResult>(&raw).ok());
    let _ = fs::remove_file(&envelope_path);
    let _ = fs::remove_file(&result_path);

    if output.status.success() {
        if let Some(result) = command_result {
            if result.succeeded {
                return Ok(if result.message.trim().is_empty() {
                    format!("Ran {}.", validated_action_id)
                } else {
                    result.message
                });
            }
            if !result.message.trim().is_empty() {
                return Err(result.message);
            }
        }
        return Ok(status_message.unwrap_or_else(|| format!("Ran {}.", validated_action_id)));
    }

    if let Some(result) = command_result {
        if !result.message.trim().is_empty() {
            return Err(result.message);
        }
    }

    if let Some(message) = status_message {
        return Err(message);
    }

    Err(format_process_failure(
        &output,
        "FlowCell backend runner reported a macro failure.",
    ))
}

pub(crate) fn resolve_macro_recorder_script_path() -> Result<PathBuf, String> {
    let repo_root = resolve_repo_root().ok_or_else(|| {
        "FlowCell repo root could not be resolved for macro recording.".to_string()
    })?;
    let recorder_path = repo_root
        .join("flowcellbackend")
        .join("helpers")
        .join("RecordMacro.ahk");
    if recorder_path.is_file() {
        Ok(recorder_path)
    } else {
        Err(format!(
            "Macro recorder helper was not found at {}.",
            recorder_path.display()
        ))
    }
}

pub(crate) fn record_frontend_macro_to_path(
    macro_path: &Path,
    action_id: &str,
    label: &str,
) -> Result<(), String> {
    let recorder_path = resolve_macro_recorder_script_path()?;
    let ahk_exe = resolve_flowcell_autohotkey_exe_path()?;
    let flowcell_root = recorder_path
        .parent()
        .and_then(Path::parent)
        .ok_or_else(|| "FlowCell root could not be resolved for macro recording.".to_string())?;

    let mut command = build_gated_autohotkey_command(&ahk_exe, flowcell_root, &[
        "/ErrorStdOut".into(),
        recorder_path.to_string_lossy().into_owned(),
        format!("--out={}", macro_path.display()),
        format!("--name={}", label.trim()),
        format!("--id={}", action_id.trim()),
        "--process=".into(), "--activate=".into(), "--display=All windows".into(),
    ])?;

    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);

    let output = command
        .output()
        .map_err(|error| format!("Failed to start FlowCell macro recorder: {error}"))?;

    if output.status.success() {
        return Ok(());
    }

    let exit_code = output.status.code().unwrap_or(-1);
    if exit_code == 2 {
        return Err("Macro recording was canceled.".to_string());
    }
    if exit_code == 3 {
        return Err("Macro recording finished without any usable steps.".to_string());
    }

    Err(format_process_failure(
        &output,
        "FlowCell macro recorder failed.",
    ))
}

fn flowcell_backend_helper_arguments(helper: &Path, role: &str, restart: bool, preflight: bool) -> Vec<String> {
    let mut arguments = vec!["-File".into(), helper.to_string_lossy().into_owned(),
        "-Role".into(), role.into()];
    if restart { arguments.push("-Restart".into()); }
    if preflight { arguments.push("-StartupPreflight".into()); }
    arguments
}

pub(crate) fn run_flowcell_backend_helper(restart: bool) -> Result<(), String> {
    run_flowcell_backend_helper_with_preflight(restart, false)
}

pub(crate) fn run_flowcell_backend_startup_helper(preflight: bool) -> Result<(), String> {
    run_flowcell_backend_helper_with_preflight(false, preflight)
}

fn run_flowcell_backend_helper_with_preflight(restart: bool, preflight: bool) -> Result<(), String> {
    let helper = resolve_flowcell_backend_start_helper_path()?;
    let arguments = flowcell_backend_helper_arguments(&helper, flowcell_backend_role(), restart, preflight);
    let output = spawn_powershell_output(&arguments)?;
    if output.status.success() {
        Ok(())
    } else {
        Err(format_process_failure(
            &output,
            if restart { "FlowCell backend restart failed after saving bindings." }
            else { "FlowCell backend startup failed." },
        ))
    }
}

pub(crate) fn restart_flowcell_headless_backend() -> Result<(), String> {
    run_flowcell_backend_helper(true)
}

const PROGRAM_SETUP_OUTPUT_PREFIX: &str = "FLOWCELL_PROGRAM_SETUP_RESULT=";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BlenderSetupOutput {
    status: ProgramSetupState,
    message: String,
    restart_notes: String,
}

fn parse_blender_setup_output(program_name: &str, stdout: &str) -> Result<ProgramSetupResult, String> {
    if let Some(json) = stdout.lines().rev().find_map(|line| line.trim().strip_prefix(PROGRAM_SETUP_OUTPUT_PREFIX)) {
        let output: BlenderSetupOutput = serde_json::from_str(json)
            .map_err(|error| format!("Blender setup returned an invalid result: {error}"))?;
        if output.message.trim().is_empty() {
            return Err("Blender setup returned an empty result message.".to_string());
        }
        return Ok(ProgramSetupResult {
            program_name: program_name.to_string(),
            status: output.status,
            message: output.message,
            restart_notes: output.restart_notes,
        });
    }
    // Older independently downloaded Blender packages reported only text.
    // Preserve their known incomplete result instead of treating exit 0 as ready.
    if stdout.contains("no Blender settings folder exists yet")
        || stdout.contains("no Blender settings version folder could be determined")
    {
        return Ok(ProgramSetupResult {
            program_name: program_name.to_string(),
            status: ProgramSetupState::NeedsHostInitialization,
            message: "Blender was added, but its settings folder is not initialized. Open the selected Blender version once, close it, then choose Recheck setup in FlowCell.".to_string(),
            restart_notes: String::new(),
        });
    }
    if stdout.contains("FlowCell Blender add-on files installed/repaired.") {
        return Ok(ProgramSetupResult {
            program_name: program_name.to_string(),
            status: ProgramSetupState::Ready,
            message: stdout.trim().to_string(),
            restart_notes: "Restart Blender once to load the installed FlowCell add-on. Setup has not verified a live Blender connection.".to_string(),
        });
    }
    Err("Blender setup did not report whether its add-on was installed. Repair the Blender Program package, then choose Recheck setup.".to_string())
}

pub(crate) fn bootstrap_blender_program(
    program_name: &str,
    exe_path: Option<&str>,
) -> Result<ProgramSetupResult, String> {
    run_blender_program_setup(program_name, exe_path, false)
}

pub(crate) fn check_blender_program_setup(
    program_name: &str,
    exe_path: Option<&str>,
) -> Result<ProgramSetupResult, String> {
    run_blender_program_setup(program_name, exe_path, true)
}

pub(super) fn run_program_setup_process(
    mut command: Command,
    timeout_seconds: u64,
    description: &str,
) -> Result<std::process::Output, String> {
    use std::io::Read;
    const CAPTURE_LIMIT: usize = 64 * 1024;
    let started = Instant::now();
    command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|error| format!("Could not start {description}: {error}"))?;
    let stdout = child.stdout.take().ok_or_else(|| format!("Could not capture {description} output."))?;
    let stderr = child.stderr.take().ok_or_else(|| format!("Could not capture {description} errors."))?;
    // Drain both pipes while the child runs. Waiting before reading can fill a
    // pipe and deadlock even when the child would otherwise finish successfully.
    let capture = |mut stream: Box<dyn Read + Send>| {
        let (sender, receiver) = std::sync::mpsc::channel();
        thread::spawn(move || {
            let result = (|| {
                let mut bytes = Vec::new();
                let mut buffer = [0u8; 8192];
                let mut exceeded_limit = false;
                loop {
                    let count = stream.read(&mut buffer).map_err(|error| error.to_string())?;
                    if count == 0 { break; }
                    let retained = count.min(CAPTURE_LIMIT.saturating_sub(bytes.len()));
                    bytes.extend_from_slice(&buffer[..retained]);
                    exceeded_limit |= retained < count;
                }
                if exceeded_limit {
                    Err(format!("Setup process output exceeded {CAPTURE_LIMIT} bytes."))
                } else {
                    Ok(bytes)
                }
            })();
            let _ = sender.send(result);
        });
        receiver
    };
    let stdout = capture(Box::new(stdout));
    let stderr = capture(Box::new(stderr));
    let timeout = Duration::from_secs(timeout_seconds);
    let timeout_message = format!("{description} exceeded {timeout_seconds} seconds and was stopped. Check program-setup.log, then retry the operation.");
    // The shared waiter terminates this child's process tree on Windows.
    let output = wait_for_child_output_with_timeout(child, timeout, &timeout_message);
    let outcome = match &output {
        Ok(output) => format!("exitCode={:?}", output.status.code()),
        Err(error) => error.clone(),
    };
    append_flowcell_local_log("program-setup.log", &format!("{description}: elapsedMs={}, {outcome}", started.elapsed().as_millis()));
    let mut output = output?;
    let receive = |receiver: std::sync::mpsc::Receiver<Result<Vec<u8>, String>>| {
        receiver.recv_timeout(timeout.saturating_sub(started.elapsed()))
            .map_err(|_| format!("{description} output capture did not finish within {timeout_seconds} seconds."))?
    };
    output.stdout = receive(stdout)?;
    output.stderr = receive(stderr)?;
    Ok(output)
}

fn run_blender_program_setup(
    program_name: &str,
    exe_path: Option<&str>,
    check_only: bool,
) -> Result<ProgramSetupResult, String> {
    let blender_program_directory = resolve_program_directory("Blender")?;
    let installer_path = blender_program_directory
        .join("SupportScripts")
        .join("Install-FlowCellBlenderAddon.ps1");
    if !installer_path.is_file() {
        return Err(format!(
            "{} setup cannot continue because the Blender payload installer is missing. Repair the Blender Program package.",
            program_name
        ));
    }
    if check_only {
        let source = fs::read_to_string(&installer_path)
            .map_err(|error| format!("Failed to inspect Blender setup support: {error}"))?;
        if !source.contains("[switch]$CheckOnly") {
            return Err("This Blender Program package does not support a read-only setup check. Update the Blender package before adding its Buttons, or choose Register program only.".to_string());
        }
    }

    let mut command = Command::new(resolve_powershell_path());
    command
        .arg("-NoProfile")
        .arg("-NonInteractive")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-File")
        .arg(&installer_path)
        .env("FLOWCELL_LOCAL_ROOT", resolve_flowcell_local_root()?);
    if let Some(exe_path) = exe_path.map(str::trim).filter(|value| !value.is_empty()) {
        command.arg("-BlenderExePath").arg(exe_path);
    }
    if check_only { command.arg("-CheckOnly"); }

    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);

    let output = run_program_setup_process(command, 30, if check_only { "Blender setup check" } else { "Blender connection setup" })?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if output.status.success() {
        return parse_blender_setup_output(program_name, &stdout);
    }
    let message = if !stdout.is_empty() { stdout } else { stderr };
    if message.is_empty() {
        Err(format!(
            "Blender bridge installation failed with exit code {:?}.",
            output.status.code()
        ))
    } else {
        Err(message)
    }
}

pub(crate) fn bootstrap_fusion_program(
    program_name: &str,
    exe_path: Option<&str>,
) -> Result<String, String> {
    let fusion_program_directory = resolve_program_directory(program_name)?;
    let installer_path = fusion_program_directory
        .join("SupportScripts")
        .join("Install-FlowCellFusionAddon.ps1");
    if !installer_path.is_file() {
        return Ok(format!(
            "{} was added, but the Fusion add-in installer is missing. Repair the Fusion 360 Program package, then add Fusion 360 again.",
            program_name
        ));
    }

    let mut command = Command::new(resolve_powershell_path());
    command
        .arg("-NoProfile")
        .arg("-NonInteractive")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-File")
        .arg(&installer_path);
    if let Some(exe_path) = exe_path.map(str::trim).filter(|value| !value.is_empty()) {
        command.arg("-FusionExePath").arg(exe_path);
    }

    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);

    let output = command.output().map_err(|error| {
        format!(
            "Failed to start the Fusion bridge installer at {}: {error}",
            installer_path.display()
        )
    })?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    let message = if !stdout.is_empty() { stdout } else { stderr };

    if output.status.success() {
        if message.is_empty() {
            Ok(
                "Fusion bridge installed. Restart Fusion 360 once after adding it in FlowCell."
                    .to_string(),
            )
        } else {
            Ok(message)
        }
    } else if message.is_empty() {
        Err(format!(
            "Fusion bridge installation failed with exit code {:?}.",
            output.status.code()
        ))
    } else {
        Err(message)
    }
}

pub(crate) fn current_timestamp_string() -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    format!("{}.{:09}Z", now.as_secs(), now.subsec_nanos())
}

pub(crate) fn spawn_via_cmd_start(script_path: &Path) -> Result<(), String> {
    let script_directory = script_path.parent().unwrap_or_else(|| Path::new("."));
    Command::new("cmd.exe")
        .arg("/c")
        .arg("start")
        .arg("")
        .arg(script_path)
        .current_dir(script_directory)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Failed to start {}: {error}", script_path.display()))
}

pub(crate) fn windows_child_process_path(path: &Path) -> PathBuf {
    let value = path.to_string_lossy();
    if let Some(rest) = value.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    if let Some(rest) = value.strip_prefix(r"\\?\") {
        return PathBuf::from(rest);
    }
    path.to_path_buf()
}

fn configure_button_input_environment(command: &mut Command, input_cache_path: Option<&Path>) {
    if let Some(path) = input_cache_path {
        command.env("FLOWCELL_BUTTON_INPUTS_PATH", windows_child_process_path(path));
        command.env("FLOWCELL_BUTTON_INPUTS_JSON", fs::read_to_string(path).unwrap_or_else(|_| "{\"configured\":false}".into()));
    }
}

fn build_button_shortcut_command(helper: &Path, script_path: &Path, input_cache_path: Option<&Path>) -> Command {
    let mut command = crate::commands::filesystem::build_powershell_output_command(&[
        "-File".into(), windows_child_process_path(helper).to_string_lossy().into_owned(),
        "-ShortcutPath".into(), script_path.to_string_lossy().into_owned(),
    ]);
    configure_button_input_environment(&mut command, input_cache_path);
    command
}

pub(crate) fn run_windows_panel_script_file_with_window_mode(
    script_path: &Path,
    hide_window: bool,
    source_window_handle: Option<isize>,
    input_cache_path: Option<&Path>,
) -> Result<(), String> {
    // Installed sources are canonicalized and ownership-checked before this
    // runner receives them. Windows PowerShell 5.1 cannot provider-resolve the
    // resulting verbatim path through $PSScriptRoot, so child processes receive
    // the equivalent ordinary DOS/UNC spelling.
    let launch_path = windows_child_process_path(script_path);
    let script_path = launch_path.as_path();
    let script_directory = script_path.parent().unwrap_or_else(|| Path::new("."));
    let extension = script_path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();

    let mut command = match extension.as_str() {
        "ps1" => {
            let mut command = Command::new(resolve_powershell_path());
            command
                .arg("-NoProfile")
                .arg("-WindowStyle")
                .arg("Hidden")
                .arg("-ExecutionPolicy")
                .arg("Bypass")
                .arg("-File")
                .arg(script_path);
            command
        }
        "cmd" | "bat" => {
            let mut command = Command::new("cmd.exe");
            command.arg("/c").arg(script_path);
            command
        }
        "exe" => Command::new(script_path),
        "vbs" => {
            let mut command = Command::new("wscript.exe");
            command.arg(script_path);
            command
        }
        "ahk" => {
            let executable = resolve_flowcell_autohotkey_exe_path()?;
            let mut command = build_gated_autohotkey_command(&executable, script_directory, &[
                script_path.to_string_lossy().into_owned(),
            ])?;
            configure_button_input_environment(&mut command, input_cache_path);
            let output = command.arg("-Detach").output()
                .map_err(|error| format!("Failed to start AutoHotkey script: {error}"))?;
            return if output.status.success() { Ok(()) } else {
                Err(format_process_failure(&output, "AutoHotkey script launch failed."))
            };
        }
        "lnk" => {
            let root = resolve_repo_root().ok_or("FlowCell resource root could not be resolved.")?;
            let helper = root.join("flowcellbackend/helpers/Start-FlowCellShortcut.ps1");
            let output = build_button_shortcut_command(&helper, script_path, input_cache_path)
                .output().map_err(|error| format!("Failed to start PowerShell: {error}"))?;
            return if output.status.success() { Ok(()) } else {
                Err(format_process_failure(&output, "Windows shortcut launch failed."))
            };
        }
        _ => return spawn_via_cmd_start(script_path),
    };

    #[cfg(windows)]
    if hide_window {
        command.creation_flags(CREATE_NO_WINDOW);
    }

    configure_windows_script_source_window(&mut command, source_window_handle);
    configure_button_input_environment(&mut command, input_cache_path);
    command
        .env("FLOWCELL_SESSION_ID", {
            static SESSION: OnceLock<String> = OnceLock::new();
            SESSION.get_or_init(|| {
                format!(
                    "{}-{}",
                    std::process::id(),
                    SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_nanos()
                )
            })
        })
        .env(
            "FLOWCELL_TARGET_HWND",
            crate::script_target_window_handle().to_string(),
        )
        .current_dir(script_directory)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Failed to run {}: {error}", script_path.display()))
}

fn configure_windows_script_source_window(command: &mut Command, source_window_handle: Option<isize>) {
    // The invoking FlowCell surface is independent from the external target
    // restored for script actions. Keep it local to this child process.
    match source_window_handle.filter(|handle| *handle != 0) {
        Some(handle) => { command.env("FLOWCELL_SOURCE_HWND", handle.to_string()); }
        None => { command.env_remove("FLOWCELL_SOURCE_HWND"); }
    }
}

pub(crate) fn run_windows_panel_script_file(
    script_path: &Path,
    source_window_handle: Option<isize>,
    owner_button_id: &str,
) -> Result<(), String> {
    let cache = button_inputs_cache_path(owner_button_id)?;
    run_windows_panel_script_file_with_window_mode(script_path, true, source_window_handle, Some(&cache))
}

pub(crate) fn run_blender_bridge_action_direct(action: &str, data: Value) -> Result<Value, String> {
    run_blender_bridge_action_direct_with_options(action, data, None, false)
}

pub(crate) fn run_blender_bridge_action_direct_with_options(
    action: &str,
    mut data: Value,
    timeout_override: Option<Duration>,
    skip_if_busy: bool,
) -> Result<Value, String> {
    // A bundled Theme has no native prompts. Its budget includes queueing, and
    // must finish before the embedded editor's 30-second operation deadline.
    let theme_deadline = (data.get("command").and_then(Value::as_str) == Some("apply_theme_bundle"))
        .then(|| Instant::now() + Duration::from_secs(BLENDER_THEME_APPLY_TIMEOUT_SECONDS));
    let lock = BLENDER_BRIDGE_REQUEST_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock_blender_bridge_request(lock, theme_deadline, skip_if_busy)?;

    let config = read_blender_bridge_config()?;
    let bridge_root = resolve_blender_bridge_root(&config)
        .ok_or_else(|| BLENDER_BRIDGE_NOT_RUNNING_MESSAGE.to_string())?;
    let target_blender_process_id = resolve_target_blender_process_id(&bridge_root)
        .map_err(|_| BLENDER_BRIDGE_NOT_RUNNING_MESSAGE.to_string())?;
    let bridge_folder = bridge_root.join(target_blender_process_id.to_string());
    fs::create_dir_all(&bridge_folder).map_err(|error| {
        format!(
            "Failed to create Blender bridge folder at {}: {error}",
            bridge_folder.display()
        )
    })?;

    let request_id = build_blender_bridge_request_id();
    let request_path = bridge_folder.join("request.json");
    let response_path = bridge_folder.join("response.json");
    if response_path.exists() {
        let _ = fs::remove_file(&response_path);
    }

    if let Some(deadline) = theme_deadline {
        let remaining = deadline.checked_duration_since(Instant::now())
            .ok_or("FLOWCELL_THEME_NOT_STARTED: Blender Theme preparation exceeded 20 seconds. No Theme request was sent.")?;
        let expires_at_ms = SystemTime::now().duration_since(UNIX_EPOCH)
            .map_err(|error| error.to_string())?.as_millis() + remaining.as_millis();
        data.as_object_mut().ok_or("Blender Theme payload must be an object.")?
            .insert("__flowcell_theme_deadline_ms".into(), json!(expires_at_ms as u64));
    }

    let request_payload = json!({
        "id": request_id,
        "action": action,
        "data": data,
        "requested": SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
            .to_string()
    });
    fs::write(&request_path, request_payload.to_string()).map_err(|error| {
        format!(
            "Failed to write Blender bridge request at {}: {error}",
            request_path.display()
        )
    })?;

    let timeout_duration = if let Some(deadline) = theme_deadline {
        deadline.saturating_duration_since(Instant::now())
    } else {
        timeout_override.unwrap_or_else(|| {
            Duration::from_secs(
                config.response_timeout_seconds
                    .unwrap_or(DEFAULT_BLENDER_BRIDGE_TIMEOUT_SECONDS).max(1),
            )
        })
    };
    let response = wait_for_blender_bridge_response(
        &response_path, &request_id, timeout_duration,
        || theme_deadline.is_none() && timeout_override.is_none() && blender_process_has_visible_dialog(target_blender_process_id),
    ).ok_or_else(|| {
        if theme_deadline.is_some() {
            "FLOWCELL_THEME_OUTCOME_UNKNOWN: Blender Theme did not finish within its 20-second total deadline. Blender may already have changed; refresh and verify it before retrying.".to_string()
        } else {
            format!("Blender did not finish the action '{action}' before the response timeout. Check Blender's dialogs and the FlowCell bridge add-on. If FlowCell was just installed or updated, save your work and restart Blender to load the changes.")
        }
    })?;

    let message = extract_blender_bridge_response_message(&response);
    write_last_action_status_message(&message);

    if !did_blender_bridge_response_succeed(&response) {
        return Err(message);
    }

    Ok(response)
}

pub(crate) fn run_fusion_bridge_action_direct(
    action: &str,
    payload: Value,
) -> Result<Value, String> {
    let action = action.trim();
    if action.is_empty() {
        return Err("Fusion bridge action cannot be empty.".to_string());
    }
    let lock = FUSION_BRIDGE_REQUEST_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock
        .lock()
        .map_err(|_| "Fusion bridge request lock was poisoned.".to_string())?;

    let bridge_root = resolve_fusion_bridge_root()
        .ok_or_else(|| "FlowCell Fusion add-in is not installed.".to_string())?;
    let target_process_id = resolve_target_fusion_process_id(&bridge_root)
        .map_err(|_| FUSION_BRIDGE_NOT_RUNNING_MESSAGE.to_string())?;
    let process_bridge_root = bridge_root.join(target_process_id.to_string());
    fs::create_dir_all(&process_bridge_root).map_err(|error| {
        format!(
            "Failed to create Fusion bridge folder at {}: {error}",
            process_bridge_root.display()
        )
    })?;

    let request_id = format!("fusion-{}", build_blender_bridge_request_id());
    let request_path = process_bridge_root.join("request.json");
    let response_path = process_bridge_root.join("response.json");
    let request_payload = json!({
        "requestId": request_id.clone(),
        "action": action,
        "payload": payload,
        "requested": SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
            .to_string()
    });
    let temporary_request_path = process_bridge_root.join(format!(".request-{request_id}.tmp"));
    fs::write(&temporary_request_path, request_payload.to_string()).map_err(|error| {
        format!(
            "Failed to stage Fusion bridge request at {}: {error}",
            temporary_request_path.display()
        )
    })?;
    publish_fusion_bridge_request(&temporary_request_path, &request_path)?;

    let response = wait_for_fusion_bridge_response(
        &response_path,
        &request_id,
        Duration::from_secs(DEFAULT_FUSION_BRIDGE_TIMEOUT_SECONDS),
    )
    .ok_or_else(|| FUSION_BRIDGE_NOT_RUNNING_MESSAGE.to_string())?;
    let message = extract_bridge_response_message(&response, "Fusion");
    write_last_action_status_message(&message);
    if !did_bridge_response_succeed(&response) {
        return Err(message);
    }

    // Keep the complete action result so tool-set fieldPatch and future
    // manifest-declared response fields reach the Button host unchanged.
    Ok(response)
}

pub(crate) fn button_inputs_cache_path(owner_button_id: &str) -> Result<PathBuf, String> {
    let owner = program_sources::validate_owner_button_id(owner_button_id)?;
    Ok(resolve_flowcell_local_root()?.join("button-inputs").join(format!("{owner}.json")))
}

fn write_button_inputs_cache(cache: &Path, values: Option<&Value>) -> Result<(), String> {
    let state = match values {
        Some(values) => json!({"configured":true,"values":values}),
        None => json!({"configured":false}),
    };
    let content = serde_json::to_vec(&state).map_err(|error| error.to_string())?;
    fs::create_dir_all(cache.parent().ok_or("Button inputs cache path has no parent.")?)
        .map_err(|error| format!("Cannot create Button input settings: {error}"))?;
    if fs::read(cache).ok().as_deref() == Some(content.as_slice()) { return Ok(()); }
    program_sources::transaction::write_json_file(
        cache, &content, program_sources::transaction::AtomicWriteMode::Replace,
    )
}

pub(crate) fn prepare_button_inputs(
    app: &AppHandle,
    resolution: &program_sources::execute::ActiveSourceResolution,
    edit_inputs: bool,
) -> Result<bool, String> {
    let record = &resolution.record;
    let Some(setup) = record.input_setup.as_ref() else { return Ok(true); };
    let source_root = Path::new(&record.local_package_path).join("source");
    program_sources::install::validate_input_setup(&source_root, setup)?;
    let _guard = BUTTON_INPUT_SETUP_LOCK.get_or_init(|| Mutex::new(())).lock()
        .map_err(|_| "Button input setup lock was poisoned.")?;
    let owner = program_sources::validate_owner_button_id(&record.owner_button_id)?;
    let cache = button_inputs_cache_path(&owner)?;
    let document = crate::button_state::load_button_state_sync()?.ok_or("Button state is unavailable.")?;
    let button = document.get("buttons").and_then(|buttons| buttons.get(&owner))
        .ok_or("This Button no longer exists.")?;
    let configured = button.pointer("/metadata/buttonInputs").filter(|values| values.is_object());
    let first_run = setup.get("firstRun").and_then(Value::as_bool).unwrap_or(false);
    if edit_inputs || first_run && configured.is_none() {
        let handler = source_root.join(setup.get("source").and_then(Value::as_str).ok_or("Input handler source is missing.")?);
        let mut arguments = vec!["-Sta".into(), "-File".into(),
            windows_child_process_path(&handler).to_string_lossy().into_owned()];
        if let Some(extra) = setup.get("arguments").and_then(Value::as_array) {
            arguments.extend(extra.iter().filter_map(Value::as_str).map(str::to_string));
        }
        let context = json!({
            "ownerButtonId":owner,"label":button.get("label"),"tooltip":button.get("tooltip"),
            "values":configured.cloned().unwrap_or_else(|| json!({})),
            "localRoot":windows_child_process_path(&resolve_flowcell_local_root()?),
            "configPath":windows_child_process_path(&cache),"editInputs":edit_inputs,
        });
        let output = crate::commands::filesystem::spawn_powershell_output_bounded_with_env(
            &arguments, 1024 * 1024, 256 * 1024,
            &[("FLOWCELL_BUTTON_INPUTS_JSON",context.to_string()),
              ("FLOWCELL_BUTTON_INPUTS_PATH",windows_child_process_path(&cache).to_string_lossy().into_owned())],
        )?;
        if !output.status.success() { return Err(format_process_failure(&output,"Button input setup failed.")); }
        let response = serde_json::from_slice::<Value>(&output.stdout).ok();
        if response.as_ref().and_then(|value| value.get("cancelled")).and_then(Value::as_bool) == Some(true) {
            return Ok(false);
        }
        if let Some(response) = response.as_ref().filter(|response| response.get("values").is_some()) {
            let values = &response["values"];
            let label = response.get("label").map(|value| value.as_str().ok_or("Input handler label must be text.")).transpose()?;
            let tooltip = response.get("tooltip").map(|value| value.as_str().ok_or("Input handler tooltip must be text.")).transpose()?;
            if !values.is_object() || label.is_some_and(|label| label.trim().is_empty()) {
                return Err("Input handler values must be an object and its name must not be empty.".into());
            }
            // Existing disabled JSON suppresses all fast-path/legacy fallback.
            // Failure after this point leaves capture/actions disabled until a UI retry.
            write_button_inputs_cache(&cache,None)?;
            crate::button_state::configure_button_inputs(app.clone(),&owner,values,label,tooltip,button)?;
            write_button_inputs_cache(&cache,Some(values)).map_err(|error| format!(
                "Inputs are saved but could not be activated. Run this Button in FlowCell again before using its hotkey. {error}"
            ))?;
            return Ok(true);
        }
        if first_run { return Err("A first-run input handler must return a JSON object with values or cancelled:true.".into()); }
        // Existing configure-only handlers may own their settings and return no JSON.
        return Ok(true);
    }
    if let Some(values) = configured {
        write_button_inputs_cache(&cache,Some(values))?;
    }
    Ok(true)
}

pub(crate) fn run_panel_script_response_impl(
    app: &AppHandle,
    program_name: String,
    panel_name: String,
    file_name: String,
    modifiers: Option<program_sources::execute::ButtonModifiers>,
    source_window_handle: Option<isize>,
    inspect_inputs: bool,
    edit_inputs: bool,
) -> Result<Value, String> {
    let validated_file_name = validate_panel_script_file_name(&file_name)?;
    if let Some(resolution) = program_sources::execute::resolve_active_source_record(
        &program_name,
        &panel_name,
        &validated_file_name,
    )? {
        let has_editable_inputs = resolution.record.input_setup.is_some();
        if inspect_inputs {
            return Ok(json!({ "hasEditableInputs": has_editable_inputs }));
        }
        if edit_inputs && !has_editable_inputs {
            return Err("This Button has no editable first-run inputs.".into());
        }
        if !prepare_button_inputs(app, &resolution, edit_inputs)? {
            return Ok(json!({ "message": "Input setup cancelled. No Button action was run." }));
        }
        if edit_inputs {
            return Ok(json!({ "message": "Button inputs saved." }));
        }
        return program_sources::execute::run_active_source(&resolution, modifiers, source_window_handle);
    }
    Err(format!(
        "Button source '{}' is not installed in the active Button system. Complete migration before running it.",
        validated_file_name
    ))
}

#[tauri::command]
pub(crate) async fn run_panel_script_response(
    app: AppHandle,
    window: tauri::WebviewWindow,
    program_name: String,
    panel_name: String,
    file_name: String,
    modifiers: Option<program_sources::execute::ButtonModifiers>,
    inspect_inputs: Option<bool>,
    edit_inputs: Option<bool>,
) -> Result<Value, String> {
    #[cfg(windows)]
    let source_window_handle = Some(window.hwnd().map_err(|error| error.to_string())?.0 as isize);
    #[cfg(not(windows))]
    let source_window_handle = { let _ = window; None };
    tauri::async_runtime::spawn_blocking(move || {
        run_panel_script_response_impl(&app, program_name, panel_name, file_name, modifiers, source_window_handle,
            inspect_inputs.unwrap_or(false), edit_inputs.unwrap_or(false))
    })
    .await
    .map_err(|error| format!("Panel script task failed: {error}"))?
}

#[tauri::command]
pub(crate) fn run_panel_button_event(
    program_name: String,
    panel_name: String,
    file_name: String,
    event_name: String,
) -> Result<String, String> {
    if let Some(resolution) = program_sources::execute::resolve_active_source_record(
        &program_name,
        &panel_name,
        &file_name,
    )? {
        return program_sources::execute::run_active_button_event(&resolution, &event_name);
    }
    Err(format!(
        "Button source '{}' is not installed in the active Button system. Complete migration before running event '{}'.",
        file_name.trim(),
        event_name.trim()
    ))
}

#[tauri::command]
pub(crate) async fn run_toolset_action(
    app: AppHandle,
    program_name: String,
    panel_name: String,
    file_name: String,
    command: String,
    payload: Option<Value>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
    let normalized_command = command.trim().to_string();
    if normalized_command.is_empty() {
        return Err("Tool-set actions require a non-empty command.".to_string());
    }
    if let Some(resolution) = program_sources::execute::resolve_active_source_record(
        &program_name,
        &panel_name,
        &file_name,
    )? {
        if !prepare_button_inputs(&app, &resolution, false)? {
            return Ok(json!({ "message": "Input setup cancelled. No Button action was run." }));
        }
        return program_sources::execute::run_active_toolset_action(
            &resolution,
            &normalized_command,
            payload,
        );
    }

    Err(format!(
        "Button source '{}' is not installed in the active Button system. Complete migration before running tool-set command '{}'.",
        file_name.trim(), normalized_command
    ))
    }).await.map_err(|error| format!("Tool-set action task failed: {error}"))?
}

#[tauri::command]
pub(crate) fn query_toolset_state(
    program_name: String,
    panel_name: String,
    file_name: String,
) -> Result<Option<Value>, String> {
    if let Some(resolution) = program_sources::execute::resolve_active_source_record(
        &program_name,
        &panel_name,
        &file_name,
    )? {
        return program_sources::execute::run_active_toolset_state_query(&resolution);
    }

    Err(format!(
        "Button source '{}' is not installed in the active Button system. Complete migration before querying tool-set state.",
        file_name.trim()
    ))
}

#[cfg(test)]
mod tests {
    use super::{
        fusion_addin_root_candidates, fusion_bridge_response_matches_request,
        read_fusion_bridge_runtime_process_ids, resolve_macro_recorder_script_path,
        wait_for_blender_bridge_response, wait_for_fusion_bridge_response, windows_child_process_path,
        flowcell_backend_helper_arguments, autohotkey_arguments_hex, parse_blender_setup_output,
        configure_windows_script_source_window,
    };
    use serde_json::json;
    use std::fs;
    use std::collections::BTreeMap;
    use std::path::{Path, PathBuf};
    use std::process::Command;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    #[cfg(windows)]
    #[test]
    fn shortcut_and_gated_script_commands_receive_the_button_inputs() {
        let root = std::env::temp_dir().join(format!("flowcell-input-child-{}-{}", std::process::id(), SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir_all(&root).unwrap();
        let cache = root.join("button.json");
        let helper = root.join("shortcut-helper.ps1");
        let values = r#"{"configured":true,"values":{"example":"one"}}"#;
        fs::write(&cache, values).unwrap();
        fs::write(&helper, "param([string]$ShortcutPath)\n[Console]::Out.Write($env:FLOWCELL_BUTTON_INPUTS_PATH + [char]10 + $env:FLOWCELL_BUTTON_INPUTS_JSON)").unwrap();

        let output = super::build_button_shortcut_command(&helper, &root.join("button.lnk"), Some(&cache)).output().unwrap();
        assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
        assert_eq!(String::from_utf8_lossy(&output.stdout), format!("{}\n{}", cache.display(), values));

        let mut gated = Command::new(crate::resolve_powershell_path());
        gated.args(["-NoProfile", "-Command", "[Console]::Out.Write($env:FLOWCELL_BUTTON_INPUTS_JSON)"]);
        super::configure_button_input_environment(&mut gated, Some(&cache));
        let output = gated.output().unwrap();
        assert!(output.status.success());
        assert_eq!(String::from_utf8_lossy(&output.stdout), values);
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn program_setup_process_drains_both_pipes_before_waiting() {
        let mut command = std::process::Command::new(crate::resolve_powershell_path());
        command.args(["-NoProfile", "-NonInteractive", "-Command",
            "[Console]::Out.Write(('x' * 49152)); [Console]::Error.Write(('y' * 49152))"]);
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
        let output = super::run_program_setup_process(command, 30, "setup pipe test")
            .expect("output larger than both OS pipes must not deadlock");
        assert!(output.status.success());
        assert_eq!(output.stdout.len(), 49152);
        assert_eq!(output.stderr.len(), 49152);
    }

    #[cfg(windows)]
    #[test]
    fn program_setup_process_times_out_without_waiting_for_pipe_eof() {
        let mut command = std::process::Command::new(crate::resolve_powershell_path());
        command.args(["-NoProfile", "-NonInteractive", "-Command", "Start-Sleep -Seconds 60"]);
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
        let started = std::time::Instant::now();
        let error = super::run_program_setup_process(command, 1, "setup timeout test")
            .expect_err("a stalled process must be terminated");
        assert!(error.contains("exceeded 1 seconds"));
        assert!(started.elapsed() < Duration::from_secs(10));
    }

    #[test]
    fn blender_setup_preserves_pending_and_restart_results() {
        let pending = parse_blender_setup_output("Blender", concat!(
            "Human-readable setup output\n",
            "FLOWCELL_PROGRAM_SETUP_RESULT={\"status\":\"needsHostInitialization\",\"message\":\"Open Blender once, then recheck.\",\"restartNotes\":\"\"}\n"
        )).expect("pending is a successful setup result");
        assert_eq!(pending.status, crate::ProgramSetupState::NeedsHostInitialization);
        assert_eq!(pending.program_name, "Blender");
        let ready = parse_blender_setup_output("Blender", "FLOWCELL_PROGRAM_SETUP_RESULT={\"status\":\"ready\",\"message\":\"Files installed.\",\"restartNotes\":\"Restart Blender once.\"}")
            .expect("ready setup");
        assert_eq!(ready.status, crate::ProgramSetupState::Ready);
        assert_eq!(ready.restart_notes, "Restart Blender once.");
    }

    #[test]
    fn blender_setup_does_not_turn_unknown_success_or_legacy_warning_into_ready() {
        for message in [
            "Blender was added, but no Blender settings folder exists yet.",
            "Blender was added, but no Blender settings version folder could be determined.",
        ] {
            assert_eq!(parse_blender_setup_output("Blender", message).unwrap().status,
                crate::ProgramSetupState::NeedsHostInitialization);
        }
        assert_eq!(parse_blender_setup_output("Blender", "FlowCell Blender add-on files installed/repaired.").unwrap().status,
            crate::ProgramSetupState::Ready);
        assert!(parse_blender_setup_output("Blender", "").is_err());
        assert!(parse_blender_setup_output("Blender", "Something completed.").is_err());
        assert!(parse_blender_setup_output("Blender", "FLOWCELL_PROGRAM_SETUP_RESULT={\"status\":\"maybe\"}").is_err());
    }

    fn temporary_fusion_bridge_root(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "flowcell-fusion-bridge-{label}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ))
    }

    #[test]
    fn blender_theme_queue_uses_a_deadline_without_poisoning_the_lock() {
        let lock = std::sync::Mutex::new(());
        let held = lock.lock().unwrap();
        let started = std::time::Instant::now();
        let deadline = started + Duration::from_millis(15);
        let error = super::lock_blender_bridge_request(&lock, Some(deadline), false).unwrap_err();
        assert!(error.contains("No Theme request was sent"));
        assert!(started.elapsed() >= Duration::from_millis(15));
        drop(held);
        assert!(super::lock_blender_bridge_request(&lock, Some(deadline), false).is_err(),
            "expired operations must not dispatch even after the lock becomes free");
        assert!(super::lock_blender_bridge_request(&lock, None, false).is_ok());
    }

    #[test]
    fn blender_status_still_skips_a_busy_request_without_waiting() {
        let lock = std::sync::Mutex::new(());
        let _held = lock.lock().unwrap();
        let error = super::lock_blender_bridge_request(&lock, None, true).unwrap_err();
        assert!(error.contains("status request skipped"));
    }

    #[test]
    fn blender_response_waits_for_prompt_then_accepts_only_matching_response() {
        let root = temporary_fusion_bridge_root("blender-dialog");
        fs::create_dir_all(&root).unwrap();
        let path = root.join("response.json");
        fs::write(&path, json!({"id":"older-request"}).to_string()).unwrap();
        let mut checks = 0;
        let response = json!({"id":"current-request","status":"FINISHED"});
        let result = wait_for_blender_bridge_response(&path, "current-request", Duration::from_millis(15), || {
            checks += 1;
            if checks == 4 {
                fs::write(&path, response.to_string()).unwrap();
            }
            checks <= 4
        });
        assert_eq!(result, Some(response));
        assert!(checks >= 4, "must wait beyond the original response deadline");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn blender_response_still_times_out_after_prompt_closes() {
        let root = temporary_fusion_bridge_root("blender-dialog-timeout");
        let mut checks = 0;
        let result = wait_for_blender_bridge_response(&root.join("missing.json"), "request", Duration::from_millis(15), || {
            checks += 1;
            checks <= 2
        });
        assert!(result.is_none());
        assert!(checks >= 3);
    }

    #[test]
    fn macro_recorder_path_uses_canonical_backend_helper() {
        let recorder_path = resolve_macro_recorder_script_path()
            .expect("the tracked Macro Lab recorder helper should resolve");

        assert!(recorder_path.ends_with(
            Path::new("flowcellbackend")
                .join("helpers")
                .join("RecordMacro.ahk")
        ));
    }

    #[test]
    fn backend_restart_targets_the_explicit_frontend_role() {
        let helper = Path::new("C:/FlowCell Source/flowcellbackend/helpers/Start-FlowCellBackend.ps1");
        for role in ["installed", "development"] {
            let start = flowcell_backend_helper_arguments(helper, role, false, false);
            assert_eq!(&start[2..], ["-Role", role]);
            let restart = flowcell_backend_helper_arguments(helper, role, true, false);
            assert_eq!(&restart[2..], ["-Role", role, "-Restart"]);
            assert_eq!(restart[1], helper.to_string_lossy());
        }
        let startup = flowcell_backend_helper_arguments(helper, "installed", false, true);
        assert_eq!(&startup[2..], ["-Role", "installed", "-StartupPreflight"]);
    }

    #[test]
    fn gated_autohotkey_arguments_preserve_native_quoting_and_unicode() {
        let arguments: Vec<String> = [r#"C:\User Files\quoted "name"\action.ahk"#,
            r"--out=C:\User Files\", "", "--label=日本語", "$(must stay literal)"]
            .into_iter().map(str::to_string).collect();
        let encoded = autohotkey_arguments_hex(&arguments).unwrap();
        let bytes: Vec<u8> = (0..encoded.len()).step_by(2)
            .map(|index| u8::from_str_radix(&encoded[index..index + 2], 16).unwrap()).collect();
        assert_eq!(serde_json::from_slice::<Vec<String>>(&bytes).unwrap(), arguments);
        assert!(encoded.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn windows_child_process_paths_remove_verbatim_drive_prefixes() {
        assert_eq!(
            windows_child_process_path(Path::new(
                r"\\?\D:\FlowCell\Programs\Windows\Local\owner\source\action.ps1"
            )),
            PathBuf::from(r"D:\FlowCell\Programs\Windows\Local\owner\source\action.ps1")
        );
    }

    #[test]
    fn windows_child_process_paths_convert_verbatim_unc_prefixes() {
        assert_eq!(
            windows_child_process_path(Path::new(
                r"\\?\UNC\server\share\FlowCell\owner\source\action.ps1"
            )),
            PathBuf::from(r"\\server\share\FlowCell\owner\source\action.ps1")
        );
    }

    #[test]
    fn windows_child_process_paths_preserve_ordinary_paths() {
        let path = Path::new(r"D:\FlowCell\Programs\Windows\action.ps1");
        assert_eq!(windows_child_process_path(path), path);
    }

    #[test]
    fn windows_script_source_window_is_independent_from_the_action_target() {
        let mut command = Command::new("unused-test-command");
        command.env("FLOWCELL_TARGET_HWND", "901");
        configure_windows_script_source_window(&mut command, Some(202));
        let environment: BTreeMap<_, _> = command.get_envs().collect();
        assert_eq!(environment.get(std::ffi::OsStr::new("FLOWCELL_SOURCE_HWND")),
            Some(&Some(std::ffi::OsStr::new("202"))));
        assert_eq!(environment.get(std::ffi::OsStr::new("FLOWCELL_TARGET_HWND")),
            Some(&Some(std::ffi::OsStr::new("901"))));
    }

    #[test]
    fn windows_script_without_source_window_removes_stale_inherited_context() {
        for source_window_handle in [None, Some(0)] {
            let mut command = Command::new("unused-test-command");
            command.env("FLOWCELL_SOURCE_HWND", "stale-host");
            configure_windows_script_source_window(&mut command, source_window_handle);
            let environment: BTreeMap<_, _> = command.get_envs().collect();
            assert_eq!(environment.get(std::ffi::OsStr::new("FLOWCELL_SOURCE_HWND")), Some(&None));
        }
    }

    #[test]
    fn fusion_addin_candidates_follow_the_supported_appdata_order() {
        let appdata = Path::new(r"C:\Users\Test\AppData\Roaming");
        assert_eq!(
            fusion_addin_root_candidates(appdata),
            vec![
                appdata.join(r"Autodesk\Autodesk Fusion 360\API\AddIns\FlowCellFusionBridge"),
                appdata.join(r"Autodesk\Autodesk Fusion\API\AddIns\FlowCellFusionBridge"),
                appdata.join(r"Autodesk\FusionAddins\FlowCellFusionBridge"),
            ]
        );
    }

    #[test]
    fn fusion_runtime_status_accepts_only_its_own_pid_directory() {
        let root = temporary_fusion_bridge_root("runtime-status");
        let valid = root.join("4201");
        let mismatched = root.join("4202");
        let implicit = root.join("4203");
        fs::create_dir_all(&valid).expect("create valid runtime root");
        fs::create_dir_all(&mismatched).expect("create mismatched runtime root");
        fs::create_dir_all(&implicit).expect("create implicit runtime root");
        fs::write(
            valid.join("runtime_status.json"),
            json!({"pid":4201}).to_string(),
        )
        .expect("write valid runtime status");
        fs::write(
            mismatched.join("runtime_status.json"),
            json!({"pid":9999}).to_string(),
        )
        .expect("write mismatched runtime status");
        fs::write(
            implicit.join("runtime_status.json"),
            json!({"status":"ready"}).to_string(),
        )
        .expect("write implicit runtime status");

        assert_eq!(
            read_fusion_bridge_runtime_process_ids(&root),
            vec![4203, 4201]
        );
        fs::remove_dir_all(root).expect("remove temporary Fusion bridge root");
    }

    #[test]
    fn fusion_response_identity_accepts_preferred_and_legacy_fields_only() {
        assert!(fusion_bridge_response_matches_request(
            &json!({"requestId":"request-a"}),
            "request-a"
        ));
        assert!(fusion_bridge_response_matches_request(
            &json!({"id":"request-a"}),
            "request-a"
        ));
        assert!(!fusion_bridge_response_matches_request(
            &json!({"requestId":"request-b","id":"request-a"}),
            "request-a"
        ));
    }

    #[test]
    fn fusion_response_keeps_field_patch_and_action_data_unchanged() {
        let root = temporary_fusion_bridge_root("response-payload");
        fs::create_dir_all(&root).expect("create response root");
        let response_path = root.join("response.json");
        let response = json!({
            "schemaVersion": 1,
            "requestId": "request-field-patch",
            "action": "flowcell_button_scale",
            "status": "FINISHED",
            "message": "Dimensions refreshed.",
            "fieldPatch": {"dimensionX": 25.4, "lockAspect": true}
        });
        fs::write(&response_path, response.to_string()).expect("write Fusion response");

        assert_eq!(
            wait_for_fusion_bridge_response(
                &response_path,
                "request-field-patch",
                Duration::from_millis(25),
            ),
            Some(response)
        );
        fs::remove_dir_all(root).expect("remove temporary Fusion response root");
    }
}
