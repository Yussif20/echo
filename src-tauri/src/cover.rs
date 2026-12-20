//! Cover art for the music view: the picture inside the file's tags, else an image
//! next to it (cover.jpg, folder.jpg, ...). Returned as a data: URL for the page.

use base64::Engine;
use lofty::file::TaggedFileExt;
use lofty::picture::PictureType;
use std::path::Path;

const FOLDER_NAMES: &[&str] = &["cover", "folder", "front", "album", "albumart"];
const MAX_BYTES: usize = 12 * 1024 * 1024;

fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}

fn sniff_mime(bytes: &[u8]) -> &'static str {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => "image/png",
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => "image/webp",
        [b'G', b'I', b'F', ..] => "image/gif",
        _ => "image/jpeg",
    }
}

fn from_tags(path: &Path) -> Option<(&'static str, Vec<u8>)> {
    let tagged = lofty::read_from_path(path).ok()?;
    let pics: Vec<_> = tagged.tags().iter().flat_map(|t| t.pictures().iter()).collect();
    let pic = pics
        .iter()
        .find(|p| p.pic_type() == PictureType::CoverFront)
        .or_else(|| pics.first())?;
    let data = pic.data();
    (data.len() <= MAX_BYTES).then(|| (sniff_mime(data), data.to_vec()))
}

fn from_folder(path: &Path) -> Option<(&'static str, Vec<u8>)> {
    let dir = path.parent()?;
    let entries: Vec<_> = std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).collect();
    for name in FOLDER_NAMES {
        for p in &entries {
            let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
            let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
            if stem == *name && matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp") {
                let bytes = std::fs::read(p).ok()?;
                if bytes.len() <= MAX_BYTES {
                    return Some((sniff_mime(&bytes), bytes));
                }
            }
        }
    }
    None
}

/// The cover's MIME type and bytes.
pub fn find_bytes(path: &str) -> Option<(&'static str, Vec<u8>)> {
    let p = Path::new(path);
    if !p.is_file() {
        return None;
    }
    from_tags(p).or_else(|| from_folder(p))
}

/// The cover as a data: URL, for the page.
pub fn find(path: &str) -> Option<String> {
    find_bytes(path).map(|(mime, bytes)| data_url(mime, &bytes))
}
