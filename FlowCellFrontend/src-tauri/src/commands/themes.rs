use crate::*;
use sha2::{Digest, Sha256};
use std::path::Component;
use crate::program_sources::transaction::{write_json_file, AtomicWriteMode};

const MIGRATION_FILE: &str = ".migration-v1.json";
static MIGRATION_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct ThemePathMapping {
    pub from: String,
    pub to: String,
}

#[derive(Clone, Serialize, Deserialize)]
struct MigrationEntry {
    source: String,
    destination: String,
    backup: String,
    digest: String,
    #[serde(default)]
    asset_mappings: Vec<ThemePathMapping>,
    #[serde(default)]
    complete: bool,
}

#[derive(Default, Serialize, Deserialize)]
struct ThemeMigration {
    version: u32,
    entries: Vec<MigrationEntry>,
    mappings: Vec<ThemePathMapping>,
    #[serde(default)]
    warnings: Vec<String>,
}

fn io_error(subject: &str, path: &Path, error: impl std::fmt::Display) -> String {
    format!("{subject} {}: {error}", path.display())
}

fn reject_link(path: &Path) -> Result<(), String> {
    let metadata = fs::symlink_metadata(path).map_err(|error| io_error("Cannot inspect", path, error))?;
    if metadata.file_type().is_symlink() {
        return Err(format!("Theme storage does not follow symbolic links: {}", path.display()));
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 {
            return Err(format!("Theme storage does not follow reparse points: {}", path.display()));
        }
    }
    Ok(())
}

fn reserved_windows_component(component: &str) -> bool {
    let stem = component.split('.').next().unwrap_or_default().to_ascii_uppercase();
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") ||
        (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) &&
            matches!(stem.as_bytes()[3], b'1'..=b'9'))
}

pub(crate) fn safe_theme_path(root: &Path, relative: &str, create_parent: bool) -> Result<PathBuf, String> {
    let normalized = relative.replace('\\', "/");
    let relative = Path::new(&normalized);
    if normalized.is_empty() || relative.is_absolute() || normalized.split('/').any(|part| {
        part.is_empty() || validate_folder_name(part, "Theme path").is_err()
            || part == "." || part == ".." || part.ends_with('.') || part.ends_with(' ')
            || reserved_windows_component(part)
    }) || relative.components().any(|part| !matches!(part, Component::Normal(_))) {
        return Err("Theme path must be a safe relative path inside its target library.".into());
    }
    reject_link(root)?;
    let canonical_root = root.canonicalize().map_err(|error| io_error("Cannot resolve", root, error))?;
    let mut candidate = root.to_path_buf();
    let parts: Vec<_> = relative.components().collect();
    for (index, part) in parts.iter().enumerate() {
        candidate.push(part.as_os_str());
        if candidate.exists() {
            reject_link(&candidate)?;
            let canonical = candidate.canonicalize().map_err(|error| io_error("Cannot resolve", &candidate, error))?;
            if !canonical.starts_with(&canonical_root) {
                return Err("Theme path escapes its target library.".into());
            }
        } else if create_parent && index + 1 < parts.len() {
            fs::create_dir(&candidate).map_err(|error| io_error("Cannot create", &candidate, error))?;
        }
    }
    Ok(candidate)
}

pub(crate) fn resolve_theme_directory(program_name: Option<&str>) -> Result<PathBuf, String> {
    let local = resolve_flowcell_local_root()?;
    fs::create_dir_all(&local).map_err(|error| io_error("Cannot create local data root", &local, error))?;
    let themes = safe_theme_path(&local, "themes", false)?;
    fs::create_dir_all(&themes).map_err(|error| io_error("Cannot create theme library", &themes, error))?;
    let target = match program_name.filter(|name| !name.trim().is_empty()) {
        Some(name) => require_registered_program_name(name)?,
        None => "main".to_string(),
    };
    let root = safe_theme_path(&themes, &target, false)?;
    fs::create_dir_all(&root).map_err(|error| io_error("Cannot create target theme library", &root, error))?;
    Ok(root)
}

fn saved_target(theme: &Value) -> Result<Option<String>, String> {
    match theme.get("kind").and_then(Value::as_str) {
        Some("FlowCellTheme") | Some("FlowCellPortableTheme") => {
            let supported = if theme.get("kind").and_then(Value::as_str) == Some("FlowCellTheme") {
                matches!(theme.get("version").and_then(Value::as_u64), Some(1 | 2))
            } else { matches!(theme.get("version").and_then(Value::as_u64), Some(1 | 2)) };
            if !supported { return Err("The selected theme has an unsupported format version.".into()); }
            let target = theme.get("target").ok_or("Theme is missing its target.")?;
            match target.get("kind").and_then(Value::as_str) {
                Some("flowcell") if matches!(target.get("page").and_then(Value::as_str), Some("main" | "macro-lab" | "binds")) => Ok(None),
                Some("program") => target.get("programName").and_then(Value::as_str)
                    .filter(|name| !name.trim().is_empty()).map(|name| Some(name.to_string()))
                    .ok_or_else(|| "Theme is missing its program target.".into()),
                _ => Err("Theme target is unsupported; select a Main or registered program theme.".into()),
            }
        }
        _ => match theme.get("format").and_then(Value::as_str) {
            Some("flowcell-tool-package/blender-theme/v1") | Some("flowcell-blender-theme-pack-v1")
            | Some("flowcell-blender-theme-v1") => Ok(Some("Blender".into())),
            _ => Err("The selected file is not a supported theme.".into()),
        },
    }
}

pub(crate) fn validate_theme_target(theme: &Value, selected: Option<&str>) -> Result<(), String> {
    let target = saved_target(theme)?;
    let selected = selected.filter(|value| !value.trim().is_empty());
    if match (&target, selected) {
        (None, None) => true,
        (Some(saved), Some(selected)) => saved.eq_ignore_ascii_case(selected),
        _ => false,
    } { Ok(()) } else {
        Err(format!("This theme targets {}; the selected target is {}. Select the matching target before opening or importing it.",
            target.as_deref().unwrap_or("Main"), selected.unwrap_or("Main")))
    }
}

fn read_json(path: &Path) -> Result<Value, String> {
    let raw = fs::read_to_string(path).map_err(|error| io_error("Cannot read theme", path, error))?;
    serde_json::from_str(raw.trim_start_matches('\u{feff}')).map_err(|error| io_error("Invalid theme JSON", path, error))
}

fn normalized_path(value: &str) -> String {
    value.strip_prefix("\\\\?\\").unwrap_or(value).replace('\\', "/").trim_end_matches('/').to_string()
}

fn remap_value(value: &mut Value, mappings: &[ThemePathMapping]) -> bool {
    match value {
        Value::String(text) => {
            let normalized = normalized_path(text);
            let lower = normalized.to_ascii_lowercase();
            let best = mappings.iter().filter_map(|mapping| {
                let from = normalized_path(&mapping.from);
                let lower_from = from.to_ascii_lowercase();
                if lower == lower_from || lower.strip_prefix(&lower_from).is_some_and(|suffix| suffix.starts_with('/')) {
                    Some((from.len(), &mapping.to))
                } else { None }
            }).max_by_key(|(length, _)| *length);
            if let Some((length, destination)) = best {
                *text = format!("{}{}", normalized_path(destination), &normalized[length..]);
                true
            } else { false }
        }
        Value::Array(items) => items.iter_mut().fold(false, |changed, item| remap_value(item, mappings) || changed),
        Value::Object(items) => items.values_mut().fold(false, |changed, item| remap_value(item, mappings) || changed),
        _ => false,
    }
}

