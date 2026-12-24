//! Safe unpacking of `.onepkg` CAB archives and `.onetoc2` notebook ordering.

use std::collections::{HashMap, HashSet};
use std::io::{Cursor, Error as IoError, ErrorKind as IoErrorKind, Read};
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use onenote_parser::fs::FileSource;
use onenote_parser::fs::file_source::BytesSource;
use onenote_parser::{FileSystem, Parser};
use serde::Serialize;
use typed_path::{TypedPath, TypedPathBuf};

/// Hard limits to defend against CAB/ZIP bombs in untrusted input.
pub const MAX_PACKAGE_ENTRIES: usize = 512;
pub const MAX_SINGLE_FILE_BYTES: u64 = 100 * 1024 * 1024; // 100 MiB per file
pub const MAX_TOTAL_PACKAGE_BYTES: u64 = 250 * 1024 * 1024; // 250 MiB total unpacked

#[derive(Debug)]
pub struct PackageEntry {
    pub path: String,
    pub data: Vec<u8>,
}

#[derive(Debug, Serialize)]
pub struct PackageManifest {
    pub entries: Vec<PackageEntryMeta>,
    pub skipped_entries: usize,
}

#[derive(Debug, Serialize)]
pub struct PackageEntryMeta {
    pub path: String,
    pub size: usize,
}

/// Unpack `.one` and `.onetoc2` entries from a `.onepkg` CAB archive with strict size caps.
pub fn unpack_cab(data: &[u8]) -> Result<(Vec<PackageEntry>, usize), String> {
    let mut cabinet =
        cab::Cabinet::new(Cursor::new(data)).map_err(|e| format!("Could not open .onepkg archive: {e}"))?;

    let names: Vec<String> = cabinet
        .folder_entries()
        .flat_map(|folder| folder.file_entries())
        .map(|entry| entry.name().to_string())
        .collect();

    if names.len() > MAX_PACKAGE_ENTRIES {
        return Err(format!(
            "Archive contains too many files ({}, limit is {MAX_PACKAGE_ENTRIES}).",
            names.len()
        ));
    }

    let mut entries = Vec::new();
    let mut skipped_entries = 0usize;
    let mut total_bytes: u64 = 0;

    for raw_name in names {
        let normalized = normalize_rel_path(&raw_name);
        if normalized.is_empty() {
            continue;
        }
        let lower = normalized.to_ascii_lowercase();
        if !(lower.ends_with(".one") || lower.ends_with(".onetoc2")) {
            skipped_entries += 1;
            continue;
        }

        let reader = cabinet
            .read_file(&raw_name)
            .map_err(|e| format!("Could not read \"{normalized}\" from archive: {e}"))?;

        let mut buf = Vec::new();
        let mut limited = reader.take(MAX_SINGLE_FILE_BYTES + 1);
        limited
            .read_to_end(&mut buf)
            .map_err(|e| format!("Could not decompress \"{normalized}\": {e}"))?;

        if (buf.len() as u64) > MAX_SINGLE_FILE_BYTES {
            return Err(format!(
                "Section \"{normalized}\" exceeds the 100 MB limit."
            ));
        }

        total_bytes = total_bytes
            .checked_add(buf.len() as u64)
            .ok_or_else(|| "Archive unpacked size overflow.".to_string())?;
        if total_bytes > MAX_TOTAL_PACKAGE_BYTES {
            return Err("Archive unpacked size exceeds the 250 MB limit.".to_string());
        }

        entries.push(PackageEntry {
            path: normalized,
            data: buf,
        });
    }

    Ok((entries, skipped_entries))
}

/// Normalize a CAB/ZIP entry path into a clean slash-separated relative path without traversal.
pub fn normalize_rel_path(name: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    for part in name.split(['/', '\\']) {
        match part {
            "" | "." => continue,
            ".." => {
                parts.pop();
            }
            _ => parts.push(part),
        }
    }
    parts.join("/")
}

/// A resolved section entry in original notebook order.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct OrderedSection {
    /// Original normalized relative path (matching the caller's map).
    pub path: String,
    /// Section-group folder names above this section (empty for top-level sections).
    pub groups: Vec<String>,
}

