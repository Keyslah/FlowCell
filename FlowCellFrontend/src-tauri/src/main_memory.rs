use tauri::WebviewWindow;

/// Give the hidden Main view a lower memory target without suspending scripts
/// that coordinate the other FlowCell windows.
#[tauri::command]
pub(crate) async fn set_main_webview_memory_target(
    window: WebviewWindow,
    minimized: bool,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main window may change its memory target.".into());
    }

    #[cfg(windows)]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows_core::Interface;

        let (sender, mut receiver) = tauri::async_runtime::channel(1);
        window
            .with_webview(move |webview| {
                let result = (|| -> Result<(), String> {
                    let controller = webview.controller();
                    let webview = unsafe { controller.CoreWebView2() }
                        .map_err(|error| format!("Cannot access the main WebView: {error}"))?;
                    let webview: ICoreWebView2_19 = webview
                        .cast()
                        .map_err(|error| format!("Main WebView memory target is unavailable: {error}"))?;
                    let target = if minimized {
                        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                    } else {
                        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                    };
                    unsafe { webview.SetMemoryUsageTargetLevel(target) }
                        .map_err(|error| format!("Cannot set main WebView memory target: {error}"))
                })();
                let _ = sender.blocking_send(result);
            })
            .map_err(|error| format!("Cannot schedule main WebView memory target: {error}"))?;
        receiver
            .recv()
            .await
            .ok_or_else(|| "Main WebView memory target worker stopped before replying.".to_string())?
    }

    #[cfg(not(windows))]
    {
        let _ = minimized;
        Ok(())
    }
}
