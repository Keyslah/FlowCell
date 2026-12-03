//! Fixed-data handoff from Krita's successful preset save to ordinary Buttons.
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Brush {
    id: String,
    revision: String,
    name: String,
    filename: String,
    size: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BrushButton {
    id: String,
    revision: String,
    label: String,
    source_path: String,
}

fn root() -> Result<PathBuf, String> {
    Ok(
        PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA is unavailable")?)
            .join("FlowCell/KritaLayers/brush-buttons"),
    )
}

fn valid_id(id: &str) -> bool {
    id.len() == 64 && id.bytes().all(|c| c.is_ascii_hexdigit())
}

fn read_brush(id: &str) -> Result<Brush, String> {
    read_brush_from(&root()?, id)
}

fn read_brush_from(directory: &Path, id: &str) -> Result<Brush, String> {
    if !valid_id(id) {
        return Err("Invalid brush identity".into());
    }
    let path = directory.join(format!("{id}.json"));
    if fs::metadata(&path).map_err(|e| e.to_string())?.len() > 16384 {
        return Err("Brush handoff is too large".into());
    }
    let brush: Brush = serde_json::from_slice(&fs::read(path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    if brush.id != id
        || brush.revision.is_empty()
        || brush.revision.len() > 80
        || brush.name.trim().is_empty()
        || brush.name.len() > 2048
        || brush.filename.is_empty()
        || brush.filename.len() > 4096
        || !brush.size.is_finite()
        || brush.size <= 0.0
        || brush.size > 1_000_000.0
    {
        return Err("Invalid saved brush data".into());
    }
    Ok(brush)
}

#[tauri::command]
pub(crate) fn prepare_krita_brush_button(id: String) -> Result<BrushButton, String> {
    let brush = read_brush(&id)?;
    let program = crate::resolve_program_directory("Krita")?;
    let package = program.join("SupportScripts/GeneratedBrushes").join(&id);
    fs::create_dir_all(&package).map_err(|e| e.to_string())?;
    let size = format!("{:.2}", brush.size)
        .trim_end_matches('0')
        .trim_end_matches('.')
        .to_string();
    let label = format!("{} · {size} px", brush.name);
    let manifest = serde_json::json!({"schemaVersion":1,"id":format!("krita.brush.{id}"),
        "label":label,"tooltip":format!("Select {} at {} px",brush.name,brush.size),
        "program":"Krita","source":"run.ps1"});
    fs::write(
        package.join("flowcell.script.json"),
        serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    // Only the validated hex identity enters executable text. Names remain JSON data.
    fs::write(package.join("run.ps1"), format!(
        "$ErrorActionPreference = 'Stop'\n& (Join-Path $PSScriptRoot 'Invoke-KritaLayers.ps1') -Action 'select_brush' -BrushId '{id}'\n"
    )).map_err(|e| e.to_string())?;
    fs::copy(
        program.join("SupportScripts/Invoke-KritaLayers.ps1"),
        package.join("Invoke-KritaLayers.ps1"),
    )
    .map_err(|e| e.to_string())?;
    Ok(BrushButton {
        id,
        revision: brush.revision,
        label,
        source_path: package.to_string_lossy().into(),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BrushScanError {
    id: String,
    error: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PendingBrushButtons {
    ids: Vec<String>,
    errors: Vec<BrushScanError>,
}

#[tauri::command]
pub(crate) fn pending_krita_brush_buttons() -> Result<PendingBrushButtons, String> {
    pending_brush_buttons_in(&root()?)
}

fn pending_brush_buttons_in(directory: &Path) -> Result<PendingBrushButtons, String> {
    if !directory.exists() {
        return Ok(PendingBrushButtons {
            ids: Vec::new(),
            errors: Vec::new(),
        });
    }
    let mut pending = Vec::new();
    let mut errors = Vec::new();
    for entry in
        fs::read_dir(directory).map_err(|e| format!("Cannot read {}: {e}", directory.display()))?
    {
        let path = match entry {
            Ok(entry) => entry.path(),
            Err(error) => {
                errors.push(BrushScanError {
                    id: "<unknown>".to_string(),
                    error: format!("Cannot read brush folder entry: {error}"),
                });
                continue;
            }
        };
        let Some(id) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        if path.extension().and_then(|s| s.to_str()) != Some("json") || !valid_id(id) {
            continue;
        }
        let brush = match read_brush_from(directory, id) {
            Ok(brush) => brush,
            Err(error) => {
                errors.push(BrushScanError {
                    id: id.to_string(),
                    error,
                });
                continue;
            }
        };
        if fs::read_to_string(directory.join(format!("{id}.ack"))).unwrap_or_default()
            != brush.revision
        {
            pending.push(id.to_string());
        }
    }
    pending.sort();
    errors.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(PendingBrushButtons {
        ids: pending,
        errors,
    })
}

#[tauri::command]
pub(crate) fn acknowledge_krita_brush_button(id: String, revision: String) -> Result<(), String> {
    let brush = read_brush(&id)?;
    if brush.revision != revision {
        return Ok(());
    }
    // A newer save racing this acknowledgement remains pending on the next scan.
    fs::write(root()?.join(format!("{id}.ack")), revision).map_err(|e| e.to_string())
}

// One process-wide watcher serves Main window remounts. A successful start means
// the first overlapped read is already armed; callers then scan existing files.
#[cfg(windows)]
static BRUSH_WATCH_ACTIVE: std::sync::Mutex<bool> = std::sync::Mutex::new(false);

#[cfg(windows)]
#[tauri::command]
pub(crate) fn start_krita_brush_watch(app: tauri::AppHandle) -> Result<(), String> {
    let mut active = BRUSH_WATCH_ACTIVE.lock().map_err(|e| e.to_string())?;
    if *active {
        return Ok(());
    }
    let directory = root()?;
    fs::create_dir_all(&directory).map_err(|e| {
        format!(
            "Cannot watch Krita brush folder {}: {e}",
            directory.display()
        )
    })?;
    let (ready_tx, ready_rx) = std::sync::mpsc::sync_channel(1);
    std::thread::Builder::new()
        .name("krita-brush-watch".into())
        .spawn(move || {
            use tauri::Emitter;
            let mut started = false;
            let result = watch_brush_directory(directory, &ready_tx, &mut started, || {
                app.emit("krita-brush-handoffs-changed", ())
                    .map_err(|e| format!("Cannot notify FlowCell of a Krita brush change: {e}"))
            });
            if let Err(error) = &result {
                if !started {
                    let _ = ready_tx.send(Err(error.clone()));
                }
            }
            if started {
                if let Ok(mut active) = BRUSH_WATCH_ACTIVE.lock() {
                    *active = false;
                }
                if let Err(error) = result {
                    let _ = app.emit("krita-brush-watch-error", error);
                }
            }
        })
        .map_err(|e| format!("Cannot start Krita brush watcher: {e}"))?;
    ready_rx
        .recv()
        .map_err(|e| format!("Krita brush watcher stopped: {e}"))??;
    *active = true;
    Ok(())
}

#[cfg(not(windows))]
#[tauri::command]
pub(crate) fn start_krita_brush_watch(_app: tauri::AppHandle) -> Result<(), String> {
    Err("Krita brush folder notifications are only available on Windows".into())
}

#[cfg(windows)]
fn watch_brush_directory(
    directory: PathBuf,
    ready: &std::sync::mpsc::SyncSender<Result<(), String>>,
    started: &mut bool,
    on_change: impl Fn() -> Result<(), String>,
) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, ReadDirectoryChangesW, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OVERLAPPED,
        FILE_LIST_DIRECTORY, FILE_NOTIFY_CHANGE_FILE_NAME, FILE_NOTIFY_CHANGE_LAST_WRITE,
        FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };
    use windows_sys::Win32::System::IO::{GetOverlappedResult, OVERLAPPED};

    struct DirectoryHandle(windows_sys::Win32::Foundation::HANDLE);
    impl Drop for DirectoryHandle {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
    let path: Vec<u16> = directory.as_os_str().encode_wide().chain(Some(0)).collect();
    let handle = unsafe {
        CreateFileW(
            path.as_ptr(),
            FILE_LIST_DIRECTORY,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            null(),
            OPEN_EXISTING,
            FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED,
            null_mut(),
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        return Err(format!(
            "Cannot watch Krita brush folder {}: {}",
            directory.display(),
            std::io::Error::last_os_error()
        ));
    }
    let handle = DirectoryHandle(handle);
    // Aligned buffer and OVERLAPPED remain at stable addresses while the OS owns them.
    let mut buffer = [0u32; 4096];
    let mut first = true;
    loop {
        let mut overlapped: OVERLAPPED = unsafe { std::mem::zeroed() };
        let read_started = unsafe {
            ReadDirectoryChangesW(
                handle.0,
                buffer.as_mut_ptr().cast(),
                std::mem::size_of_val(&buffer) as u32,
                0,
                FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_LAST_WRITE,
                null_mut(),
                &mut overlapped,
                None,
            )
        };
        if read_started == 0 {
            return Err(format!(
                "Cannot watch Krita brush folder {}: {}",
                directory.display(),
                std::io::Error::last_os_error()
            ));
        }
        if first {
            *started = true;
            let _ = ready.send(Ok(()));
            first = false;
        }
        let mut bytes = 0u32;
        if unsafe { GetOverlappedResult(handle.0, &overlapped, &mut bytes, 1) } == 0 {
            return Err(format!(
                "Krita brush folder watch stopped for {}: {}",
                directory.display(),
                std::io::Error::last_os_error()
            ));
        }
        let data =
            unsafe { std::slice::from_raw_parts(buffer.as_ptr().cast::<u8>(), bytes as usize) };
        // A zero-byte completion indicates overflow: rescan all handoffs.
        if data.is_empty() || brush_json_changed(data) {
            on_change()?;
        }
    }
}

// FILE_NOTIFY_INFORMATION uses byte offsets and UTF-16 names. Ignore ack writes
// so acknowledging a brush cannot trigger a new scan. A malformed buffer causes
// a conservative rescan instead of risking a missed brush.
#[cfg(windows)]
fn brush_json_changed(data: &[u8]) -> bool {
    let mut offset = 0usize;
    loop {
        if data.len().saturating_sub(offset) < 12 {
            return true;
        }
        let next = u32::from_le_bytes(data[offset..offset + 4].try_into().unwrap()) as usize;
        let name_bytes =
            u32::from_le_bytes(data[offset + 8..offset + 12].try_into().unwrap()) as usize;
        let Some(end) = offset
            .checked_add(12)
            .and_then(|n| n.checked_add(name_bytes))
        else {
            return true;
        };
        if end > data.len() || name_bytes % 2 != 0 {
            return true;
        }
        let name: Vec<u16> = data[offset + 12..end]
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        if String::from_utf16_lossy(&name)
            .to_ascii_lowercase()
            .ends_with(".json")
        {
            return true;
        }
        if next == 0 {
            return false;
        }
        if next < 12
            || offset
                .checked_add(next)
                .filter(|n| *n < data.len())
                .is_none()
        {
            return true;
        }
        offset += next;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestDirectory(PathBuf);

    impl TestDirectory {
        fn new(label: &str) -> Self {
            let unique = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = std::env::temp_dir().join(format!(
                "flowcell-brush-{label}-{}-{unique}",
                std::process::id()
            ));
            fs::create_dir(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for TestDirectory {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[cfg(windows)]
    #[test]
    fn armed_watcher_ignores_ack_and_detects_atomic_brush_rename() {
        use std::sync::mpsc::{channel, sync_channel, RecvTimeoutError};
        use std::time::Duration;

        let directory = TestDirectory::new("watch");
        let staging = directory.0.join("brush.tmp");
        fs::write(&staging, b"{}").unwrap();
        let watched = directory.0.clone();
        let (ready_tx, ready_rx) = sync_channel(1);
        let (done_tx, done_rx) = channel();
        let watcher = std::thread::spawn(move || {
            let mut started = false;
            let result = watch_brush_directory(watched, &ready_tx, &mut started, || {
                Err("test received a brush change".into())
            });
            let _ = done_tx.send(result);
        });
        let timeout = Duration::from_secs(5);
        ready_rx.recv_timeout(timeout).unwrap().unwrap();
        fs::write(directory.0.join("brush.ack"), b"1").unwrap();
        assert_eq!(
            done_rx.recv_timeout(Duration::from_millis(200)),
            Err(RecvTimeoutError::Timeout)
        );
        fs::rename(staging, directory.0.join("brush.json")).unwrap();
        assert_eq!(
            done_rx.recv_timeout(timeout).unwrap(),
            Err("test received a brush change".into())
        );
        watcher.join().unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn watch_filters_ack_files_but_detects_json_and_bad_buffers() {
        fn notification(name: &str) -> Vec<u8> {
            let utf16: Vec<u8> = name.encode_utf16().flat_map(u16::to_le_bytes).collect();
            let mut data = vec![0; 12];
            data[8..12].copy_from_slice(&(utf16.len() as u32).to_le_bytes());
            data.extend(utf16);
            data
        }
        assert!(!brush_json_changed(&notification("brush.ack")));
        assert!(brush_json_changed(&notification("brush.json")));
        assert!(brush_json_changed(&notification("BRUSH.JSON")));
        assert!(brush_json_changed(&[0; 2]));
    }

    #[test]
    fn malformed_brush_does_not_block_a_valid_pending_brush() {
        let fixture = TestDirectory::new("scan");
        let directory = &fixture.0;
        let good = "a".repeat(64);
        let bad = "b".repeat(64);
        let brush = serde_json::json!({"id": good, "revision": "1", "name": "Brush", "filename": "brush.kpp", "size": 12});
        fs::write(
            directory.join(format!("{good}.json")),
            serde_json::to_vec(&brush).unwrap(),
        )
        .unwrap();
        fs::write(directory.join(format!("{bad}.json")), b"invalid json").unwrap();
        let scan = pending_brush_buttons_in(directory).unwrap();
        assert_eq!(scan.ids, vec![good]);
        assert_eq!(scan.errors.len(), 1);
        assert_eq!(scan.errors[0].id, bad);
    }

    #[test]
    fn brush_identity_cannot_escape_transport_or_enter_script_text() {
        assert!(valid_id(&"a".repeat(64)));
        for id in ["../brush", "a';exit;#", "", "a.json"] {
            assert!(!valid_id(id));
        }
    }
}
