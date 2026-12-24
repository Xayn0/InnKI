//! Thin WebAssembly binding over `onenote_parser` for client-side OneNote import in InnKI.
//!
//! Exports three entry points for the Web Worker of the frontend, which describes them in
//! `frontend/src/features/onenote/worker/parser.ts`:
//! - `parse_section`: a `.one` section as JSON, and the files of its images one by one.
//! - `unpack_onepkg`: the `.one` and `.onetoc2` files of a `.onepkg` CAB archive, within size limits.
//! - `TocResolver`: the order of the sections, which is in the `.onetoc2` files (tables of contents).

pub mod extract;
pub mod package;

use onenote_parser::{FileSystem, Parser};
use serde::Deserialize;
use std::io::{Error as IoError, ErrorKind as IoErrorKind, Read};
use typed_path::{TypedPath, TypedPathBuf};
use wasm_bindgen::prelude::*;

use crate::extract::{ParsedSection, extract_section};
use crate::package::{PackageEntry, PackageEntryMeta, PackageManifest, resolve_section_order, unpack_cab};

/// The parser needs a `FileSystem`, although `parse_section_buffer` never uses it.
#[derive(Clone, Copy)]
struct NoopFs;

impl FileSystem for NoopFs {
    fn is_directory(&self, _path: TypedPath) -> std::io::Result<bool> {
        Ok(false)
    }
    fn read_dir(&self, _path: TypedPath) -> std::io::Result<Vec<TypedPathBuf>> {
        Err(IoError::new(IoErrorKind::Unsupported, "no filesystem"))
    }
    fn read_file(&self, _path: TypedPath) -> std::io::Result<Vec<u8>> {
        Err(IoError::new(IoErrorKind::Unsupported, "no filesystem"))
    }
    fn write_file(&self, _path: TypedPath, _data: &[u8]) -> std::io::Result<()> {
        Err(IoError::new(IoErrorKind::Unsupported, "no filesystem"))
    }
    fn stream_to_file(&self, _path: TypedPath, _reader: &mut dyn Read) -> std::io::Result<()> {
        Err(IoError::new(IoErrorKind::Unsupported, "no filesystem"))
    }
    fn make_dir(&self, _path: TypedPath) -> std::io::Result<()> {
        Err(IoError::new(IoErrorKind::Unsupported, "no filesystem"))
    }
    fn canonicalize(&self, path: TypedPath) -> std::io::Result<TypedPathBuf> {
        Ok(path.to_path_buf())
    }
    fn exists(&self, _path: TypedPath) -> std::io::Result<bool> {
        Ok(false)
    }
}

/// Why a section cannot be read. JavaScript gets it as a text that begins with the kind, because the
/// app tells people about encrypted sections.
#[derive(Debug, PartialEq, Eq)]
pub enum ParseSectionError {
    Encrypted(String),
    NotASection(String),
    Corrupt(String),
}

impl ParseSectionError {
    pub fn to_wire_string(&self) -> String {
        match self {
            ParseSectionError::Encrypted(msg) => format!("ENCRYPTED:{msg}"),
            ParseSectionError::NotASection(msg) => format!("NOT_A_SECTION:{msg}"),
            ParseSectionError::Corrupt(msg) => format!("CORRUPT:{msg}"),
        }
    }
}

/// `parse_section` without the types of JavaScript, for the tests.
pub fn parse_section_core(
    file_name: &str,
    data: &[u8],
) -> Result<(ParsedSection, Vec<Vec<u8>>), ParseSectionError> {
    let parser = Parser::new_with_fs(NoopFs);
    let path = TypedPathBuf::from_unix(file_name);
    let section = parser
        .parse_section_buffer(data, path.to_path())
        .map_err(|err| classify_error(&err.to_string()))?;
    Ok(extract_section(&section))
}

/// `onenote_parser` has no public error kinds, so this goes by the text of its messages. Check it when
/// the version of the parser changes.
fn classify_error(msg: &str) -> ParseSectionError {
    let lower = msg.to_ascii_lowercase();
    if msg.contains("ObjectDataEncryptionKey") || lower.contains("encrypt") {
        return ParseSectionError::Encrypted(msg.to_string());
    }
    if lower.contains("not a section file")
        || lower.contains("not fsshttpb data")
        || lower.contains("not local onestore")
        || lower.contains("invalid guid on onestorefile")
    {
        return ParseSectionError::NotASection(msg.to_string());
    }
    ParseSectionError::Corrupt(msg.to_string())
}

/// Handle returned to JavaScript after parsing a single `.one` section.
/// Call `metadata_json()` and `take_image(i)` then `free()`.
#[wasm_bindgen]
pub struct ParsedSectionHandle {
    metadata_json: String,
    images: Vec<Vec<u8>>,
}

