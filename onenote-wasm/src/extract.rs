//! Turns a parsed section into what the frontend needs: pages with ink, text, tables and images, and a
//! count of what was left out. It drops numbers that are not finite and cuts what is too much, so the
//! frontend does not check again.
//!
//! The `Serialize` types are the wire format. `frontend/src/features/onenote/model/parsedSection.ts`
//! describes the fields that the frontend uses. Change both together.

use std::io::Read;

use onenote_parser::contents::{
    Content, EmbeddedFile, EmbeddedObject, FileDataStatus, Image, Ink, InkStroke, List,
    Outline, OutlineElement, OutlineItem, RichText, Table,
};
use onenote_parser::page::{Page, PageContent};
use onenote_parser::property::common::ColorRef;
use onenote_parser::property::embedded_file::FileType;
use onenote_parser::section::Section;
use serde::Serialize;

/// Defensive caps against pathological or malicious `.one` files.
pub const MAX_PAGES_PER_SECTION: usize = 500;
pub const MAX_STROKES_PER_PAGE: usize = 25_000;
pub const MAX_POINTS_PER_PAGE: usize = 500_000;
pub const MAX_IMAGES_PER_SECTION: usize = 500;
pub const MAX_SINGLE_IMAGE_BYTES: usize = 20 * 1024 * 1024;
pub const MAX_TOTAL_IMAGE_BYTES: usize = 100 * 1024 * 1024;
pub const MAX_INK_DEPTH: usize = 32;
pub const MAX_OUTLINE_DEPTH: usize = 32;

#[derive(Debug, Default, Serialize)]
pub struct SkippedCounts {
    pub audio: usize,
    pub video: usize,
    pub attachments: usize,
    pub images: usize,
    pub other: usize,
}

#[derive(Debug, Serialize)]
pub struct ParsedSection {
    pub name: String,
    pub pages: Vec<ParsedPage>,
    pub warnings: Vec<String>,
    pub skipped_pages: usize,
}

#[derive(Debug, Serialize)]
pub struct ParsedPage {
    pub title: String,
    pub level: i32,
    pub strokes: Vec<ParsedStroke>,
    pub outlines: Vec<ParsedOutline>,
    pub images: Vec<ParsedImage>,
    pub skipped: SkippedCounts,
    pub truncated_strokes: bool,
}

#[derive(Debug, Serialize)]
pub struct ParsedStroke {
    /// Flat `[x0, y0, p0, x1, y1, p1, ...]` in HIMETRIC ink units; `p` is in `0..=1` or `-1.0` if absent.
    pub points: Vec<f32>,
    pub has_pressure: bool,
    pub ignore_pressure: bool,
    pub width: f32,
    pub height: f32,
    /// Raw Win32 COLORREF (`0x00BBGGRR`).
    pub color: Option<u32>,
    pub transparency: Option<u8>,
    pub pen_tip: Option<u8>,
    pub raster_operation: Option<u8>,
    /// Accumulated container offset in half-inches (`* 48.0` CSS px at 96 DPI).
    pub offset_x: f32,
    pub offset_y: f32,
    pub scaling_x: Option<f32>,
    pub scaling_y: Option<f32>,
    pub embedded: bool,
}

