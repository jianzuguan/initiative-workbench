//! Which workbench server the window opens. Pure, so it is unit-tested without a window.

use serde::Deserialize;
use std::path::{Path, PathBuf};
use url::Url;

/// `desktop.json` in the app's config folder: `{ "server": "http://laptop:4317" }`.
#[derive(Deserialize, Default)]
struct DesktopConfig {
    server: Option<String>,
}

/// The fields of the server's own `config.json` that say where it listens.
#[derive(Deserialize, Default)]
struct ServerConfig {
    host: Option<String>,
    port: Option<u16>,
}

pub const DEFAULT_PORT: u16 = 4317;

/// `$XDG_CONFIG_HOME/initiative-workbench`, else `~/.config/initiative-workbench`, as the server does.
pub fn config_dir(xdg_config_home: Option<&str>, home: Option<&str>) -> Option<PathBuf> {
    let base = match xdg_config_home.filter(|v| !v.is_empty()) {
        Some(dir) => PathBuf::from(dir),
        None => Path::new(home.filter(|v| !v.is_empty())?).join(".config"),
    };
    Some(base.join("initiative-workbench"))
}

/// The server's origin: `desktop.json`'s `server` when set, else where this machine's server
/// listens (`config.json`'s host and port), else `http://127.0.0.1:4317`. Returns why not on a bad file.
pub fn server_url(desktop_json: Option<&str>, server_json: Option<&str>) -> Result<Url, String> {
    let desktop: DesktopConfig = parse(desktop_json, "desktop.json")?;
    if let Some(server) = desktop.server {
        return origin(&server)
            .ok_or_else(|| format!("\"server\" in desktop.json is not an http(s) address: {server}"));
    }
    let local: ServerConfig = parse(server_json, "config.json")?;
    let host = match local.host.as_deref() {
        None | Some("") | Some("0.0.0.0") | Some("::") => "127.0.0.1".to_string(),
        Some(h) if h.contains(':') => format!("[{h}]"),
        Some(h) => h.to_string(),
    };
    let port = local.port.filter(|p| *p != 0).unwrap_or(DEFAULT_PORT);
    origin(&format!("http://{host}:{port}")).ok_or_else(|| format!("\"host\" in config.json is not usable: {host}"))
}

fn parse<T: for<'de> Deserialize<'de> + Default>(text: Option<&str>, name: &str) -> Result<T, String> {
    match text {
        None => Ok(T::default()),
        Some(text) => serde_json::from_str(text).map_err(|e| format!("{name} is not valid: {e}")),
    }
}

/// Only an http(s) address, cut to its origin (scheme, host, port).
fn origin(text: &str) -> Option<Url> {
    let url = Url::parse(text.trim()).ok()?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return None;
    }
    url.host_str()?;
    Url::parse(&url.origin().ascii_serialization()).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(desktop: Option<&str>, server: Option<&str>) -> String {
        server_url(desktop, server).map(|u| u.to_string()).unwrap_or_else(|e| e)
    }

    #[test]
    fn defaults_to_this_machine() {
        assert_eq!(url(None, None), "http://127.0.0.1:4317/");
        assert_eq!(url(Some("{}"), Some("{}")), "http://127.0.0.1:4317/");
    }

    #[test]
    fn follows_where_the_local_server_listens() {
        assert_eq!(url(None, Some(r#"{"port": 5000}"#)), "http://127.0.0.1:5000/");
        assert_eq!(
            url(None, Some(r#"{"host": "localhost", "port": 5000}"#)),
            "http://localhost:5000/"
        );
        assert_eq!(url(None, Some(r#"{"host": "0.0.0.0"}"#)), "http://127.0.0.1:4317/");
        assert_eq!(url(None, Some(r#"{"host": "::"}"#)), "http://127.0.0.1:4317/");
        assert_eq!(url(None, Some(r#"{"host": ""}"#)), "http://127.0.0.1:4317/");
        assert_eq!(url(None, Some(r#"{"host": "::1"}"#)), "http://[::1]:4317/");
        assert_eq!(url(None, Some(r#"{"host": "100.64.0.7"}"#)), "http://100.64.0.7:4317/");
        // Port 0 means "any free port", which the window can't guess.
        assert_eq!(url(None, Some(r#"{"port": 0}"#)), "http://127.0.0.1:4317/");
        assert_eq!(url(None, Some(r#"{"engine": "fake"}"#)), "http://127.0.0.1:4317/");
    }

    #[test]
    fn desktop_json_names_another_server() {
        let other = Some(r#"{"server": " https://Laptop.example:8443/some/page?x=1 "}"#);
        assert_eq!(url(other, Some(r#"{"port": 5000}"#)), "https://laptop.example:8443/");
        assert_eq!(url(Some(r#"{"server": "http://box"}"#), None), "http://box/");
    }

    #[test]
    fn says_what_is_wrong() {
        assert_eq!(
            url(Some(r#"{"server": "file:///etc/passwd"}"#), None),
            "\"server\" in desktop.json is not an http(s) address: file:///etc/passwd"
        );
        assert_eq!(
            url(Some(r#"{"server": "laptop:4317"}"#), None),
            "\"server\" in desktop.json is not an http(s) address: laptop:4317"
        );
        assert!(url(Some("{not json"), None).starts_with("desktop.json is not valid:"));
        assert!(url(None, Some("[")).starts_with("config.json is not valid:"));
        assert!(url(None, Some(r#"{"host": "bad host"}"#)).starts_with("\"host\" in config.json is not usable"));
    }

    #[test]
    fn finds_the_config_folder_like_the_server() {
        assert_eq!(
            config_dir(Some("/x"), Some("/home/zo")),
            Some(PathBuf::from("/x/initiative-workbench"))
        );
        assert_eq!(
            config_dir(Some(""), Some("/home/zo")),
            Some(PathBuf::from("/home/zo/.config/initiative-workbench"))
        );
        assert_eq!(
            config_dir(None, Some("/home/zo")),
            Some(PathBuf::from("/home/zo/.config/initiative-workbench"))
        );
        assert_eq!(config_dir(None, None), None);
        assert_eq!(config_dir(None, Some("")), None);
    }
}
