//! Which workbench server the window opens. Pure, so it is unit-tested without a window.

use serde::Deserialize;
use std::path::{Path, PathBuf};
use url::Url;

/// `desktop.json` in the app's config folder: `{ "server": "http://laptop:4317" }`, or
/// `{ "start": ["/usr/bin/node", ".../background-cli.ts", "start"] }` (written by `pnpm workbench start`).
/// On Windows, `pnpm workbench start` in WSL2 writes both: `"server"` on 127.0.0.1 and a `wsl.exe` start command.
#[derive(Deserialize, Default)]
struct DesktopConfig {
    server: Option<String>,
    start: Option<Vec<String>>,
}

/// The fields of the server's own `config.json` that say where it listens.
#[derive(Deserialize, Default)]
struct ServerConfig {
    host: Option<String>,
    port: Option<u16>,
}

pub const DEFAULT_PORT: u16 = 4317;

/// `$XDG_CONFIG_HOME/initiative-workbench`, else `<home>/.config/initiative-workbench`, as the server does
/// (it uses Node's `os.homedir()`, which is `USERPROFILE` on Windows: pass `std::env::home_dir()`).
pub fn config_dir(xdg_config_home: Option<&str>, home: Option<&Path>) -> Option<PathBuf> {
    let base = match xdg_config_home.filter(|v| !v.is_empty()) {
        Some(dir) => PathBuf::from(dir),
        None => home.filter(|h| !h.as_os_str().is_empty())?.join(".config"),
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

/// The command that starts this machine's server in the background when the window finds none,
/// as Orca's app starts its daemon. None when the window opens another machine's server; a server on
/// a loopback address is this machine's (on Windows, one in WSL2, which forwards localhost).
pub fn start_command(desktop_json: Option<&str>) -> Option<Vec<String>> {
    let desktop: DesktopConfig = parse(desktop_json, "desktop.json").ok()?;
    if let Some(server) = desktop.server {
        if !origin(&server).is_some_and(|u| is_loopback(&u)) {
            return None;
        }
    }
    desktop.start.filter(|c| c.first().is_some_and(|p| !p.is_empty()))
}

/// The command that shuts the server down: the start command with its last word, `start`, turned into
/// `stop` (`pnpm workbench stop`). None for a start command of any other shape.
pub fn stop_command(start: &[String]) -> Option<Vec<String>> {
    let (last, rest) = start.split_last()?;
    if last != "start" || rest.is_empty() {
        return None;
    }
    Some(rest.iter().cloned().chain(["stop".to_string()]).collect())
}

fn is_loopback(url: &Url) -> bool {
    match url.host() {
        Some(url::Host::Domain(name)) => name == "localhost",
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
        None => false,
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

/// Whether a navigation stays in the window: the app's own pages (`tauri://localhost`, or
/// `http(s)://tauri.localhost` on Windows) and the server's page. Anything else, such as a link in an
/// agent's answer, opens in the system browser instead, since the window has no back button.
pub fn stays_in_window(url: &Url, server: &Url) -> bool {
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost") || url.origin() == server.origin()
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
    fn starts_only_this_machines_server() {
        let start = |d: &str| start_command(Some(d));
        assert_eq!(
            start(r#"{"start": ["/usr/bin/node", "/w/background-cli.ts", "start"]}"#),
            Some(vec![
                "/usr/bin/node".into(),
                "/w/background-cli.ts".into(),
                "start".into()
            ])
        );
        assert_eq!(start(r#"{"start": ["wsl.exe"]}"#), Some(vec!["wsl.exe".into()]));
        assert_eq!(start(r#"{"server": "http://box", "start": ["node"]}"#), None);
        assert_eq!(start(r#"{"server": "http://10.0.0.2:4317", "start": ["node"]}"#), None);
        assert_eq!(start(r#"{"server": "not a url", "start": ["node"]}"#), None);
        // A server on this machine (on Windows, in WSL2) is started too.
        let wsl = Some(vec!["wsl.exe".to_string(), "-d".into(), "Ubuntu".into()]);
        let with = |server: &str| {
            start(&format!(
                r#"{{"server": "{server}", "start": ["wsl.exe", "-d", "Ubuntu"]}}"#
            ))
        };
        assert_eq!(with("http://127.0.0.1:4399"), wsl);
        assert_eq!(with("http://localhost:4317"), wsl);
        assert_eq!(with("http://[::1]:4317"), wsl);
        assert_eq!(start(r#"{"start": []}"#), None);
        assert_eq!(start(r#"{"start": [""]}"#), None);
        assert_eq!(start("{}"), None);
        assert_eq!(start("{bad"), None);
        assert_eq!(start_command(None), None);
    }

    #[test]
    fn stops_with_the_same_command() {
        let stop = |words: &[&str]| stop_command(&words.iter().map(|w| w.to_string()).collect::<Vec<_>>());
        assert_eq!(
            stop(&["/usr/bin/node", "/w/background-cli.ts", "start"]),
            Some(vec![
                "/usr/bin/node".into(),
                "/w/background-cli.ts".into(),
                "stop".into()
            ])
        );
        assert_eq!(stop(&["wsl.exe", "sh", "start", "/tmp/lock"]), None);
        assert_eq!(stop(&["start"]), None);
        assert_eq!(stop(&[]), None);
    }

    #[test]
    fn finds_the_config_folder_like_the_server() {
        let home = Some(Path::new("/home/zo"));
        assert_eq!(
            config_dir(Some("/x"), home),
            Some(PathBuf::from("/x/initiative-workbench"))
        );
        assert_eq!(
            config_dir(Some(""), home),
            Some(PathBuf::from("/home/zo/.config/initiative-workbench"))
        );
        assert_eq!(
            config_dir(None, home),
            Some(PathBuf::from("/home/zo/.config/initiative-workbench"))
        );
        assert_eq!(config_dir(None, None), None);
        assert_eq!(config_dir(None, Some(Path::new(""))), None);
    }

    #[test]
    fn keeps_the_app_and_the_server_in_the_window() {
        let server = Url::parse("http://laptop:4317/").unwrap();
        let stays = |u: &str| stays_in_window(&Url::parse(u).unwrap(), &server);
        assert!(stays("tauri://localhost/index.html"));
        assert!(stays("http://tauri.localhost/index.html"));
        assert!(stays("https://tauri.localhost/index.html"));
        assert!(stays("http://laptop:4317/"));
        assert!(stays("http://laptop:4317/design-system.html?x=1"));
        assert!(!stays("http://laptop:4318/"));
        assert!(!stays("https://laptop:4317/"));
        assert!(!stays("https://github.com/jianzuguan/initiative-workbench/pull/1"));
        assert!(!stays("http://evil.tauri.localhost.example/"));
    }
}