#[derive(Debug, Serialize)]
pub struct ParsedImage {
    pub image_index: usize,
    pub extension: String,
    pub offset_x: f32,
    pub offset_y: f32,
    /// Dimensions in half-inches, when recorded by OneNote.
    pub width: Option<f32>,
    pub height: Option<f32>,
    pub is_background: bool,
    pub alt_text: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ParsedOutline {
    pub offset_x: f32,
    pub offset_y: f32,
    pub max_width: Option<f32>,
    pub blocks: Vec<OutlineBlock>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum OutlineBlock {
    Paragraph {
        indent: u8,
        list_marker: Option<String>,
        runs: Vec<TextRun>,
        heading_level: Option<u8>,
        font_size_pt: Option<f32>,
    },
    Table {
        rows: Vec<Vec<String>>,
        col_widths: Vec<f32>,
    },
    Image {
        image: ParsedImage,
    },
    Ink {
        strokes: Vec<ParsedStroke>,
    },
}

#[derive(Debug, Serialize)]
pub struct TextRun {
    pub text: String,
    #[serde(skip_serializing_if = "is_false")]
    pub bold: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub italic: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub strikethrough: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub math: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<[u8; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font_size_pt: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
}

fn is_false(v: &bool) -> bool {
    !*v
}

/// The files of the images in a section. Pages refer to them by their index.
struct ImageCollector {
    blobs: Vec<Vec<u8>>,
    total_bytes: usize,
}

impl ImageCollector {
    fn new() -> Self {
        Self {
            blobs: Vec::new(),
            total_bytes: 0,
        }
    }

    /// Prefers the original file. If browsers cannot show it, OneNote may have a second version for the
    /// web. `None` if there is no usable file or too much of them.
    fn push_from_image(&mut self, img: &Image, offset_x: f32, offset_y: f32) -> Option<ParsedImage> {
        if self.blobs.len() >= MAX_IMAGES_PER_SECTION {
            return None;
        }

        let primary_ext = normalize_image_ext(img.extension());
        let primary_usable = primary_ext.is_some() && img.data_status() == FileDataStatus::Available;

        let (bytes, ext) = if primary_usable {
            let ext = primary_ext?;
            let reader = img.read()?;
            let bytes = read_bounded(reader, MAX_SINGLE_IMAGE_BYTES)?;
            (bytes, ext)
        } else if let Some(web) = img.web_picture() {
            if web.data_status() != FileDataStatus::Available {
                return None;
            }
            let ext = normalize_image_ext(web.extension()).or_else(|| sniff_image_ext_from_reader(web.read()))?;
            let bytes = read_bounded(web.read(), MAX_SINGLE_IMAGE_BYTES)?;
            (bytes, ext)
        } else if img.data_status() == FileDataStatus::Available {
            let reader = img.read()?;
            let bytes = read_bounded(reader, MAX_SINGLE_IMAGE_BYTES)?;
            let ext = sniff_image_ext(&bytes)?;
            (bytes, ext)
        } else {
            return None;
        };

        if bytes.is_empty() {
            return None;
        }
        let ext = sniff_image_ext(&bytes).unwrap_or(ext);
        if self.total_bytes.saturating_add(bytes.len()) > MAX_TOTAL_IMAGE_BYTES {
            return None;
        }

        self.total_bytes += bytes.len();
        let image_index = self.blobs.len();
        self.blobs.push(bytes);

        let width = img.picture_width().or_else(|| img.layout_max_width());
        let height = img.picture_height().or_else(|| img.layout_max_height());

        Some(ParsedImage {
            image_index,
            extension: ext,
            offset_x,
            offset_y,
            width: width.filter(|v| v.is_finite() && *v > 0.0),
            height: height.filter(|v| v.is_finite() && *v > 0.0),
            is_background: img.is_background(),
            alt_text: img
                .alt_text()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned),
        })
    }
}

fn read_bounded(reader: Box<dyn Read>, max_bytes: usize) -> Option<Vec<u8>> {
    let mut buf = Vec::new();
    let mut limited = reader.take((max_bytes as u64).saturating_add(1));
    if limited.read_to_end(&mut buf).is_err() {
        return None;
    }
    if buf.len() > max_bytes {
        return None;
    }
    Some(buf)
}

/// Only formats that browsers show.
fn normalize_image_ext(ext: Option<&str>) -> Option<String> {
    let clean = ext?.trim().trim_start_matches('.').to_ascii_lowercase();
    match clean.as_str() {
        "png" => Some("png".to_string()),
        "jpg" | "jpeg" => Some("jpg".to_string()),
        "gif" => Some("gif".to_string()),
        "webp" => Some("webp".to_string()),
        "avif" => Some("avif".to_string()),
        _ => None,
    }
}

fn sniff_image_ext_from_reader(mut reader: Box<dyn Read>) -> Option<String> {
    let mut head = [0u8; 16];
    let n = reader.read(&mut head).ok()?;
    sniff_image_ext(&head[..n])
}

/// Does not know AVIF, for which the recorded extension counts.
fn sniff_image_ext(bytes: &[u8]) -> Option<String> {
    if bytes.len() >= 8 && bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some("png".to_string());
    }
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some("jpg".to_string());
    }
    if bytes.len() >= 6 && (bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")) {
        return Some("gif".to_string());
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("webp".to_string());
    }
    None
}