#[wasm_bindgen]
impl ParsedSectionHandle {
    pub fn metadata_json(&self) -> String {
        self.metadata_json.clone()
    }

    pub fn image_count(&self) -> usize {
        self.images.len()
    }

    /// Moves the raw bytes of image `index` out of WASM memory (returns empty if out of bounds).
    pub fn take_image(&mut self, index: usize) -> Vec<u8> {
        self.images
            .get_mut(index)
            .map(std::mem::take)
            .unwrap_or_default()
    }
}

/// Parse a single `.one` section from raw bytes.
#[wasm_bindgen]
pub fn parse_section(file_name: &str, data: &[u8]) -> Result<ParsedSectionHandle, JsValue> {
    let (parsed, images) = parse_section_core(file_name, data)
        .map_err(|err| JsValue::from_str(&err.to_wire_string()))?;
    let metadata_json = serde_json::to_string(&parsed)
        .map_err(|err| JsValue::from_str(&format!("CORRUPT:failed to serialize section: {err}")))?;
    Ok(ParsedSectionHandle {
        metadata_json,
        images,
    })
}

/// Handle returned to JavaScript after safely unpacking a `.onepkg` CAB archive.
#[wasm_bindgen]
pub struct OnepkgHandle {
    manifest_json: String,
    entries: Vec<PackageEntry>,
}

#[wasm_bindgen]
impl OnepkgHandle {
    pub fn manifest_json(&self) -> String {
        self.manifest_json.clone()
    }

    pub fn entry_count(&self) -> usize {
        self.entries.len()
    }

    /// Moves entry `index`'s raw bytes out of WASM memory.
    pub fn take_entry(&mut self, index: usize) -> Vec<u8> {
        self.entries
            .get_mut(index)
            .map(|e| std::mem::take(&mut e.data))
            .unwrap_or_default()
    }
}

/// Unpack `.one` and `.onetoc2` entries from a `.onepkg` CAB archive under strict size limits.
#[wasm_bindgen]
pub fn unpack_onepkg(data: &[u8]) -> Result<OnepkgHandle, JsValue> {
    let (entries, skipped_entries) =
        unpack_cab(data).map_err(|err| JsValue::from_str(&format!("CORRUPT:{err}")))?;
    let manifest = PackageManifest {
        entries: entries
            .iter()
            .map(|e| PackageEntryMeta {
                path: e.path.clone(),
                size: e.data.len(),
            })
            .collect(),
        skipped_entries,
    };
    let manifest_json = serde_json::to_string(&manifest)
        .map_err(|err| JsValue::from_str(&format!("CORRUPT:failed to serialize manifest: {err}")))?;
    Ok(OnepkgHandle {
        manifest_json,
        entries,
    })
}

/// Collects what `resolve_section_order` needs, because JavaScript can only pass one file at a time.
#[wasm_bindgen]
pub struct TocResolver {
    tocs: Vec<(String, Vec<u8>)>,
    section_paths: Vec<String>,
}

#[derive(Deserialize)]
struct PathsInput {
    paths: Vec<String>,
}

#[wasm_bindgen]
impl TocResolver {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            tocs: Vec::new(),
            section_paths: Vec::new(),
        }
    }

    pub fn add_toc(&mut self, path: &str, data: &[u8]) {
        self.tocs.push((path.to_string(), data.to_vec()));
    }

    pub fn set_sections_json(&mut self, paths_json: &str) -> Result<(), JsValue> {
        let parsed: PathsInput = serde_json::from_str(paths_json)
            .map_err(|err| JsValue::from_str(&format!("CORRUPT:invalid section list: {err}")))?;
        self.section_paths = parsed.paths;
        Ok(())
    }

    pub fn resolve_json(&self) -> Result<String, JsValue> {
        let ordered = resolve_section_order(&self.tocs, &self.section_paths);
        serde_json::to_string(&ordered)
            .map_err(|err| JsValue::from_str(&format!("CORRUPT:failed to serialize order: {err}")))
    }
}

impl Default for TocResolver {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_random_bytes_cleanly() {
        let err = parse_section_core("junk.one", b"not a onenote file at all").unwrap_err();
        assert!(matches!(err, ParseSectionError::NotASection(_) | ParseSectionError::Corrupt(_)));
    }

    #[test]
    fn classifies_encryption_error() {
        let err = classify_error(
            "Malformed OneStore data: Unexpected node (parsing Revision): ObjectDataEncryptionKeyV2FNDX(...)",
        );
        assert!(matches!(err, ParseSectionError::Encrypted(_)));
    }

    #[test]
    fn normalizes_traversal_paths() {
        assert_eq!(package::normalize_rel_path("..\\a/./b/../c.one"), "a/c.one");
        assert_eq!(package::normalize_rel_path("/root\\sub\\file.one"), "root/sub/file.one");
    }
}