fn journal_path(local: &Path) -> PathBuf { local.join("themes").join(MIGRATION_FILE) }

fn read_journal(local: &Path) -> Result<ThemeMigration, String> {
    let path = journal_path(local);
    if !path.exists() { return Ok(ThemeMigration { version: 1, ..Default::default() }); }
    let journal: ThemeMigration = serde_json::from_value(read_json(&path)?).map_err(|error| error.to_string())?;
    if journal.version != 1 { return Err("Unsupported theme migration journal version.".into()); }
    Ok(journal)
}

fn write_journal(local: &Path, journal: &ThemeMigration) -> Result<(), String> {
    let path = journal_path(local);
    fs::create_dir_all(path.parent().unwrap()).map_err(|error| error.to_string())?;
    let contents = serde_json::to_vec_pretty(journal).map_err(|error| error.to_string())?;
    // Replacing this file recycles its previous version synchronously during window startup.
    let mode = match fs::read(&path) {
        Ok(existing) if existing == contents => return Ok(()),
        Ok(_) => AtomicWriteMode::Replace,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => AtomicWriteMode::Create,
        Err(error) => return Err(format!("Cannot read theme migration journal {}: {error}", path.display())),
    };
    write_json_file(&path, &contents, mode)
}

#[tauri::command]
pub(crate) fn get_theme_migration_path_map() -> Result<Vec<ThemePathMapping>, String> {
    let journal = read_journal(&resolve_flowcell_local_root()?)?;
    // An interrupted copy must not redirect a live owner to an unpublished path.
    let mut mappings: Vec<_> = journal.mappings.into_iter().filter(|mapping|
        journal.entries.iter().any(|entry| entry.complete && entry.source == mapping.from)).collect();
    mappings.extend(journal.entries.into_iter().filter(|entry| entry.complete).flat_map(|entry| entry.asset_mappings));
    Ok(mappings)
}

pub(crate) fn remap_migrated_theme_paths(value: &mut Value) -> Result<bool, String> {
    Ok(remap_value(value, &get_theme_migration_path_map()?))
}

fn walk_files(root: &Path, files: &mut Vec<PathBuf>) -> Result<(), String> {
    reject_link(root)?;
    if root.is_file() { files.push(root.to_path_buf()); return Ok(()); }
    for entry in fs::read_dir(root).map_err(|error| io_error("Cannot read", root, error))? {
        let path = entry.map_err(|error| error.to_string())?.path();
        reject_link(&path)?;
        if path.is_dir() { walk_files(&path, files)?; } else { files.push(path); }
    }
    Ok(())
}