/// Extract a `Section` into a serializable `ParsedSection` plus raw image byte buffers.
pub fn extract_section(section: &Section) -> (ParsedSection, Vec<Vec<u8>>) {
    let mut images = ImageCollector::new();
    let mut pages = Vec::new();
    let mut skipped_pages = 0usize;

    let warnings: Vec<String> = section
        .report()
        .warnings()
        .iter()
        .map(|w| w.message().to_string())
        .collect();

    // Count pages skipped by onenote_parser itself (from page-series warning messages).
    for w in &warnings {
        if w.contains("skipping page") || w.contains("failed to parse page") {
            skipped_pages += 1;
        }
    }

    for series in section.page_series() {
        for page in series.pages() {
            if pages.len() >= MAX_PAGES_PER_SECTION {
                skipped_pages += 1;
                continue;
            }
            pages.push(extract_page(page, &mut images));
        }
    }

    let parsed = ParsedSection {
        name: section.display_name().trim().to_string(),
        pages,
        warnings,
        skipped_pages,
    };
    (parsed, images.blobs)
}

/// What counts for a whole page, however deep its content is nested.
struct PageBuildState {
    stroke_count: usize,
    point_count: usize,
    truncated_strokes: bool,
    skipped: SkippedCounts,
}

fn extract_page(page: &Page, images: &mut ImageCollector) -> ParsedPage {
    let title = page
        .title_text()
        .map(clean_title)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Untitled page".to_string());

    let mut state = PageBuildState {
        stroke_count: 0,
        point_count: 0,
        truncated_strokes: false,
        skipped: SkippedCounts::default(),
    };
    let mut strokes = Vec::new();
    let mut outlines = Vec::new();
    let mut page_images = Vec::new();

    for content in page.contents() {
        match content {
            PageContent::Ink(ink) => {
                collect_ink(ink, 0.0, 0.0, false, 0, &mut strokes, &mut state);
            }
            PageContent::Image(img) => {
                let ox = finite_or_zero(img.offset_horizontal());
                let oy = finite_or_zero(img.offset_vertical());
                if let Some(parsed) = images.push_from_image(img, ox, oy) {
                    page_images.push(parsed);
                } else {
                    state.skipped.images += 1;
                }
            }
            PageContent::Outline(outline) => {
                if let Some(parsed) = extract_outline(outline, images, &mut state) {
                    outlines.push(parsed);
                }
            }
            PageContent::EmbeddedFile(ef) => record_embedded_file(ef, &mut state.skipped),
            PageContent::Unknown => state.skipped.other += 1,
        }
    }

    ParsedPage {
        title,
        level: page.level(),
        strokes,
        outlines,
        images: page_images,
        skipped: state.skipped,
        truncated_strokes: state.truncated_strokes,
    }
}

