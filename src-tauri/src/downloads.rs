// Shared by the voice and embedding-model installers: a client that cannot hang
// forever, and a registry of the models being worked on. Installing, deleting and
// cleaning up all hold the entry while they touch the files, so none of them can
// start in the middle of another. In-process is enough: the app is single-instance.

use std::{collections::HashSet, sync::Mutex, time::Duration};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
/// Longest silence between two chunks. Not a total limit: models are large and
/// slow connections are fine as long as bytes keep arriving.
const READ_TIMEOUT: Duration = Duration::from_secs(60);

static ACTIVE: Mutex<Option<HashSet<String>>> = Mutex::new(None);

/// What the UI gets when the entry is taken; it shows its own text for this.
const BUSY: &str = "already_downloading";

pub struct Download(String);

impl Download {
  pub fn start(key: String) -> Result<Self, String> {
    let mut active = ACTIVE.lock().map_err(|_| "download registry poisoned")?;
    if !active.get_or_insert_with(HashSet::new).insert(key.clone()) {
      return Err(BUSY.into());
    }
    Ok(Self(key))
  }
}

impl Drop for Download {
  fn drop(&mut self) {
    if let Ok(mut active) = ACTIVE.lock() {
      if let Some(set) = active.as_mut() {
        set.remove(&self.0);
      }
    }
  }
}

pub fn client() -> Result<reqwest::Client, String> {
  client_with(CONNECT_TIMEOUT, READ_TIMEOUT)
}

fn client_with(connect: Duration, read: Duration) -> Result<reqwest::Client, String> {
  reqwest::Client::builder()
    .connect_timeout(connect)
    .read_timeout(read)
    .build()
    .map_err(|e| format!("http client setup failed: {e}"))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn one_download_per_key_and_released_on_drop() {
    let first = Download::start("test/a".into()).unwrap();
    assert_eq!(Download::start("test/a".into()).err().as_deref(), Some("already_downloading"));
    drop(first);
    assert!(Download::start("test/a".into()).is_ok());
  }

  #[test]
  fn a_silent_server_times_out() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/model", listener.local_addr().unwrap());
    let short = Duration::from_millis(300);
    let client = client_with(short, short).unwrap();
    let result = tauri::async_runtime::block_on(async { client.get(url).send().await });
    assert!(result.unwrap_err().is_timeout());
  }
}
