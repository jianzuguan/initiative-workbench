//! Initiative Workbench in its own window. The server runs on its own (a login service, or started
//! in the background by `pnpm workbench start`); this window shows a "connecting" page until the server
//! answers, then loads the server's own page. If `desktop.json` says how, the window starts the server
//! when it finds none, detached, so closing the window leaves the server and its sessions running.
//! The server's page gets no access to Tauri: no capabilities are granted to remote URLs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod server;

use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::Duration;
use std::{fs, thread};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

fn read(dir: &Option<PathBuf>, name: &str) -> Option<String> {
    fs::read_to_string(dir.as_ref()?.join(name)).ok()
}

/// Whether something accepts connections at the server's address. A plain TCP check from Rust,
/// because a fetch from the app's secure page to an http:// server would be blocked as mixed content.
fn reachable(server: &Url) -> bool {
    let Ok(addresses) = server.socket_addrs(|| None) else {
        return false;
    };
    addresses
        .iter()
        .any(|a| TcpStream::connect_timeout(a, Duration::from_secs(2)).is_ok())
}

/// Runs the start command (`pnpm workbench start`, which detaches the server and exits) in its own
/// process group, so nothing that ends the window reaches it.
fn start_server(command: &[String]) {
    let Some((program, args)) = command.split_first() else {
        return;
    };
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
    // No console window for it (wsl.exe would open one), and its own process group, so closing the
    // window doesn't end it: on Windows it stays as the keep-alive that stops WSL shutting the distro.
    #[cfg(windows)]
    {
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::os::windows::process::CommandExt::creation_flags(&mut cmd, CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW);
    }
    match cmd.spawn() {
        // Reap it when it exits (once the server answers; on Windows, the keep-alive never does).
        Ok(mut child) => {
            thread::spawn(move || child.wait());
        }
        Err(error) => eprintln!("could not start the server with {program}: {error}"),
    }
}

fn open_in_browser(app: &AppHandle, url: &Url) {
    if let Err(error) = app.opener().open_url(url.as_str(), None::<&str>) {
        eprintln!("could not open {url} in the browser: {error}");
    }
}

fn main() {
    let dir = server::config_dir(
        std::env::var("XDG_CONFIG_HOME").ok().as_deref(),
        std::env::home_dir().as_deref(),
    );
    let desktop_json = read(&dir, "desktop.json");
    let target = server::server_url(desktop_json.as_deref(), read(&dir, "config.json").as_deref());
    let start = server::start_command(desktop_json.as_deref());
    // Only the app's own connecting page gets these (the script runs on every page the window loads).
    // A JSON string is safe to put in a script.
    let value = match &target {
        Ok(url) => format!(
            "window.__IW_SERVER__ = {}; window.__IW_STARTS__ = {};",
            serde_json::json!(url.as_str()),
            start.is_some()
        ),
        Err(problem) => format!("window.__IW_PROBLEM__ = {};", serde_json::json!(problem)),
    };
    let script =
        format!("if (location.protocol === 'tauri:' || location.hostname === 'tauri.localhost') {{ {value} }}");

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            let handle = app.handle().clone();
            let mut window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Initiative Workbench")
                .inner_size(1400.0, 900.0)
                .initialization_script(&script);
            if let Ok(server) = target.clone() {
                let (nav_handle, nav_server) = (handle.clone(), server.clone());
                let new_window_handle = handle.clone();
                window = window
                    .on_navigation(move |url| {
                        let stays = server::stays_in_window(url, &nav_server);
                        if !stays {
                            open_in_browser(&nav_handle, url);
                        }
                        stays
                    })
                    .on_new_window(move |url, _features| {
                        open_in_browser(&new_window_handle, &url);
                        NewWindowResponse::Deny
                    });
                thread::spawn(move || {
                    if let Some(command) = start.filter(|_| !reachable(&server)) {
                        start_server(&command);
                    }
                    while !reachable(&server) {
                        thread::sleep(Duration::from_secs(2));
                    }
                    if let Some(window) = handle.get_webview_window("main") {
                        if let Err(error) = window.navigate(server) {
                            eprintln!("could not load the server's page: {error}");
                        }
                    }
                });
            }
            window.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("could not start the window");
}
