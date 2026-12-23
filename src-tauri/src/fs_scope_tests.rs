// The app's file scope, matched the way tauri-plugin-fs matches it on Linux and
// macOS, where `*` does not cover names that start with a dot.

use std::path::Path;

fn is_allowed(path: &str) -> bool {
  let capability: serde_json::Value =
    serde_json::from_str(include_str!("../capabilities/default.json")).expect("valid json");
  let scope = capability["permissions"]
    .as_array()
    .expect("permissions")
    .iter()
    .find(|p| p["identifier"] == "fs:scope")
    .expect("fs:scope");
  let options = glob::MatchOptions {
    require_literal_separator: true,
    require_literal_leading_dot: true,
    ..Default::default()
  };
  scope["allow"].as_array().expect("allow").iter().any(|entry| {
    let pattern = entry["path"].as_str().expect("path").replace("$HOME", "/home/me");
    glob::Pattern::new(&pattern)
      .expect("pattern")
      .matches_path_with(Path::new(path), options)
  })
}

#[test]
fn folder_sync_reaches_its_own_hidden_names() {
  for path in [
    "/home/me/Notlar/Ders/a.md",
    "/home/me/Notlar/.tme-lock",
    "/home/me/Notlar/Ders/.trash",
    "/home/me/Notlar/Ders/.trash/Alt/a.md",
  ] {
    assert!(is_allowed(path), "{path} should be allowed");
  }
}

#[test]
fn other_hidden_files_stay_out_of_reach() {
  for path in [
    "/home/me/.ssh/id_ed25519",
    "/home/me/.bashrc",
    "/home/me/.claude/.credentials.json",
    "/home/me/Notlar/.git/config",
    "/home/me/Notlar/.trash/.ssh/key",
  ] {
    assert!(!is_allowed(path), "{path} should be denied");
  }
  // The setting that would undo the above for every path.
  let config: serde_json::Value =
    serde_json::from_str(include_str!("../tauri.conf.json")).expect("valid json");
  assert!(config["plugins"]["fs"]["requireLiteralLeadingDot"].is_null());
}