/// The files of a notebook, for a `FileSystem` that only exists in memory. The parser reads the tables of
/// contents from it, and `ordered` records which sections it asks for next.
struct RecordingStore {
    tocs: HashMap<TypedPathBuf, Bytes>,
    sections: HashSet<TypedPathBuf>,
    dirs: HashSet<TypedPathBuf>,
    ordered: Mutex<Vec<String>>,
}

/// Refuses to open a section after recording it: only the order matters here, and each section is
/// parsed on its own later.
#[derive(Clone, Copy)]
struct RecordingFs<'a> {
    store: &'a RecordingStore,
}

impl FileSystem for RecordingFs<'_> {
    fn is_directory(&self, path: TypedPath) -> std::io::Result<bool> {
        Ok(self.store.dirs.contains(&path.to_path_buf()))
    }

    fn read_dir(&self, path: TypedPath) -> std::io::Result<Vec<TypedPathBuf>> {
        let mut out = Vec::new();
        for p in self.store.tocs.keys() {
            if p.parent() == Some(path) {
                out.push(p.clone());
            }
        }
        for p in &self.store.sections {
            if p.parent() == Some(path) {
                out.push(p.clone());
            }
        }
        for p in &self.store.dirs {
            if p.parent() == Some(path) {
                out.push(p.clone());
            }
        }
        out.sort();
        Ok(out)
    }

    fn read_file(&self, path: TypedPath) -> std::io::Result<Vec<u8>> {
        if let Some(bytes) = self.store.tocs.get(&path.to_path_buf()) {
            return Ok(bytes.to_vec());
        }
        if self.store.sections.contains(&path.to_path_buf()) {
            if let Ok(mut list) = self.store.ordered.lock() {
                list.push(path.to_string_lossy().into_owned());
            }
            return Err(IoError::other("deferred"));
        }
        Err(IoError::new(IoErrorKind::NotFound, "not found"))
    }

    fn open_file(&self, path: TypedPath) -> std::io::Result<Arc<dyn FileSource>> {
        if let Some(bytes) = self.store.tocs.get(&path.to_path_buf()) {
            return Ok(Arc::new(BytesSource::new(bytes.clone())));
        }
        if self.store.sections.contains(&path.to_path_buf()) {
            if let Ok(mut list) = self.store.ordered.lock() {
                list.push(path.to_string_lossy().into_owned());
            }
            return Err(IoError::other("deferred"));
        }
        Err(IoError::new(IoErrorKind::NotFound, "not found"))
    }

    fn write_file(&self, _path: TypedPath, _data: &[u8]) -> std::io::Result<()> {
        Err(IoError::new(IoErrorKind::Unsupported, "read-only"))
    }

    fn stream_to_file(&self, _path: TypedPath, _reader: &mut dyn Read) -> std::io::Result<()> {
        Err(IoError::new(IoErrorKind::Unsupported, "read-only"))
    }

    fn make_dir(&self, _path: TypedPath) -> std::io::Result<()> {
        Err(IoError::new(IoErrorKind::Unsupported, "read-only"))
    }

    fn canonicalize(&self, path: TypedPath) -> std::io::Result<TypedPathBuf> {
        Ok(path.to_path_buf())
    }

    fn exists(&self, path: TypedPath) -> std::io::Result<bool> {
        let buf = path.to_path_buf();
        Ok(self.store.tocs.contains_key(&buf)
            || self.store.sections.contains(&buf)
            || self.store.dirs.contains(&buf))
    }
}