fn clean_title(raw: &str) -> String {
    raw.replace(['\r', '\n', '\u{000B}', '\u{FFFC}'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn finite_or_zero(v: Option<f32>) -> f32 {
    match v {
        Some(n) if n.is_finite() => n,
        _ => 0.0,
    }
}

/// Adds the strokes of an ink container and those inside of it. The offsets of containers add up.
/// `embedded` ink is part of a line of text, whose place is not known here, so it has none.
fn collect_ink(
    ink: &Ink,
    parent_x: f32,
    parent_y: f32,
    embedded: bool,
    depth: usize,
    out: &mut Vec<ParsedStroke>,
    state: &mut PageBuildState,
) {
    if depth >= MAX_INK_DEPTH {
        return;
    }

    let (ox, oy) = if embedded {
        (0.0, 0.0)
    } else {
        (
            parent_x + finite_or_zero(ink.offset_horizontal()),
            parent_y + finite_or_zero(ink.offset_vertical()),
        )
    };

    for child in ink.child_groups() {
        collect_ink(child, ox, oy, embedded, depth + 1, out, state);
    }

    for stroke in ink.ink_strokes() {
        if state.stroke_count >= MAX_STROKES_PER_PAGE || state.point_count >= MAX_POINTS_PER_PAGE {
            state.truncated_strokes = true;
            return;
        }
        if let Some(parsed) = extract_stroke(stroke, ox, oy, ink.scaling_x(), ink.scaling_y(), embedded, state) {
            out.push(parsed);
        }
    }
}

fn extract_stroke(
    stroke: &InkStroke,
    offset_x: f32,
    offset_y: f32,
    scaling_x: Option<f32>,
    scaling_y: Option<f32>,
    embedded: bool,
    state: &mut PageBuildState,
) -> Option<ParsedStroke> {
    let abs = stroke.absolute_path();
    if abs.is_empty() {
        return None;
    }
    let remaining_points = MAX_POINTS_PER_PAGE.saturating_sub(state.point_count);
    if remaining_points == 0 {
        state.truncated_strokes = true;
        return None;
    }

    let take_len = abs.len().min(remaining_points);
    if take_len < abs.len() {
        state.truncated_strokes = true;
    }

    let mut points = Vec::with_capacity(take_len * 3);
    let mut has_pressure = false;
    for pt in &abs[..take_len] {
        let x = pt.x();
        let y = pt.y();
        if !x.is_finite() || !y.is_finite() {
            continue;
        }
        let p = match pt.pressure() {
            Some(v) if v.is_finite() => {
                has_pressure = true;
                v.clamp(0.0, 1.0)
            }
            _ => -1.0,
        };
        points.push(x);
        points.push(y);
        points.push(p);
    }

    if points.is_empty() {
        return None;
    }

    state.stroke_count += 1;
    state.point_count += points.len() / 3;

    Some(ParsedStroke {
        points,
        has_pressure,
        ignore_pressure: stroke.ignore_pressure(),
        width: if stroke.width().is_finite() { stroke.width() } else { 0.0 },
        height: if stroke.height().is_finite() { stroke.height() } else { 0.0 },
        color: stroke.color(),
        transparency: stroke.transparency(),
        pen_tip: stroke.pen_tip(),
        raster_operation: stroke.raster_operation(),
        offset_x,
        offset_y,
        scaling_x: scaling_x.filter(|v| v.is_finite() && *v > 0.0),
        scaling_y: scaling_y.filter(|v| v.is_finite() && *v > 0.0),
        embedded,
    })
}

fn extract_outline(
    outline: &Outline,
    images: &mut ImageCollector,
    state: &mut PageBuildState,
) -> Option<ParsedOutline> {
    let ox = finite_or_zero(outline.offset_horizontal());
    let oy = finite_or_zero(outline.offset_vertical());
    let max_width = outline
        .layout_max_width()
        .or_else(|| outline.layout_reserved_width())
        .filter(|v| v.is_finite() && *v > 0.0);

    let mut blocks = Vec::new();
    walk_outline_items(outline.items(), 0, ox, oy, images, &mut blocks, state);

    if blocks.is_empty() {
        return None;
    }

    Some(ParsedOutline {
        offset_x: ox,
        offset_y: oy,
        max_width,
        blocks,
    })
}

/// `indent` is how far OneNote indents the items. Groups do not count.
fn walk_outline_items(
    items: &[OutlineItem],
    indent: u8,
    ox: f32,
    oy: f32,
    images: &mut ImageCollector,
    blocks: &mut Vec<OutlineBlock>,
    state: &mut PageBuildState,
) {
    if (indent as usize) >= MAX_OUTLINE_DEPTH {
        return;
    }
    for item in items {
        match item {
            OutlineItem::Group(group) => {
                walk_outline_items(group.outlines(), indent, ox, oy, images, blocks, state);
            }
            OutlineItem::Element(el) => {
                walk_outline_element(el, indent, ox, oy, images, blocks, state);
            }
        }
    }
}

fn walk_outline_element(
    el: &OutlineElement,
    indent: u8,
    ox: f32,
    oy: f32,
    images: &mut ImageCollector,
    blocks: &mut Vec<OutlineBlock>,
    state: &mut PageBuildState,
) {
    let list_marker = list_marker_of(el.list_contents());

    for (idx, content) in el.contents().iter().enumerate() {
        let marker = if idx == 0 { list_marker.clone() } else { None };
        match content {
            Content::RichText(rt) => {
                let (runs, heading_level, font_size_pt) = extract_rich_text(rt);
                if !runs.is_empty() {
                    blocks.push(OutlineBlock::Paragraph {
                        indent,
                        list_marker: marker,
                        runs,
                        heading_level,
                        font_size_pt,
                    });
                }
                // Also extract inline handwritten ink embedded in rich text paragraphs.
                let mut inline_strokes = Vec::new();
                for emb in rt.embedded_objects() {
                    if let EmbeddedObject::Ink(container) = emb {
                        collect_ink(container.ink(), ox, oy, true, 0, &mut inline_strokes, state);
                    }
                }
                if !inline_strokes.is_empty() {
                    blocks.push(OutlineBlock::Ink {
                        strokes: inline_strokes,
                    });
                }
            }
            Content::Table(table) => {
                let parsed = extract_table(table, ox, oy, images, blocks, state);
                if !parsed.rows.is_empty() {
                    blocks.push(OutlineBlock::Table {
                        rows: parsed.rows,
                        col_widths: parsed.col_widths,
                    });
                }
            }
            Content::Image(img) => {
                let ix = ox + finite_or_zero(img.offset_horizontal());
                let iy = oy + finite_or_zero(img.offset_vertical());
                if let Some(parsed) = images.push_from_image(img, ix, iy) {
                    blocks.push(OutlineBlock::Image { image: parsed });
                } else {
                    state.skipped.images += 1;
                }
            }
            Content::Ink(ink) => {
                let mut ink_strokes = Vec::new();
                collect_ink(ink, ox, oy, false, 0, &mut ink_strokes, state);
                if !ink_strokes.is_empty() {
                    blocks.push(OutlineBlock::Ink {
                        strokes: ink_strokes,
                    });
                }
            }
            Content::EmbeddedFile(ef) => record_embedded_file(ef, &mut state.skipped),
            Content::Unknown => state.skipped.other += 1,
        }
    }

    if !el.children().is_empty() {
        walk_outline_items(
            el.children(),
            indent.saturating_add(1),
            ox,
            oy,
            images,
            blocks,
            state,
        );
    }
}

struct ExtractedTable {
    rows: Vec<Vec<String>>,
    col_widths: Vec<f32>,
}

fn extract_table(
    table: &Table,
    ox: f32,
    oy: f32,
    images: &mut ImageCollector,
    extra_blocks: &mut Vec<OutlineBlock>,
    state: &mut PageBuildState,
) -> ExtractedTable {
    let mut rows = Vec::new();
    for row in table.contents() {
        let mut cells = Vec::new();
        for cell in row.contents() {
            let mut cell_parts = Vec::new();
            collect_cell_text(cell.contents(), ox, oy, images, extra_blocks, &mut cell_parts, state);
            cells.push(cell_parts.join(" "));
        }
        rows.push(cells);
    }

    let col_widths = table
        .col_widths()
        .iter()
        .copied()
        .filter(|w| w.is_finite() && *w > 0.0)
        .collect();

    ExtractedTable { rows, col_widths }
}

/// A cell can only have text. Images and ink in it go to `extra_blocks`, before the table.
fn collect_cell_text(
    elements: &[OutlineElement],
    ox: f32,
    oy: f32,
    images: &mut ImageCollector,
    extra_blocks: &mut Vec<OutlineBlock>,
    out: &mut Vec<String>,
    state: &mut PageBuildState,
) {
    for el in elements {
        for content in el.contents() {
            match content {
                Content::RichText(rt) => {
                    let (runs, _, _) = extract_rich_text(rt);
                    let text: String = runs.into_iter().map(|r| r.text).collect();
                    let trimmed = text.trim();
                    if !trimmed.is_empty() {
                        out.push(trimmed.to_string());
                    }
                }
                Content::Image(img) => {
                    let ix = ox + finite_or_zero(img.offset_horizontal());
                    let iy = oy + finite_or_zero(img.offset_vertical());
                    if let Some(parsed) = images.push_from_image(img, ix, iy) {
                        extra_blocks.push(OutlineBlock::Image { image: parsed });
                    } else {
                        state.skipped.images += 1;
                    }
                }
                Content::Ink(ink) => {
                    let mut strokes = Vec::new();
                    collect_ink(ink, ox, oy, false, 0, &mut strokes, state);
                    if !strokes.is_empty() {
                        extra_blocks.push(OutlineBlock::Ink { strokes });
                    }
                }
                Content::EmbeddedFile(ef) => record_embedded_file(ef, &mut state.skipped),
                Content::Table(_) | Content::Unknown => {}
            }
        }
        for child in el.children() {
            if let OutlineItem::Element(child_el) = child {
                collect_cell_text(
                    std::slice::from_ref(child_el),
                    ox,
                    oy,
                    images,
                    extra_blocks,
                    out,
                    state,
                );
            }
        }
    }
}

fn list_marker_of(lists: &[List]) -> Option<String> {
    let list = lists.first()?;
    // Per [MS-ONE] 2.3.20, numbered lists encode a numbering format code (0..=5) in list_format.
    let fmt = list.list_format();
    let is_numbered = fmt.len() >= 2 && matches!(fmt.get(1), Some('\u{0000}'..='\u{0005}'));
    Some(if is_numbered { "1." } else { "-" }.to_string())
}

/// The runs of a paragraph, its heading level, and its font size in points. OneNote counts text in UTF-16
/// units and font sizes in half points.
fn extract_rich_text(rt: &RichText) -> (Vec<TextRun>, Option<u8>, Option<f32>) {
    let base_style = rt.paragraph_style();
    let heading_level = heading_level_of(base_style.style_id());
    let para_font_pt = base_style.font_size().map(|half_pt| f32::from(half_pt) / 2.0);

    let formatting = rt.text_run_formatting();
    let hyperlinks = rt.hyperlinks();

    if formatting.is_empty() {
        let cleaned = strip_control_chars(rt.text());
        if cleaned.is_empty() {
            return (Vec::new(), heading_level, para_font_pt);
        }
        let run = TextRun {
            text: cleaned,
            bold: base_style.bold(),
            italic: base_style.italic(),
            strikethrough: base_style.strikethrough(),
            math: base_style.math_formatting(),
            color: manual_color(base_style.font_color()),
            font_size_pt: para_font_pt,
            link: None,
        };
        return (vec![run], heading_level, para_font_pt);
    }

    let utf16: Vec<u16> = rt.text().encode_utf16().collect();
    let indices = rt.text_run_indices();

    let mut bounds: Vec<usize> = std::iter::once(0)
        .chain(indices.iter().map(|&i| i as usize))
        .collect();
    if bounds.len() == formatting.len() {
        bounds.push(utf16.len());
    }

    let mut runs = Vec::new();
    for (i, style) in formatting.iter().enumerate() {
        if style.hidden() {
            continue;
        }
        let Some(&raw_start) = bounds.get(i) else {
            break;
        };
        let start = raw_start.min(utf16.len());
        let end = bounds.get(i + 1).copied().unwrap_or(utf16.len()).min(utf16.len());
        if start >= end {
            continue;
        }
        let Some(slice) = utf16.get(start..end) else {
            continue;
        };
        let decoded = strip_control_chars(&String::from_utf16_lossy(slice));
        if decoded.is_empty() {
            continue;
        }

        let link = hyperlinks
            .iter()
            .find(|h| (h.start() as usize) <= start && end <= (h.end() as usize))
            .map(|h| h.target().to_string());

        let font_size_pt = style
            .font_size()
            .map(|half_pt| f32::from(half_pt) / 2.0)
            .or(para_font_pt);

        runs.push(TextRun {
            text: decoded,
            bold: style.bold() || base_style.bold(),
            italic: style.italic() || base_style.italic(),
            strikethrough: style.strikethrough() || base_style.strikethrough(),
            math: style.math_formatting() || base_style.math_formatting(),
            color: manual_color(style.font_color()).or_else(|| manual_color(base_style.font_color())),
            font_size_pt,
            link,
        });
    }

    (runs, heading_level, para_font_pt)
}

fn strip_control_chars(raw: &str) -> String {
    // Strip OneNote hyperlink markers if any slipped through, object replacement chars, and vertical tabs.
    let mut s = raw.replace('\u{000B}', "\n");
    const HYPERLINK_MARKER: &str = "\u{fddf}HYPERLINK \"";
    while let Some((before, after)) = s.split_once(HYPERLINK_MARKER) {
        s = match after.split_once('"') {
            Some((_, rest)) => format!("{before}{rest}"),
            None => before.to_string(),
        };
    }
    s.chars()
        .filter(|&c| c != '\u{FFFC}' && c != '\u{FDDF}' && c != '\r' && (!c.is_control() || c == '\n' || c == '\t'))
        .collect()
}

fn manual_color(c: Option<ColorRef>) -> Option<[u8; 3]> {
    match c {
        Some(ColorRef::Manual { r, g, b }) => Some([r, g, b]),
        _ => None,
    }
}

fn heading_level_of(style_id: Option<&str>) -> Option<u8> {
    let id = style_id?.trim().to_ascii_lowercase();
    match id.as_str() {
        "h1" => Some(1),
        "h2" => Some(2),
        "h3" => Some(3),
        "h4" => Some(4),
        "h5" => Some(5),
        "h6" => Some(6),
        "page-title" => Some(1),
        _ => None,
    }
}

fn record_embedded_file(ef: &EmbeddedFile, skipped: &mut SkippedCounts) {
    match ef.file_type() {
        FileType::Audio => skipped.audio += 1,
        FileType::Video => skipped.video += 1,
        FileType::Unknown => skipped.attachments += 1,
    }
}