fn content_digest(root: &Path) -> Result<String, String> {
    let mut files = Vec::new();
    walk_files(root, &mut files)?;
    files.sort();
    let mut digest = Sha256::new();
    for path in files {
        let relative = if root.is_file() { "".to_string() } else { path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/") };
        digest.update(relative.as_bytes()); digest.update([0]);
        digest.update(fs::read(&path).map_err(|error| io_error("Cannot hash", &path, error))?); digest.update([0]);
    }
    Ok(format!("{:x}", digest.finalize()))
}

fn copy_tree(source: &Path, destination: &Path) -> Result<(), String> {
    reject_link(source)?;
    if source.is_dir() {
        fs::create_dir_all(destination).map_err(|error| io_error("Cannot stage", destination, error))?;
        for entry in fs::read_dir(source).map_err(|error| error.to_string())? {
            let entry = entry.map_err(|error| error.to_string())?;
            copy_tree(&entry.path(), &destination.join(entry.file_name()))?;
        }
    } else {
        if let Some(parent) = destination.parent() { fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
        fs::copy(source, destination).map_err(|error| io_error("Cannot copy", source, error))?;
    }
    Ok(())
}

fn page_asset_mappings(theme: &Value, theme_path: &Path) -> Result<Vec<ThemePathMapping>, String> {
    let appearance = theme.get("theme").unwrap_or(theme);
    let paths = appearance.get("page").and_then(|page| page.get("assets")).and_then(Value::as_object)
        .into_iter().flat_map(|assets| assets.values())
        .filter(|asset| asset.get("mode").and_then(Value::as_str) == Some("custom"))
        .filter_map(|asset| asset.get("path").and_then(Value::as_str));
    let parent = theme_path.parent().ok_or("Saved theme has no parent folder.")?;
    let stem = theme_path.file_stem().and_then(|name| name.to_str()).ok_or("Saved theme has no filename.")?;
    let mut mappings = Vec::new();
    for path in paths {
        let source = Path::new(path);
        if !source.is_absolute() { continue; } // Portable references are resolved by the archive importer.
        reject_link(source)?;
        if !source.is_file() { return Err(format!("Required theme image is missing: {path}")); }
        let extension = source.extension().and_then(|value| value.to_str()).unwrap_or_default().to_ascii_lowercase();
        if !["png", "jpg", "jpeg", "webp"].contains(&extension.as_str()) {
            return Err(format!("Unsupported theme image format: {path}"));
        }
        let digest = format!("{:x}", Sha256::digest(fs::read(source).map_err(|error| error.to_string())?));
        let destination = safe_theme_path(parent, &format!("{stem}.assets/{digest}.{extension}"), true)?;
        mappings.push(ThemePathMapping { from: path.into(), to: destination.display().to_string() });
    }
    Ok(mappings)
}

fn copy_theme_assets(mappings: &[ThemePathMapping]) -> Result<(), String> {
    for mapping in mappings {
        let source = Path::new(&mapping.from); let destination = Path::new(&mapping.to);
        if destination.exists() {
            reject_link(destination)?;
            if fs::read(source).map_err(|error| error.to_string())? != fs::read(destination).map_err(|error| error.to_string())? {
                return Err(format!("Theme asset conflicts with {}", destination.display()));
            }
        } else {
            fs::create_dir_all(destination.parent().unwrap()).map_err(|error| error.to_string())?;
            copy_tree(source, destination)?;
        }
    }
    Ok(())
}

pub(crate) fn store_page_theme_assets(theme: &mut Value, theme_path: &Path) -> Result<(), String> {
    let mappings = page_asset_mappings(theme, theme_path)?;
    copy_theme_assets(&mappings)?;
    remap_value(theme, &mappings);
    Ok(())
}

fn verify_copy(source: &Path, destination: &Path, mappings: &[ThemePathMapping]) -> Result<(), String> {
    let mut originals = Vec::new(); let mut copies = Vec::new();
    walk_files(source, &mut originals)?; walk_files(destination, &mut copies)?;
    if originals.len() != copies.len() { return Err("Migrated theme has a conflicting file inventory; original retained.".into()); }
    for original in originals {
        let copy = if source.is_file() { destination.to_path_buf() }
            else { destination.join(original.strip_prefix(source).map_err(|error| error.to_string())?) };
        let before = fs::read(&original).map_err(|error| error.to_string())?;
        let after = fs::read(&copy).map_err(|error| error.to_string())?;
        if before == after { continue; }
        let mut value = read_json(&original)?;
        remap_value(&mut value, mappings);
        if value != read_json(&copy)? { return Err(format!("Migrated theme conflicts with {}. Original retained.", copy.display())); }
    }
    Ok(())
}

fn add_migration(local: &Path, source: &Path, target: &Path, journal: &mut ThemeMigration) -> Result<(), String> {
    let source_text = source.display().to_string();
    if journal.entries.iter().any(|entry| entry.source == source_text) { return Ok(()); }
    let digest = content_digest(source)?;
    let file_name = source.file_name().ok_or("Theme has no filename.")?.to_string_lossy();
    let mut destination = target.join(file_name.as_ref());
    if destination.exists() && content_digest(&destination)? != digest {
        let stem = source.file_stem().unwrap_or_default().to_string_lossy();
        let suffix = source.extension().map(|value| format!(".{}", value.to_string_lossy())).unwrap_or_default();
        destination = target.join(if source.is_dir() { format!("{file_name}-{}", &digest[..12]) }
            else if let Some(base) = file_name.strip_suffix(".flowtheme.json") { format!("{base}-{}.flowtheme.json", &digest[..12]) }
            else if let Some(base) = file_name.strip_suffix(".flowcell-theme-pack.json") { format!("{base}-{}.flowcell-theme-pack.json", &digest[..12]) }
            else { format!("{stem}-{}{suffix}", &digest[..12]) });
        if destination.exists() && content_digest(&destination)? != digest {
            return Err(format!("Theme migration destination conflicts: {}", destination.display()));
        }
    }
    let backup = local.join("themes").join(".migration-backups-v1").join(format!("{}-{}", &digest[..12], journal.entries.len())).join(file_name.as_ref());
    journal.mappings.push(ThemePathMapping { from: source_text.clone(), to: destination.display().to_string() });
    let asset_mappings = if source.is_file() { page_asset_mappings(&read_json(source)?, &destination)? } else { Vec::new() };
    journal.entries.push(MigrationEntry { source: source_text, destination: destination.display().to_string(), backup: backup.display().to_string(), digest, asset_mappings, complete: false });
    write_journal(local, journal)
}

fn finish_migrations(local: &Path, journal: &mut ThemeMigration) -> Result<(), String> {
    // Publish and verify every destination before changing any references or retiring
    // original files. A failed asset/copy operation leaves the old live paths usable.
    for index in 0..journal.entries.len() {
        if journal.entries[index].complete { continue; }
        let entry = journal.entries[index].clone();
        let source = Path::new(&entry.source);
        let backup = Path::new(&entry.backup);
        let destination = Path::new(&entry.destination);
        if !source.exists() && !backup.exists() {
            return Err(format!("Theme migration source and recovery copy are missing: {}", source.display()));
        }
        let original = if source.exists() { source } else { backup };
        if content_digest(original)? != entry.digest { return Err(format!("Theme changed during migration: {}", original.display())); }
        if !destination.exists() {
            let stage = local.join("themes").join(format!(".migration-stage-{index}"));
            // A prior partial staging tree is recoverable; retain it rather than overwrite it.
            if stage.exists() {
                let retained = local.join("themes").join(".migration-backups-v1").join(format!("staging-{index}-{}", SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos()));
                fs::create_dir_all(retained.parent().unwrap()).map_err(|error| error.to_string())?;
                fs::rename(&stage, retained).map_err(|error| error.to_string())?;
            }
            copy_tree(original, &stage)?;
            if content_digest(&stage)? != entry.digest { return Err("Staged theme verification failed; original retained.".into()); }
            fs::create_dir_all(destination.parent().unwrap()).map_err(|error| error.to_string())?;
            fs::rename(&stage, destination).map_err(|error| io_error("Cannot publish migrated theme", destination, error))?;
        }
        copy_theme_assets(&entry.asset_mappings)?;
        let mut mappings: Vec<_> = journal.mappings.iter().filter(|mapping|
            journal.entries.iter().any(|entry| entry.source == mapping.from)).cloned().collect();
        mappings.extend(entry.asset_mappings.clone());
        verify_copy(original, destination, &mappings)?;
    }
    for index in 0..journal.entries.len() {
        if journal.entries[index].complete { continue; }
        let entry = journal.entries[index].clone();
        let source = Path::new(&entry.source);
        let backup = Path::new(&entry.backup);
        let destination = Path::new(&entry.destination);
        let original = if source.exists() { source } else { backup };
        let mut mappings: Vec<_> = journal.mappings.iter().filter(|mapping|
            journal.entries.iter().any(|entry| entry.source == mapping.from)).cloned().collect();
        mappings.extend(entry.asset_mappings.clone());
        verify_copy(original, destination, &mappings)?;
        let mut files = Vec::new(); walk_files(destination, &mut files)?;
        for file in files.into_iter().filter(|path| path.extension().is_some_and(|value| value.eq_ignore_ascii_case("json"))) {
            if let Ok(mut value) = read_json(&file) {
                if remap_value(&mut value, &mappings) {
                    write_json_file(&file, &serde_json::to_vec_pretty(&value).map_err(|error| error.to_string())?, AtomicWriteMode::Replace)?;
                }
            }
        }
        if source.exists() {
            fs::create_dir_all(backup.parent().unwrap()).map_err(|error| error.to_string())?;
            if backup.exists() { return Err(format!("Theme migration recovery copy already exists: {}", backup.display())); }
            fs::rename(source, backup).map_err(|error| io_error("Cannot retain original theme", source, error))?;
        }
        journal.entries[index].complete = true;
        write_journal(local, journal)?;
    }
    Ok(())
}

fn migrate_at(local: &Path, registered: &[String]) -> Result<ThemeMigration, String> {
    let mut journal = read_journal(local)?;
    let themes = local.join("themes");
    fs::create_dir_all(&themes).map_err(|error| error.to_string())?;
    reject_link(&themes)?;
    finish_migrations(local, &mut journal)?;
    let layouts = local.join("layouts").join("Main Page");
    if layouts.is_dir() {
        let mut files = Vec::new(); walk_files(&layouts, &mut files)?;
        for file in files.into_iter().filter(|path| path.extension().is_some_and(|value| value.eq_ignore_ascii_case("json"))) {
            let Ok(value) = read_json(&file) else { continue; };
            let Ok(target) = saved_target(&value) else { continue; };
            let folder = match target {
                None => "main".to_string(),
                Some(name) => match registered.iter().find(|item| item.eq_ignore_ascii_case(&name)) {
                    Some(canonical) => canonical.clone(),
                    None => { let warning = format!("Theme {} remains in place because program {name} is not registered.", file.display());
                        if !journal.warnings.contains(&warning) { journal.warnings.push(warning); } continue; }
                },
            };
            let target = safe_theme_path(&themes, &folder, false)?;
            fs::create_dir_all(&target).map_err(|error| error.to_string())?;
            add_migration(local, &file, &target, &mut journal)?;
        }
    }
    let legacy = local.join("blender_themes");
    if legacy.is_dir() {
        reject_link(&legacy)?;
        if let Some(blender) = registered.iter().find(|name| name.eq_ignore_ascii_case("Blender")) {
            let target = safe_theme_path(&themes, blender, false)?;
            fs::create_dir_all(&target).map_err(|error| error.to_string())?;
            for entry in fs::read_dir(&legacy).map_err(|error| error.to_string())? {
                let entry = entry.map_err(|error| error.to_string())?;
                let path = entry.path();
                if entry.file_name().to_string_lossy().starts_with('.') { continue; }
                reject_link(&path)?;
                let mut files = Vec::new(); walk_files(&path, &mut files)?;
                if files.iter().any(|file| read_json(file).ok().and_then(|value| saved_target(&value).ok()).flatten().is_some_and(|name| name.eq_ignore_ascii_case(blender))) {
                    add_migration(local, &path, &target, &mut journal)?;
                }
            }
            // The root alias also repairs release-library configuration and older owner paths.
            if !journal.mappings.iter().any(|mapping| mapping.from == legacy.display().to_string()) {
                journal.mappings.push(ThemePathMapping { from: legacy.display().to_string(), to: target.display().to_string() });
            }
        }
    }
    write_journal(local, &journal)?;
    finish_migrations(local, &mut journal)?;
    let release_config = local.join("program-package-sources.json");
    if release_config.is_file() {
        let mut value = read_json(&release_config)?;
        if let Some(library) = value.get_mut("blenderThemeLibrary") {
            if remap_value(library, &journal.mappings) {
                let backup = themes.join(".migration-backups-v1").join("program-package-sources.json");
                if !backup.exists() { copy_tree(&release_config, &backup)?; }
                write_json_file(&release_config, &serde_json::to_vec_pretty(&value).map_err(|error| error.to_string())?, AtomicWriteMode::Replace)?;
            }
        }
    }
    Ok(journal)
}

pub(crate) fn migrate_theme_libraries_on_startup() -> Result<(), String> {
    let _guard = MIGRATION_LOCK.get_or_init(|| Mutex::new(())).lock().map_err(|_| "Theme migration lock is poisoned.")?;
    let journal = migrate_at(&resolve_flowcell_local_root()?, &list_program_folders()?)?;
    for warning in &journal.warnings { append_flowcell_local_log("themes.log", warning); }
    Ok(())
}

fn theme_display_name(name: &str) -> &str {
    for suffix in [".flowcell-theme-pack.json", ".flowtheme.json", ".json"] {
        if let Some(base) = name.get(..name.len().saturating_sub(suffix.len())) {
            if name.get(base.len()..).is_some_and(|ending| ending.eq_ignore_ascii_case(suffix)) && !base.is_empty() {
                return base;
            }
        }
    }
    name
}

fn library_theme_name<'a>(theme: &'a Value, path: &'a Path, program: Option<&str>, supplied: bool) -> &'a str {
    let filename = path.file_name().and_then(|value| value.to_str()).unwrap_or("Theme");
    let saved_name = theme.get("name").and_then(Value::as_str).filter(|name| !name.trim().is_empty());
    // Older program-theme saves used the same generic internal name for
    // every file. Show the chosen filename so those saves stay identifiable.
    if !supplied && program.is_some_and(|program| saved_name.is_some_and(|name| name.eq_ignore_ascii_case(&format!("{program} Theme")))) {
        return theme_display_name(filename);
    }
    theme_display_name(saved_name.unwrap_or(filename))
}

fn collect_library_themes(root: &Path, selected: Option<&str>, supplied: bool) -> Result<Vec<Value>, String> {
    let mut result = Vec::new();
    let mut pending = vec![root.to_path_buf()];
    while let Some(folder) = pending.pop() {
        reject_link(&folder)?;
        for entry in fs::read_dir(&folder).map_err(|error| error.to_string())? {
            let entry = entry.map_err(|error| error.to_string())?;
            if entry.file_name().to_string_lossy().starts_with('.') { continue; }
            let path = entry.path(); reject_link(&path)?;
            if path.is_dir() { pending.push(path); continue; }
            let Ok(theme) = read_json(&path) else { continue; };
            if validate_theme_target(&theme, selected).is_err() { continue; }
            let name = library_theme_name(&theme, &path, selected, supplied);
            result.push(json!({ "name": name, "path": path.display().to_string(), "supplied": supplied,
                "format": theme.get("kind").or_else(|| theme.get("format")), "target": theme.get("target"),
                "preview": theme.get("preview"), "dependencies": theme.get("dependencies") }));
        }
    }
    Ok(result)
}

// Publish only into an absent path. A local save can race with theme seeding,
// so a check followed by an ordinary replacing rename is not sufficient.
#[cfg(windows)]
fn publish_seed_without_overwrite(source: &Path, destination: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::MoveFileExW;
    let source_wide: Vec<_> = source.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let destination_wide: Vec<_> = destination.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    if unsafe { MoveFileExW(source_wide.as_ptr(), destination_wide.as_ptr(), 0) } == 0 {
        return Err(io_error("Cannot publish local theme", destination, std::io::Error::last_os_error()));
    }
    Ok(())
}

#[cfg(not(windows))]
fn publish_seed_without_overwrite(_source: &Path, _destination: &Path) -> Result<(), String> {
    Err("Seeding supplied themes requires Windows atomic file operations.".into())
}

fn seed_package_files(folder: &Path, theme_path: &Path, selected: Option<&str>) -> Result<Vec<PathBuf>, String> {
    let mut all = Vec::new();
    walk_files(folder, &mut all)?;
    Ok(all.into_iter().filter(|file| {
        // A shared folder may contain multiple themes. Copy just this theme's
        // manifest, while retaining the sibling files needed for its assets.
        file == theme_path || !read_json(file).ok().is_some_and(|value| validate_theme_target(&value, selected).is_ok())
    }).collect())
}

// Seed each supplied theme only once. Local edits and deliberate deletions stay
// local; supplied packages (including sibling images) are never modified.
fn seed_supplied_themes(local: &Path, supplied: &Path, selected: Option<&str>) -> Result<(), String> {
    let _guard = MIGRATION_LOCK.get_or_init(|| Mutex::new(())).lock().map_err(|_| "Theme library lock is poisoned.")?;
    let supplied_entries = collect_library_themes(supplied, selected, true)?;
    if supplied_entries.is_empty() { return Ok(()); }
    let mut names: std::collections::HashSet<String> = collect_library_themes(local, selected, false)?.iter()
        .filter_map(|entry| entry.get("name").and_then(Value::as_str).map(str::to_lowercase)).collect();
    let journal = safe_theme_path(local, ".supplied-seed-v1", false)?;
    let deleted = deleted_supplied_theme_names(local)?;
    fs::create_dir_all(&journal).map_err(|error| io_error("Cannot create theme seed journal", &journal, error))?;
    reject_link(&journal)?;
    let staging_root = safe_theme_path(local, ".supplied-seed-staging", false)?;
    fs::create_dir_all(&staging_root).map_err(|error| io_error("Cannot create theme staging root", &staging_root, error))?;
    reject_link(&staging_root)?;
    for entry in supplied_entries {
        let name = entry["name"].as_str().ok_or("Supplied theme has no name.")?.to_lowercase();
        let source = PathBuf::from(entry["path"].as_str().ok_or("Supplied theme has no path.")?);
        let relative = source.strip_prefix(supplied).map_err(|error| error.to_string())?;
        let identity = format!("{:x}", Sha256::digest(relative.to_string_lossy().replace('\\', "/").to_lowercase().as_bytes()));
        let marker = journal.join(format!("{identity}.json"));
        if marker.exists() { reject_link(&marker)?; continue; }
        // A deleted theme stays deleted, even when a later version supplies it again.
        if deleted.contains(&name) { continue; }
        if !names.contains(&name) {
            let parts: Vec<_> = relative.components().collect();
            let timestamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
            let staging = staging_root.join(format!("{}-{timestamp}-{}", std::process::id(), &identity[..12]));
            fs::create_dir(&staging).map_err(|error| io_error("Cannot create theme staging folder", &staging, error))?;
            let staged = staging.join("theme");
            let result = (|| {
                let source_folder = source.parent().ok_or("Supplied theme has no folder.")?;
                let asset_name = source.file_stem().map(|stem| format!("{}.assets", stem.to_string_lossy()));
                let adjacent_assets = asset_name.as_ref().map(|name| source_folder.join(name)).filter(|path| path.is_dir());
                let packaged = parts.len() > 1 || adjacent_assets.is_some();
                let relative_name = relative.to_string_lossy().into_owned();
                let destination_name = if parts.len() > 1 {
                    source_folder.file_name().ok_or("Supplied theme folder has no name.")?.to_string_lossy().into_owned()
                } else if packaged {
                    format!("{}-theme", relative_name.strip_suffix(".json").unwrap_or(&relative_name))
                } else { relative_name };
                if parts.len() > 1 {
                    fs::create_dir(&staged).map_err(|error| io_error("Cannot stage theme", &staged, error))?;
                    for file in seed_package_files(source_folder, &source, selected)? {
                        let target = staged.join(file.strip_prefix(source_folder).map_err(|error| error.to_string())?);
                        if let Some(parent) = target.parent() { fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
                        fs::copy(&file, &target).map_err(|error| io_error("Cannot stage supplied theme", &file, error))?;
                        if fs::read(&file).map_err(|error| error.to_string())? != fs::read(&target).map_err(|error| error.to_string())? {
                            return Err(format!("Supplied theme copy does not match {}", file.display()));
                        }
                    }
                } else if let Some(assets) = &adjacent_assets {
                    fs::create_dir(&staged).map_err(|error| io_error("Cannot stage theme", &staged, error))?;
                    let staged_assets = staged.join(asset_name.as_ref().unwrap());
                    copy_tree(assets, &staged_assets)?;
                    verify_copy(assets, &staged_assets, &[])?;
                } else {
                    fs::copy(&source, &staged).map_err(|error| io_error("Cannot stage supplied theme", &source, error))?;
                    verify_copy(&source, &staged, &[])?;
                }
                let primary = safe_theme_path(local, &destination_name, false)?;
                let alternate_name = if packaged { format!("{destination_name}-{}", &identity[..12]) }
                    else { format!("{}-{}.json", destination_name.strip_suffix(".json").unwrap_or(&destination_name), &identity[..12]) };
                let alternate = safe_theme_path(local, &alternate_name, false)?;
                for destination in [&primary, &alternate] {
                    if let Some(assets) = adjacent_assets.as_ref().filter(|_| parts.len() == 1) {
                        let mut theme = read_json(&source)?;
                        let asset_destination = destination.join(asset_name.as_ref().unwrap()).display().to_string();
                        remap_value(&mut theme, &[
                            ThemePathMapping { from: assets.display().to_string(), to: asset_destination.clone() },
                            ThemePathMapping { from: asset_name.as_ref().unwrap().clone(), to: asset_destination },
                        ]);
                        fs::write(staged.join(source.file_name().ok_or("Supplied theme has no filename.")?),
                            serde_json::to_vec_pretty(&theme).map_err(|error| error.to_string())?).map_err(|error| error.to_string())?;
                    }
                    if publish_seed_without_overwrite(&staged, destination).is_ok() { return Ok(()); }
                    // A concurrent save may have published this theme while we
                    // staged it. Preserve it and do not create a duplicate.
                    let now = collect_library_themes(local, selected, false)?;
                    if now.iter().any(|entry| entry.get("name").and_then(Value::as_str).is_some_and(|value| value.eq_ignore_ascii_case(&name))) {
                        return Ok(());
                    }
                    if !destination.exists() { return Err(format!("Could not publish local theme: {}", destination.display())); }
                }
                Err(format!("Local theme destinations already exist for {}", source.display()))
            })();
            // This directory was created exclusively for this attempt. Any
            // interrupted previous attempts remain hidden for recovery.
            let cleanup = fs::remove_dir_all(&staging).map_err(|error| io_error("Cannot remove temporary theme staging folder", &staging, error));
            result?;
            cleanup?;
            names.insert(name);
        }
        match fs::OpenOptions::new().write(true).create_new(true).open(&marker) {
            Ok(mut marker_file) => {
                use std::io::Write;
                marker_file.write_all(b"{}\n").map_err(|error| io_error("Cannot record supplied theme", &marker, error))?;
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => reject_link(&marker)?,
            Err(error) => return Err(io_error("Cannot record supplied theme", &marker, error)),
        }
    }
    Ok(())
}

/// The read-only theme folders a target's library also lists: a program's supplied library, or FlowCell's own.
fn supplied_theme_roots(selected: Option<&str>) -> Result<Vec<PathBuf>, String> {
    let mut roots = Vec::new();
    if let Some(program) = selected {
        let program = require_registered_program_name(program)?;
        let root = resolve_program_directory(&program)?;
        let manifest = read_json(&root.join("flowcell.program.json"))?;
        if let Some(library) = manifest.get("themeLibrary").and_then(Value::as_str) {
            let supplied = safe_theme_path(&root, library, false)?;
            if supplied.is_dir() { roots.push(supplied); }
        }
    } else if let Some(resource) = installed_resource_root() {
        let supplied = resource.join("themes").join("main");
        if supplied.is_dir() { roots.push(supplied); }
    } else if let Some(repo) = resolve_repo_root() {
        let supplied = repo.join("FlowCellFrontend").join("public").join("themes").join("main");
        if supplied.is_dir() { roots.push(supplied); }
    }
    Ok(roots)
}

// Deleted supplied themes, by lowercase library name. Supplied folders are read-only, so a deleted supplied theme
// is hidden here instead and never seeded again.
const DELETED_SUPPLIED_THEMES: &str = ".deleted-supplied-themes-v1.json";

fn deleted_supplied_theme_names(local: &Path) -> Result<std::collections::HashSet<String>, String> {
    let path = local.join(DELETED_SUPPLIED_THEMES);
    if !path.exists() { return Ok(Default::default()); }
    reject_link(&path)?;
    Ok(read_json(&path)?.as_array().map(|names| names.iter().filter_map(Value::as_str).map(str::to_lowercase).collect())
        .unwrap_or_default())
}

fn remember_deleted_supplied_theme(local: &Path, name: &str) -> Result<(), String> {
    let mut names: Vec<String> = deleted_supplied_theme_names(local)?.into_iter().collect();
    let name = name.to_lowercase();
    if names.contains(&name) { return Ok(()); }
    names.push(name);
    names.sort();
    let path = local.join(DELETED_SUPPLIED_THEMES);
    let mode = if path.exists() { AtomicWriteMode::Replace } else { AtomicWriteMode::Create };
    let bytes = serde_json::to_vec_pretty(&names).map_err(|error| error.to_string())?;
    write_json_file(&path, &bytes, mode)
}

#[tauri::command]
pub(crate) fn list_flowcell_themes(program_name: Option<String>) -> Result<Vec<Value>, String> {
    let selected = program_name.as_deref().filter(|name| !name.trim().is_empty());
    let local = resolve_theme_directory(selected)?;
    let roots = supplied_theme_roots(selected)?;
    for root in &roots { seed_supplied_themes(&local, root, selected)?; }
    let deleted = deleted_supplied_theme_names(&local)?;
    let mut result = collect_library_themes(&local, selected, false)?;
    for root in roots {
        result.extend(collect_library_themes(&root, selected, true)?.into_iter().filter(|entry| {
            !entry.get("name").and_then(Value::as_str).is_some_and(|name| deleted.contains(&name.to_lowercase()))
        }));
    }
    result.sort_by_key(|entry| entry.get("name").and_then(Value::as_str).unwrap_or_default().to_ascii_lowercase());
    Ok(result)
}

/// Delete a library theme. A local theme goes to the Recycle Bin with its asset folder; a supplied theme of the
/// same name is hidden and never seeded again, so a deleted theme stays deleted.
#[tauri::command]
pub(crate) fn delete_flowcell_theme(program_name: Option<String>, path: String) -> Result<(), String> {
    let selected = program_name.as_deref().filter(|name| !name.trim().is_empty());
    let local = resolve_theme_directory(selected)?;
    let target = PathBuf::from(path.trim());
    reject_link(&target)?;
    let canonical = target.canonicalize().map_err(|error| io_error("Cannot find theme", &target, error))?;
    let is_local = local.canonicalize().is_ok_and(|root| canonical.starts_with(root));
    let is_supplied = supplied_theme_roots(selected)?.iter()
        .any(|root| root.canonicalize().is_ok_and(|root| canonical.starts_with(root)));
    if !is_local && !is_supplied { return Err("Only themes in the theme library can be deleted.".into()); }
    let theme = read_json(&target)?;
    validate_theme_target(&theme, selected)?;
    let name = library_theme_name(&theme, &target, selected, !is_local).to_string();
    if is_local {
        if let Some(stem) = target.file_stem() {
            let assets = target.with_file_name(format!("{}.assets", stem.to_string_lossy()));
            if assets.is_dir() { reject_link(&assets)?; recycle_directory_path(&assets)?; }
        }
        recycle_file_path(&target)?;
    }
    remember_deleted_supplied_theme(&local, &name)
}

// FlowCell no longer ships Chipped Concrete, Concrete Moss, glass or the green look. Their Main themes, library
// skins and Button presets go to the Recycle Bin once, on the first start after the update.
const RETIRED_CONTENT_MARKER: &str = ".retired-content-v1";
const RETIRED_MAIN_THEMES: &[&str] = &["chipped concrete", "concrete moss", "glass concrete", "green"];
const RETIRED_LIBRARY_PATHS: &[&str] = &[
    "Button editor/Skins/Chipped Concrete",
    "Button editor/Skins/FirstGlass",
    "Button editor/Skins/Chipped Concrete.flowcell-button-skin.txt",
    "Button editor/Skins/Concrete Moss.flowcell-button-skin.txt",
    "Button editor/Skins/Frosted Glass.flowcell-button-skin.txt",
    "Button editor/Skins/Liquid Glass.flowcell-button-skin.txt",
    "Button editor/Skins/Testing Live.flowcell-button-skin.txt",
    "Button editor/Skins/Skull Live Drag.flowcell-button-skin.txt",
    "Button editor/Skins/l9veskull.flowcell-button-skin.txt",
    "Button editor/Skins/Last pill.flowcell-button-skin.txt",
    "Button editor/Skins/Green Basic.flowcell-button-skin.txt",
    "Button editor/Skins/greenhighlight.flowcell-button-skin.txt",
    "Button editor/Skins/Light green, black text, basic.flowcell-button-skin.txt",
    "Button editor/Blender/Collections/Pop/Blender Collection, green highlight..flowcell-button-settings.json",
    "Button editor/Blender/Files/Main/Green basic Blender files.flowcell-button-settings.json",
    "Button editor/Blender/Files/Pop/Blender Files Green Basic.flowcell-button-settings.json",
    "Button editor/Blender/toolset/Pop/Blender align. Green highlight..flowcell-button-settings.json",
    "Button editor/Blender/toolset/Pop/Smart access green.flowcell-button-settings.json",
    "Button editor/FlowCell Main Page/Button Section Rail/Main/Basic green button section..flowcell-button-settings.json",
    "Button editor/FlowCell Main Page/Panel Rail/Main/Basic green panel rails.flowcell-button-settings.json",
    "Button editor/FlowCell Main Page/Program Rail/Main/Green highlight program rail..flowcell-button-settings.json",
    "Button editor/FlowCell Main Page/Program Rail/Main/Program railBasic Green..flowcell-button-settings.json",
    "Button editor/Illustrator/Layers Builder/Pop/greenlock.flowcell-button-settings.json",
];

pub(crate) fn retire_old_flowcell_content_on_startup() -> Result<(), String> {
    let local = resolve_flowcell_local_root()?;
    let marker = local.join(RETIRED_CONTENT_MARKER);
    if marker.exists() { return Ok(()); }
    let themes = resolve_theme_directory(None)?;
    for entry in collect_library_themes(&themes, None, false)? {
        let name = entry["name"].as_str().unwrap_or_default().to_lowercase();
        if !RETIRED_MAIN_THEMES.contains(&name.as_str()) { continue; }
        recycle_file_path(Path::new(entry["path"].as_str().unwrap_or_default()))?;
        remember_deleted_supplied_theme(&themes, &name)?;
    }
    for relative in RETIRED_LIBRARY_PATHS {
        let path = local.join(relative);
        if fs::symlink_metadata(&path).is_err() { continue; }
        reject_link(&path)?;
        if path.is_dir() { recycle_directory_path(&path)?; } else if path.is_file() { recycle_file_path(&path)?; }
    }
    fs::write(&marker, b"1").map_err(|error| io_error("Cannot record retired content", &marker, error))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn library_names_strip_theme_file_suffixes_without_changing_names() {
        assert_eq!(theme_display_name("Nordic Moss.flowtheme.json"), "Nordic Moss");
        assert_eq!(theme_display_name("光.flowcell-theme-pack.JSON"), "光");
        assert_eq!(theme_display_name("Concrete.json"), "Concrete");
        assert_eq!(theme_display_name("Concrete.flowtheme collection"), "Concrete.flowtheme collection");
        assert_eq!(theme_display_name(".json"), ".json");
    }

    #[test]
    fn local_program_themes_with_generic_old_names_use_their_filenames() {
        let generic = json!({"name": "Blender Theme"});
        let named = json!({"name": "My Own Name"});
        let path = Path::new("Evening.flowtheme.json");
        assert_eq!(library_theme_name(&generic, path, Some("Blender"), false), "Evening");
        assert_eq!(library_theme_name(&generic, path, Some("Blender"), true), "Blender Theme");
        assert_eq!(library_theme_name(&named, path, Some("Blender"), false), "My Own Name");
        assert_eq!(library_theme_name(&generic, path, None, false), "Blender Theme");
    }

    fn fixture(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("flowcell-theme-{name}-{}-{}", std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir_all(&root).unwrap(); root
    }

    fn put(path: &Path, value: &Value) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, serde_json::to_vec_pretty(value).unwrap()).unwrap();
    }

    #[test]
    #[cfg(windows)]
    fn supplied_themes_seed_local_once_without_overwriting_personal_themes() {
        let root = fixture("supplied-seed");
        let local = root.join("local"); let supplied = root.join("supplied");
        fs::create_dir_all(&local).unwrap(); fs::create_dir_all(&supplied).unwrap();
        let green = |value| json!({"format":"flowcell-tool-package/blender-theme/v1","name":"Green","values":{"tabs_hex":value}});
        put(&local.join("Green/Green.flowcell-theme-pack.json"), &green("#123456"));
        put(&supplied.join("Green/Green.flowcell-theme-pack.json"), &green("#999999"));
        put(&supplied.join("Jaguar/Jaguar.flowcell-theme-pack.json"),
            &json!({"format":"flowcell-tool-package/blender-theme/v1","name":"Jaguar"}));
        fs::write(supplied.join("Jaguar/picture.png"), b"image").unwrap();
        seed_supplied_themes(&local, &supplied, Some("Blender")).unwrap();
        assert_eq!(read_json(&local.join("Green/Green.flowcell-theme-pack.json")).unwrap(), green("#123456"));
        assert_eq!(fs::read(local.join("Jaguar/picture.png")).unwrap(), b"image");
        fs::remove_dir_all(local.join("Jaguar")).unwrap(); // disposable test fixture
        seed_supplied_themes(&local, &supplied, Some("Blender")).unwrap();
        assert!(!local.join("Jaguar").exists(), "opening the library must not restore a deleted personal theme");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    #[cfg(windows)]
    fn deleted_supplied_themes_are_never_seeded_again() {
        let root = fixture("deleted-supplied");
        let local = root.join("local"); let supplied = root.join("supplied");
        fs::create_dir_all(&local).unwrap(); fs::create_dir_all(&supplied).unwrap();
        put(&supplied.join("Jaguar/Jaguar.flowcell-theme-pack.json"),
            &json!({"format":"flowcell-tool-package/blender-theme/v1","name":"Jaguar"}));
        remember_deleted_supplied_theme(&local, "Jaguar").unwrap();
        remember_deleted_supplied_theme(&local, "jaguar").unwrap();
        assert_eq!(read_json(&local.join(DELETED_SUPPLIED_THEMES)).unwrap(), json!(["jaguar"]));
        seed_supplied_themes(&local, &supplied, Some("Blender")).unwrap();
        assert!(!local.join("Jaguar").exists(), "a deleted supplied theme is not copied back");
        fs::remove_dir_all(root).unwrap(); // disposable test fixture
    }

    #[test]
    #[cfg(windows)]
    fn interrupted_and_competing_seed_copies_preserve_existing_data() {
        let root = fixture("supplied-seed-interrupted");
        let local = root.join("local"); let supplied = root.join("supplied");
        fs::create_dir_all(&local).unwrap(); fs::create_dir_all(&supplied).unwrap();
        let first = json!({"format":"flowcell-tool-package/blender-theme/v1","name":"First"});
        let second = json!({"format":"flowcell-tool-package/blender-theme/v1","name":"Second"});
        put(&supplied.join("Shared/First.flowcell-theme-pack.json"), &first);
        put(&supplied.join("Shared/Second.flowcell-theme-pack.json"), &second);
        fs::write(supplied.join("Shared/picture.png"), b"asset").unwrap();
        // A previous interruption leaves hidden staging behind, never a live theme.
        put(&local.join(".supplied-seed-staging/interrupted/theme/First.flowcell-theme-pack.json"), &first);
        seed_supplied_themes(&local, &supplied, Some("Blender")).unwrap();
        let entries = collect_library_themes(&local, Some("Blender"), false).unwrap();
        assert_eq!(entries.len(), 2, "a shared source folder must not duplicate its themes");
        for entry in entries {
            let path = PathBuf::from(entry["path"].as_str().unwrap());
            assert_eq!(fs::read(path.parent().unwrap().join("picture.png")).unwrap(), b"asset");
        }
        let staged = root.join("private-staged"); let existing = root.join("existing");
        fs::write(&staged, b"staged").unwrap(); fs::write(&existing, b"local save").unwrap();
        assert!(publish_seed_without_overwrite(&staged, &existing).is_err());
        assert_eq!(fs::read(&existing).unwrap(), b"local save");
        assert_eq!(fs::read(&staged).unwrap(), b"staged");
        let staged_dir = root.join("private-staged-dir"); let existing_dir = root.join("existing-dir");
        fs::create_dir(&staged_dir).unwrap(); fs::create_dir(&existing_dir).unwrap();
        fs::write(staged_dir.join("theme.json"), b"staged").unwrap();
        fs::write(existing_dir.join("theme.json"), b"local save").unwrap();
        assert!(publish_seed_without_overwrite(&staged_dir, &existing_dir).is_err());
        assert_eq!(fs::read(existing_dir.join("theme.json")).unwrap(), b"local save");
        assert_eq!(fs::read(staged_dir.join("theme.json")).unwrap(), b"staged");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    #[cfg(windows)]
    fn supplied_flat_theme_keeps_adjacent_assets_in_local_copy() {
        let root = fixture("supplied-seed-assets");
        let local = root.join("local"); let supplied = root.join("supplied");
        fs::create_dir_all(&local).unwrap(); fs::create_dir_all(&supplied).unwrap();
        let asset = supplied.join("Flat.flowtheme.assets/picture.png");
        fs::create_dir_all(asset.parent().unwrap()).unwrap(); fs::write(&asset, b"image").unwrap();
        put(&supplied.join("Flat.flowtheme.json"), &json!({"kind":"FlowCellTheme","version":2,
            "name":"Flat","target":{"kind":"flowcell","page":"main"},
            "page":{"assets":{"background-image":{"mode":"custom","path":asset.display().to_string()}}}}));
        seed_supplied_themes(&local, &supplied, None).unwrap();
        let entries = collect_library_themes(&local, None, false).unwrap();
        assert_eq!(entries.len(), 1);
        let copy = read_json(Path::new(entries[0]["path"].as_str().unwrap())).unwrap();
        let copied_asset = PathBuf::from(copy["page"]["assets"]["background-image"]["path"].as_str().unwrap());
        assert!(copied_asset.starts_with(&local));
        assert_eq!(fs::read(copied_asset).unwrap(), b"image");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn repeated_startup_keeps_the_existing_migration_journal() {
        let root = fixture("unchanged-journal");
        migrate_at(&root, &[]).unwrap();
        let path = journal_path(&root);
        let file = fs::OpenOptions::new().write(true).open(&path).unwrap();
        file.set_modified(UNIX_EPOCH + Duration::from_secs(1_700_000_000)).unwrap();
        let previous = file.metadata().unwrap().modified().unwrap();
        drop(file);
        migrate_at(&root, &[]).unwrap();
        assert_eq!(fs::metadata(path).unwrap().modified().unwrap(), previous);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn nested_theme_paths_reject_traversal_and_keep_unicode_program_folders() {
        let root = fixture("paths");
        let path = safe_theme_path(&root, "themes/Fusion 360/光/theme.json", true).unwrap();
        assert!(path.parent().unwrap().is_dir());
        for unsafe_path in ["../escape", "themes/../escape", "C:/escape", "/escape", "themes//escape", "themes/./escape", "themes/folder./escape", "themes/CON.txt", "themes/nul", "themes/LPT1.png"] {
            assert!(safe_theme_path(&root, unsafe_path, true).is_err(), "{unsafe_path}");
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn target_validation_rejects_cross_target_and_preserves_legacy_readability() {
        assert!(validate_theme_target(&json!({"kind":"FlowCellTheme","version":2,"target":{"kind":"flowcell","page":"main"}}), None).is_ok());
        assert!(validate_theme_target(&json!({"kind":"FlowCellPortableTheme","version":1,"target":{"kind":"program","programName":"Blender"}}), Some("blender")).is_ok());
        assert!(validate_theme_target(&json!({"kind":"FlowCellTheme","version":2,"target":{"kind":"program","programName":"Blender"}}), None).is_err());
        for format in ["flowcell-tool-package/blender-theme/v1", "flowcell-blender-theme-pack-v1", "flowcell-blender-theme-v1"] {
            assert!(validate_theme_target(&json!({"format":format}), Some("Blender")).is_ok());
            assert!(validate_theme_target(&json!({"format":format}), Some("Krita")).is_err());
        }
    }

    #[test]
    fn bundled_main_looks_keep_their_mode_when_the_theme_is_stored() {
        for mode in ["nordic-moss", "icelandic-lava-sand", "shrubland-australian-gravel"] {
            let mut theme = json!({"kind":"FlowCellTheme","version":2,
                "target":{"kind":"flowcell","page":"main"},
                "page":{"assets":{"background-image":{"mode":mode,"path":null}}}});
            let original = theme.clone();
            assert!(validate_theme_target(&theme, None).is_ok());
            store_page_theme_assets(&mut theme, Path::new("themes/Look.flowtheme.json")).unwrap();
            assert_eq!(theme, original);
        }
    }

    #[test]
    fn migration_routes_themes_preserves_layouts_and_same_name_conflicts() {
        let root = fixture("migration");
        let layouts = root.join("layouts/Main Page");
        let image = root.join("background.png"); fs::write(&image, b"main image").unwrap();
        let main = json!({"kind":"FlowCellTheme","version":2,"target":{"kind":"flowcell","page":"main"},"buttons":[],"page":{"assets":{"background-image":{"mode":"custom","path":image.display().to_string()}}}});
        put(&layouts.join("Main.flowtheme.json"), &main);
        put(&layouts.join("Desktop.json"), &json!({"Kind":"FlowCellWindowLayout","Version":10}));
        put(&layouts.join("Blender.flowtheme.json"), &json!({"kind":"FlowCellTheme","version":2,"target":{"kind":"program","programName":"blender"}}));
        put(&root.join("themes/main/Main.flowtheme.json"), &json!({"personal":"untouched"}));
        let legacy = root.join("blender_themes/Named");
        put(&legacy.join("Named.flowcell-theme-pack.json"), &json!({"format":"flowcell-tool-package/blender-theme/v1","assets":{"picture":"image.png"},"values":{"theme_image_path":legacy.join("image.png").display().to_string()}}));
        fs::write(legacy.join("image.png"), b"image bytes").unwrap();
        let journal = migrate_at(&root, &["Blender".into()]).unwrap();
        assert_eq!(journal.entries.len(), 3);
        assert!(journal.entries.iter().all(|entry| entry.complete && Path::new(&entry.backup).exists() && !Path::new(&entry.source).exists()));
        assert!(layouts.join("Desktop.json").exists());
        assert_eq!(read_json(&root.join("themes/main/Main.flowtheme.json")).unwrap(), json!({"personal":"untouched"}));
        let main_entry = journal.entries.iter().find(|entry| entry.source.ends_with("Main.flowtheme.json")).unwrap();
        assert_eq!(main_entry.asset_mappings.len(), 1);
        assert!(image.exists());
        assert_eq!(fs::read(&main_entry.asset_mappings[0].to).unwrap(), b"main image");
        assert_eq!(read_json(Path::new(&main_entry.destination)).unwrap()["page"]["assets"]["background-image"]["path"], normalized_path(&main_entry.asset_mappings[0].to));
        assert!(root.join("themes/Blender/Blender.flowtheme.json").exists());
        assert_eq!(fs::read(root.join("themes/Blender/Named/image.png")).unwrap(), b"image bytes");
        let migrated = read_json(&root.join("themes/Blender/Named/Named.flowcell-theme-pack.json")).unwrap();
        assert_eq!(migrated["values"]["theme_image_path"], normalized_path(&root.join("themes/Blender/Named/image.png").display().to_string()));
        let resumed = migrate_at(&root, &["Blender".into()]).unwrap();
        assert_eq!(resumed.entries.len(), 3);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn migration_resumes_published_copy_and_refuses_conflicting_destination() {
        let root = fixture("resume");
        let source = root.join("layouts/Main Page/Theme.flowtheme.json");
        put(&source, &json!({"kind":"FlowCellTheme","version":2,"target":{"kind":"flowcell","page":"main"}}));
        let target = root.join("themes/main"); fs::create_dir_all(&target).unwrap();
        let mut journal = read_journal(&root).unwrap();
        add_migration(&root, &source, &target, &mut journal).unwrap();
        let destination = PathBuf::from(&journal.entries[0].destination);
        copy_tree(&source, &destination).unwrap();
        put(&destination, &json!({"conflict":true}));
        assert!(finish_migrations(&root, &mut journal).is_err());
        assert!(source.exists());
        fs::copy(&source, &destination).unwrap();
        finish_migrations(&root, &mut journal).unwrap();
        assert!(journal.entries[0].complete);
        assert!(Path::new(&journal.entries[0].backup).exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn failed_migration_retains_every_original_until_all_copies_are_verified() {
        let root = fixture("batch-failure");
        let target = root.join("themes/main"); fs::create_dir_all(&target).unwrap();
        let mut journal = read_journal(&root).unwrap();
        for name in ["first", "second"] {
            let source = root.join("layouts/Main Page").join(format!("{name}.flowtheme.json"));
            put(&source, &json!({"kind":"FlowCellTheme","version":2,"target":{"kind":"flowcell","page":"main"}}));
            add_migration(&root, &source, &target, &mut journal).unwrap();
        }
        put(Path::new(&journal.entries[1].destination), &json!({"conflicting":true}));
        assert!(finish_migrations(&root, &mut journal).is_err());
        assert!(journal.entries.iter().all(|entry| !entry.complete && Path::new(&entry.source).exists()));
        fs::remove_dir_all(root).unwrap();
    }
}