/// Resolve the original OneNote section order from `.onetoc2` files and `.one` paths.
/// Any `.one` files not listed in a `.onetoc2` (excluding `OneNote_RecycleBin`) are appended
/// in case-insensitive alphabetical order so nothing is silently lost.
pub fn resolve_section_order(
    toc_files: &[(String, Vec<u8>)],
    section_paths: &[String],
) -> Vec<OrderedSection> {
    const ROOT: &str = "root";

    let mut tocs = HashMap::new();
    let mut sections = HashSet::new();
    let mut dirs = HashSet::new();
    let mut vpath_to_orig: HashMap<String, String> = HashMap::new();
    dirs.insert(TypedPathBuf::from_unix(ROOT));

    let mut add_ancestors = |vpath: &TypedPathBuf| {
        for ancestor in vpath.ancestors().skip(1) {
            if !ancestor.as_bytes().is_empty() {
                dirs.insert(ancestor.to_path_buf());
            }
        }
    };

    let mut root_toc: Option<(usize, TypedPathBuf)> = None;
    for (rel, bytes) in toc_files {
        let norm = normalize_rel_path(rel);
        if norm.is_empty() || is_recycle_bin(&norm) {
            continue;
        }
        let vpath = TypedPathBuf::from_unix(format!("{ROOT}/{norm}"));
        add_ancestors(&vpath);
        let depth = norm.split('/').count();
        let prefer = root_toc
            .as_ref()
            .map(|(best_depth, _)| depth < *best_depth)
            .unwrap_or(true);
        if prefer {
            root_toc = Some((depth, vpath.clone()));
        }
        tocs.insert(vpath, Bytes::copy_from_slice(bytes));
    }

    let mut normalized_sections: Vec<String> = Vec::new();
    for rel in section_paths {
        let norm = normalize_rel_path(rel);
        if norm.is_empty() || is_recycle_bin(&norm) {
            continue;
        }
        let vpath_str = format!("{ROOT}/{norm}");
        let vpath = TypedPathBuf::from_unix(&vpath_str);
        add_ancestors(&vpath);
        sections.insert(vpath);
        vpath_to_orig.insert(vpath_str, rel.clone());
        normalized_sections.push(norm);
    }

    let mut result: Vec<OrderedSection> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    // Determine common notebook prefix (e.g. if the ZIP wraps everything in "My Notebook/").
    let root_prefix = root_toc
        .as_ref()
        .and_then(|(_, toc)| toc.parent())
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| ROOT.to_string());

    if let Some((_, toc_path)) = root_toc {
        let store = RecordingStore {
            tocs,
            sections,
            dirs,
            ordered: Mutex::new(Vec::new()),
        };
        let parser = Parser::new_with_fs(RecordingFs { store: &store });
        let _ = parser.parse_notebook(toc_path.to_path());

        if let Ok(ordered) = store.ordered.lock() {
            for vpath in ordered.iter() {
                if let Some(orig) = vpath_to_orig.get(vpath) {
                    if seen.insert(orig.clone()) {
                        result.push(OrderedSection {
                            path: orig.clone(),
                            groups: group_parts(vpath, &root_prefix),
                        });
                    }
                }
            }
        }
    }

    // Append any .one files not covered by TOC (e.g. ZIP without .onetoc2 or broken TOC).
    let mut remaining: Vec<(&String, String)> = section_paths
        .iter()
        .filter_map(|orig| {
            let norm = normalize_rel_path(orig);
            if norm.is_empty() || is_recycle_bin(&norm) || seen.contains(orig) {
                return None;
            }
            Some((orig, norm))
        })
        .collect();
    remaining.sort_by(|a, b| a.1.to_ascii_lowercase().cmp(&b.1.to_ascii_lowercase()));

    for (orig, norm) in remaining {
        let vpath = format!("{ROOT}/{norm}");
        result.push(OrderedSection {
            path: orig.clone(),
            groups: group_parts(&vpath, &root_prefix),
        });
    }

    result
}

fn is_recycle_bin(path: &str) -> bool {
    path.split('/')
        .any(|seg| seg.eq_ignore_ascii_case("OneNote_RecycleBin"))
}

/// The section groups of a section: its folders below the one with the topmost table of contents.
fn group_parts(vpath: &str, root_prefix: &str) -> Vec<String> {
    let stripped = vpath
        .strip_prefix(root_prefix)
        .map(|s| s.trim_start_matches('/'))
        .unwrap_or(vpath.trim_start_matches("root/"));
    let mut parts: Vec<String> = stripped.split('/').map(ToOwned::to_owned).collect();
    // Drop the section filename itself.
    parts.pop();
    parts
}
