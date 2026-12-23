// The plugin-http scope type is private, but `tauri::utils::acl::RemoteUrlPattern`
// builds its `urlpattern::UrlPattern` exactly the way the plugin's
// `parse_url_pattern` does, so these assertions exercise the same matching.

use std::str::FromStr;

use tauri::{utils::acl::RemoteUrlPattern, Url};

fn patterns(entry: &serde_json::Value, key: &str) -> Vec<RemoteUrlPattern> {
  entry[key]
    .as_array()
    .into_iter()
    .flatten()
    .map(|item| {
      let url = item["url"].as_str().expect("scope entry has a url");
      RemoteUrlPattern::from_str(url).unwrap_or_else(|e| panic!("{url}: {e}"))
    })
    .collect()
}

fn is_allowed(url: &str) -> bool {
  let capability: serde_json::Value =
    serde_json::from_str(include_str!("../capabilities/default.json")).expect("valid json");
  let http = capability["permissions"]
    .as_array()
    .expect("permissions")
    .iter()
    .find(|p| p["identifier"] == "http:default")
    .expect("http:default scope");
  let url = Url::parse(url).expect("test url parses");
  !patterns(http, "deny").iter().any(|p| p.test(&url))
    && patterns(http, "allow").iter().any(|p| p.test(&url))
}

#[test]
fn allows_user_entered_pages_and_endpoints() {
  for url in [
    "https://api.openai.com/v1/chat/completions",
    "https://api.cerebras.ai/v1/chat/completions",
    "https://en.wikipedia.org/wiki/Spaced_repetition",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/api/timedtext?v=x&lang=en#t",
    "https://llm.example.com:8443/v1/models",
    "http://blog.example.org/post/1",
    "http://localhost:11434/api/tags",
    "http://127.0.0.1:1234/v1/models",
    "http://192.168.1.5:11434/v1/chat/completions",
    "http://10.0.0.7/v1",
    "http://mac-studio.local:8080/v1",
    "http://[::1]:11434/v1",
  ] {
    assert!(is_allowed(url), "expected allowed: {url}");
  }
}

#[test]
fn denies_link_local_metadata_and_other_schemes() {
  for url in [
    "http://169.254.169.254/latest/meta-data/",
    "https://169.254.169.254/",
    "http://169.254.170.2:80/v2/credentials",
    "http://169.254.1.1:8080/",
    // Alternate IPv4 spellings are normalised by the URL parser first.
    "http://2852039166/latest/",
    "http://0xa9.0xfe.0xa9.0xfe/",
    "http://[::ffff:169.254.169.254]/latest/",
    "http://[fe80::1]/",
    "http://[fd00:ec2::254]/latest/",
    "http://metadata.google.internal/computeMetadata/v1/",
    "http://metadata.google.internal./computeMetadata/v1/",
    "file:///etc/passwd",
    "ftp://example.com/x",
  ] {
    assert!(!is_allowed(url), "expected denied: {url}");
  }
}
