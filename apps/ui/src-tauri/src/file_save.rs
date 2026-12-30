//! Saves a file from a remote computer to this computer's Downloads folder.
//!
//! The web app receives a file in small parts and hands each one over, so its size is limited by
//! the disk and not by memory. The parts collect in the app's cache folder, and the file appears in
//! Downloads only when it is complete.

use crate::raw_ipc::{body_bytes, header};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};
use tauri::{ipc::Request, AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

const SAVE_ID_HEADER: &str = "x-happier-save-id";
const MAX_NAME_BYTES: usize = 200;

struct OpenSave {
    file: File,
    partial: PathBuf,
    name: String,
}

#[derive(Default)]
pub struct FileSaves {
    open: Mutex<HashMap<String, OpenSave>>,
    saved: Mutex<HashSet<PathBuf>>,
    next: AtomicU64,
}

fn safe_file_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let cleaned: String = last
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect();
    let cleaned = cleaned.trim();
    if cleaned.is_empty() || cleaned.chars().all(|c| c == '.') {
        return "download".into();
    }
    if cleaned.len() <= MAX_NAME_BYTES {
        return cleaned.into();
    }
    let (stem, extension) = split_name(cleaned);
    let extension = if extension.len() < 32 { extension } else { "" };
    let mut end = MAX_NAME_BYTES - extension.len();
    end = end.min(stem.len());
    while !stem.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}{extension}", &stem[..end])
}

/// The name before its extension, and the extension with its dot.
fn split_name(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(dot) if dot > 0 => name.split_at(dot),
        _ => (name, ""),
    }
}

/// Claims a free name in `folder`, adding " (1)", " (2)" and so on when it is taken.
fn claim_target(folder: &Path, name: &str) -> io::Result<PathBuf> {
    let (stem, extension) = split_name(name);
    for attempt in 0..10_000 {
        let candidate = folder.join(match attempt {
            0 => name.to_string(),
            _ => format!("{stem} ({attempt}){extension}"),
        });
        match OpenOptions::new().write(true).create_new(true).open(&candidate) {
            Ok(_) => return Ok(candidate),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "No free file name"))
}

fn move_into_place(partial: &Path, target: &Path) -> io::Result<()> {
    if fs::rename(partial, target).is_ok() {
        return Ok(());
    }
    // Downloads can be on another disk than the cache folder.
    fs::copy(partial, target)?;
    fs::remove_file(partial)
}

fn partial_folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map(|folder| folder.join("downloads"))
        .map_err(|error| error.to_string())
}

#[tauri::command(async)]
pub fn desktop_file_save_begin(
    app: AppHandle,
    saves: State<'_, FileSaves>,
    name: String,
) -> Result<String, String> {
    let folder = partial_folder(&app)?;
    let save_id = saves.next.fetch_add(1, Ordering::Relaxed).to_string();
    let mut open = saves.open.lock().map_err(|error| error.to_string())?;
    if open.is_empty() {
        // Nothing is being saved, so whatever is here was left by an app that closed midway.
        let _ = fs::remove_dir_all(&folder);
    }
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let partial = folder.join(format!("{save_id}.part"));
    let file = File::create(&partial).map_err(|error| error.to_string())?;
    open.insert(
        save_id.clone(),
        OpenSave { file, partial, name: safe_file_name(&name) },
    );
    Ok(save_id)
}

/// Appends the bytes in the request body.
#[tauri::command(async)]
pub fn desktop_file_save_write(
    request: Request<'_>,
    saves: State<'_, FileSaves>,
) -> Result<(), String> {
    let save_id = header(&request, SAVE_ID_HEADER)?;
    let bytes = body_bytes(&request)?;
    let mut open = saves.open.lock().map_err(|error| error.to_string())?;
    let save = open.get_mut(save_id).ok_or("This download is closed")?;
    save.file.write_all(&bytes).map_err(|error| error.to_string())
}

/// Moves the complete file into Downloads and returns its path.
#[tauri::command(async)]
pub fn desktop_file_save_finish(
    app: AppHandle,
    saves: State<'_, FileSaves>,
    save_id: String,
) -> Result<String, String> {
    let save = saves
        .open
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&save_id)
        .ok_or("This download is closed")?;
    drop(save.file);
    let result = (|| {
        let folder = app.path().download_dir().map_err(|error| error.to_string())?;
        fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
        let target = claim_target(&folder, &save.name).map_err(|error| error.to_string())?;
        if let Err(error) = move_into_place(&save.partial, &target) {
            let _ = fs::remove_file(&target);
            return Err(error.to_string());
        }
        Ok(target)
    })();
    match result {
        Ok(target) => {
            saves
                .saved
                .lock()
                .map_err(|error| error.to_string())?
                .insert(target.clone());
            Ok(target.to_string_lossy().into_owned())
        }
        Err(error) => {
            let _ = fs::remove_file(&save.partial);
            Err(error)
        }
    }
}

#[tauri::command(async)]
pub fn desktop_file_save_abort(saves: State<'_, FileSaves>, save_id: String) -> Result<(), String> {
    let save = saves
        .open
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&save_id);
    if let Some(save) = save {
        drop(save.file);
        let _ = fs::remove_file(&save.partial);
    }
    Ok(())
}

/// Shows a file saved by this app in Finder. Other paths are refused.
#[tauri::command(async)]
pub fn desktop_file_save_reveal(
    app: AppHandle,
    saves: State<'_, FileSaves>,
    path: String,
) -> Result<(), String> {
    let path = PathBuf::from(path);
    if !saves
        .saved
        .lock()
        .map_err(|error| error.to_string())?
        .contains(&path)
    {
        return Err("This file was not saved by the app".into());
    }
    app.opener()
        .reveal_item_in_dir(&path)
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::{claim_target, move_into_place, safe_file_name, MAX_NAME_BYTES};
    use std::fs;

    #[test]
    fn keeps_a_name_inside_the_folder() {
        assert_eq!(safe_file_name("film ep01.mp4"), "film ep01.mp4");
        assert_eq!(safe_file_name("../../etc/pass:wd"), "passwd");
        assert_eq!(safe_file_name("a\\b\\c.txt"), "c.txt");
        assert_eq!(safe_file_name(".."), "download");
        assert_eq!(safe_file_name(""), "download");
        let long = safe_file_name(&format!("{}.mp4", "电影".repeat(200)));
        assert!(long.len() <= MAX_NAME_BYTES && long.ends_with(".mp4"));
    }

    #[test]
    fn never_replaces_an_existing_file() {
        let folder = tempfile::tempdir().unwrap();
        fs::write(folder.path().join("film.mp4"), "old").unwrap();
        let partial = folder.path().join("1.part");
        fs::write(&partial, "new").unwrap();

        let target = claim_target(folder.path(), "film.mp4").unwrap();
        move_into_place(&partial, &target).unwrap();

        assert_eq!(target, folder.path().join("film (1).mp4"));
        assert_eq!(fs::read_to_string(&target).unwrap(), "new");
        assert_eq!(fs::read_to_string(folder.path().join("film.mp4")).unwrap(), "old");
        assert!(!partial.exists());
    }
}
