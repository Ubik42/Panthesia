//! `panthesia new --spec <file.json>`: create or complete `.panthesia` song manifests in bulk,
//! without the program window. Panthesia only opens manifests, so a music collection gets its
//! manifests here first (a collection's own folders keep their files; the manifest sits beside
//! the main performance and references the other files in the same folder).
//!
//! The spec is a JSON array; each entry:
//! `{ "manifest": <path>, "main": <midi>, "versions": [<midi>...], "sources": [<audio>...], "cover": <image>,
//!    "title": ..., "artist": ..., "metadata": { ... } }`.
//! An existing manifest is completed, never overwritten: missing title, artist and metadata
//! keys are filled and files it does not reference yet are added. Output: one JSON summary.
use crate::manifest_store::{self, Located};
use crate::song_files;
use panthesia_core::manifest::Manifest;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};

#[derive(Deserialize)]
struct Entry {
    manifest: PathBuf,
    main: PathBuf,
    #[serde(default)]
    versions: Vec<PathBuf>,
    cover: Option<PathBuf>,
    /// Original recordings (role `source`).
    #[serde(default)]
    sources: Vec<PathBuf>,
    title: Option<String>,
    artist: Option<String>,
    #[serde(default)]
    metadata: Map<String, Value>,
}

/// Version label from a file name: the name with the song's own name removed.
fn version_label(file: &Path, main: &Path) -> Option<String> {
    let name = file.file_stem()?.to_string_lossy().to_string();
    let song = main.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let label = name.replace(&song, "").trim_matches(|c: char| c.is_whitespace() || "-_·（）()[]【】《》「」+".contains(c)).to_string();
    Some(if label.is_empty() { name } else { label })
}

fn ensure(entry: &Entry) -> Result<&'static str, String> {
    let dir = entry.manifest.parent().ok_or("清单位置无效")?.to_path_buf();
    let existed = entry.manifest.exists();
    let mut located = if existed {
        manifest_store::read(&entry.manifest)?
    } else {
        let relative = manifest_store::relative_path(&dir, &entry.main).ok_or("主版本不在清单所在磁盘")?;
        if relative.contains('/') {
            return Err("主版本须与清单在同一文件夹".into());
        }
        let (hash, bytes) = manifest_store::hash_file(&entry.main)?;
        Located { path: entry.manifest.clone(), manifest: Manifest::for_performance(&relative, &hash, bytes, None), read_only: false }
    };
    if located.read_only {
        return Err("清单来自更新版本的程序，不写回".into());
    }
    let m = &mut located.manifest;
    let mut changed = !existed;
    if m.title.is_none() && entry.title.is_some() {
        m.title = entry.title.clone();
        changed = true;
    }
    if m.artist.is_none() && entry.artist.is_some() {
        m.artist = entry.artist.clone();
        changed = true;
    }
    for (key, value) in &entry.metadata {
        if !m.metadata.contains_key(key) {
            m.metadata.insert(key.clone(), value.clone());
            changed = true;
        }
    }
    let known = |m: &Manifest, file: &Path| {
        manifest_store::relative_path(&dir, file).is_some_and(|rel| m.files.iter().any(|f| f.path.eq_ignore_ascii_case(&rel)))
    };
    for version in &entry.versions {
        if !known(m, version) {
            song_files::add_file(m, &dir, version, "performance", None, version_label(version, &entry.main))?;
            changed = true;
        }
    }
    for source in &entry.sources {
        if !known(m, source) {
            song_files::add_file(m, &dir, source, "source", None, None)?;
            changed = true;
        }
    }
    if let Some(cover) = &entry.cover {
        if !m.files.iter().any(|f| f.role == "cover") && !known(m, cover) {
            song_files::add_file(m, &dir, cover, "cover", None, None)?;
            changed = true;
        }
    }
    if !changed {
        return Ok("unchanged");
    }
    m.validate().map_err(|e| e.to_string())?;
    manifest_store::write(&located)?;
    Ok(if existed { "completed" } else { "created" })
}

pub fn run(args: &[std::ffi::OsString]) -> (i32, String) {
    let mut spec = None;
    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        if arg == "--spec" {
            spec = iter.next().map(PathBuf::from);
        }
    }
    let Some(spec) = spec else {
        return (2, json!({ "error": "用法：panthesia new --spec <清单规格.json>" }).to_string());
    };
    let entries: Vec<Entry> = match std::fs::read(&spec).map_err(|e| e.to_string()).and_then(|b| serde_json::from_slice(&b).map_err(|e| e.to_string())) {
        Ok(entries) => entries,
        Err(e) => return (2, json!({ "error": format!("规格文件无法读取：{e}") }).to_string()),
    };
    let (mut created, mut completed, mut unchanged) = (0, 0, 0);
    let mut errors = Vec::new();
    for entry in &entries {
        match ensure(entry) {
            Ok("created") => created += 1,
            Ok("completed") => completed += 1,
            Ok(_) => unchanged += 1,
            Err(e) => errors.push(json!({ "manifest": entry.manifest, "error": e })),
        }
    }
    let code = if errors.is_empty() { 0 } else { 1 };
    (code, json!({ "created": created, "completed": completed, "unchanged": unchanged, "errors": errors }).to_string())
}
