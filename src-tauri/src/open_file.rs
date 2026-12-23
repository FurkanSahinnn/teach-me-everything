// "Open with TME" for Markdown files. Paths only ever come from the operating
// system (launch arguments, a second instance, macOS `Opened`); they queue here
// until the webview asks for them, which also covers a cold start where the
// event fires before anyone listens. The webview never passes a path in, so
// this cannot be turned into an arbitrary file read.

use std::{
  ffi::OsString,
  io::Read,
  path::{Path, PathBuf},
  sync::Mutex,
};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

const MAX_BYTES: u64 = 5 * 1024 * 1024;

#[derive(Default)]
pub struct PendingOpenFiles(Mutex<Vec<PathBuf>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedFile {
  name: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  content: Option<String>,
  /// `not_markdown`, `too_large`, `not_utf8` or `unreadable`.
  #[serde(skip_serializing_if = "Option::is_none")]
  error: Option<&'static str>,
}

fn is_markdown(path: &Path) -> bool {
  path
    .extension()
    .and_then(|e| e.to_str())
    .is_some_and(|e| e.eq_ignore_ascii_case("md") || e.eq_ignore_ascii_case("markdown"))
}

/// Picks the Markdown files out of launch arguments (without the program name),
/// dropping flags, and resolves them against the launching process's folder.
pub fn markdown_args(args: impl IntoIterator<Item = impl Into<OsString>>, cwd: &Path) -> Vec<PathBuf> {
  args
    .into_iter()
    .map(Into::into)
    .filter(|arg| !arg.as_encoded_bytes().starts_with(b"-") && is_markdown(Path::new(arg)))
    .map(|arg| cwd.join(arg))
    .collect()
}

fn read_markdown(path: &Path) -> Result<String, &'static str> {
  // Canonicalize first so `notes.md` cannot be a link to some other file type.
  let real = path.canonicalize().map_err(|_| "unreadable")?;
  if !is_markdown(&real) {
    return Err("not_markdown");
  }
  if !real.metadata().map_err(|_| "unreadable")?.is_file() {
    return Err("unreadable");
  }
  let mut bytes = Vec::new();
  std::fs::File::open(&real)
    .and_then(|file| file.take(MAX_BYTES + 1).read_to_end(&mut bytes))
    .map_err(|_| "unreadable")?;
  if bytes.len() as u64 > MAX_BYTES {
    return Err("too_large");
  }
  let text = String::from_utf8(bytes).map_err(|_| "not_utf8")?;
  Ok(text.strip_prefix('\u{feff}').map(str::to_string).unwrap_or(text))
}

fn load(path: &Path) -> OpenedFile {
  let name = path
    .file_name()
    .map(|n| n.to_string_lossy().into_owned())
    .unwrap_or_default();
  match read_markdown(path) {
    Ok(content) => OpenedFile { name, content: Some(content), error: None },
    Err(error) => OpenedFile { name, content: None, error: Some(error) },
  }
}

/// Queues files and pings the webview; the payload is intentionally empty.
pub fn queue<R: tauri::Runtime>(app: &AppHandle<R>, paths: Vec<PathBuf>) {
  if paths.is_empty() {
    return;
  }
  if let Ok(mut pending) = app.state::<PendingOpenFiles>().0.lock() {
    pending.extend(paths);
  }
  let _ = app.emit("tme://open-file", ());
}

#[tauri::command]
pub async fn open_files_take(state: State<'_, PendingOpenFiles>) -> Result<Vec<OpenedFile>, String> {
  let paths = std::mem::take(&mut *state.0.lock().map_err(|_| "open-file queue poisoned")?);
  // Reads can wait on a slow or unreachable drive.
  tauri::async_runtime::spawn_blocking(move || paths.iter().map(|p| load(p)).collect())
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn picks_markdown_arguments_and_resolves_them_against_the_cwd() {
    let cwd = Path::new("/home/me");
    let args = ["--flag.md", "notes/a.MD", "b.markdown", "c.txt", "md"].map(String::from);
    assert_eq!(
      markdown_args(args, cwd),
      vec![cwd.join("notes/a.MD"), cwd.join("b.markdown")]
    );
  }

  #[test]
  fn accepts_a_file_name_that_is_not_valid_unicode() {
    #[cfg(windows)]
    let name: OsString = std::os::windows::ffi::OsStringExt::from_wide(&[0xd800, 0x2e, 0x6d, 0x64]);
    #[cfg(unix)]
    let name: OsString = std::os::unix::ffi::OsStringExt::from_vec(b"caf\xe9.md".to_vec());
    let cwd = Path::new("/home/me");
    assert_eq!(markdown_args([name.clone()], cwd), vec![cwd.join(name)]);
  }

  #[test]
  fn reads_markdown_and_strips_the_bom() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("a.md");
    std::fs::write(&path, "\u{feff}# Başlık").unwrap();
    assert_eq!(read_markdown(&path), Ok("# Başlık".to_string()));
  }

  #[test]
  fn refuses_other_types_oversized_binary_and_missing_files() {
    let dir = tempfile::tempdir().unwrap();
    let file = |name: &str, bytes: &[u8]| {
      let path = dir.path().join(name);
      std::fs::write(&path, bytes).unwrap();
      path
    };
    assert_eq!(read_markdown(&file("secret.txt", b"x")), Err("not_markdown"));
    assert_eq!(read_markdown(&file("big.md", &vec![b'a'; MAX_BYTES as usize + 1])), Err("too_large"));
    assert_eq!(read_markdown(&file("bin.md", &[0xff, 0xfe, 0x00])), Err("not_utf8"));
    assert_eq!(read_markdown(&dir.path().join("none.md")), Err("unreadable"));
  }
}
