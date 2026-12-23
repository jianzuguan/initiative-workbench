//! Initiative Workbench in its own window. The server runs on its own (a login service, or started
//! in the background by `pnpm workbench start`); this window shows a "connecting" page until the server
//! answers, then loads the server's own page. If `desktop.json` says how, the window starts the server
//! when it finds none, detached, so closing the window leaves the server and its sessions running.
//! On macOS an icon in the status bar shows and controls the server (tray.rs), and closing the window keeps
//! the app there.
//! The server's page gets no access to Tauri: no capabilities are granted to remote URLs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod health;
mod server;
mod tray;

use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::Duration;
use std::{fs, thread};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

/// Only macOS gets the status bar icon; elsewhere closing the window quits the app.
const STATUS_BAR: bool = cfg!(target_os = "macos");

fn read(dir: &Option<PathBuf>, name: &str) -> Option<String> {
    fs::read_to_string(dir.as_ref()?.join(name)).ok()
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

/// What opening the window takes, kept so the status bar icon can open it again.
struct Opening {
    script: String,
    target: Result<Url, String>,
    start: Option<Vec<String>>,
}

/// Brings the window forward, or opens it again after it was closed.
fn show_window(app: &AppHandle) {
    let shown = match app.get_webview_window("main") {
        Some(window) => window
            .unminimize()
            .and_then(|_| window.show())
            .and_then(|_| window.set_focus()),
        None => open_window(app),
    };
    if let Err(error) = shown {
        eprintln!("could not open the window: {error}");
    }
    tray::activate(app);
}

fn open_window(app: &AppHandle) -> tauri::Result<()> {
    let opening = app.state::<Opening>();
    let mut window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Initiative Workbench")
        .inner_size(1400.0, 900.0)
        .initialization_script(&opening.script);
    if let Ok(server) = opening.target.clone() {
        let (nav_handle, nav_server) = (app.clone(), server.clone());
        let new_window_handle = app.clone();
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
    }
    // Built before anything waits for the server: one that already answers is shown straight away.
    let window = window.build()?;
    if let Ok(server) = opening.target.clone() {
        let start = opening.start.clone();
        thread::spawn(move || {
            if let Some(command) = start.filter(|_| health::connect(&server).is_none()) {
                start_server(&command);
            }
            while health::connect(&server).is_none() {
                thread::sleep(Duration::from_secs(2));
            }
            // Fails when the window was closed meanwhile, which is fine.
            if let Err(error) = window.navigate(server) {
                eprintln!("could not load the server's page: {error}");
            }
        });
    }
    Ok(())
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

    let token = std::env::var("IW_SERVER_TOKEN")
        .ok()
        .or_else(|| health::token(&read(&dir, "env")?));

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            if let (true, Ok(server)) = (STATUS_BAR, &target) {
                let commands = tray::Commands::from_start(start.clone());
                tray::add(app.handle(), server.clone(), token, commands)?;
            }
            app.manage(Opening { script, target, start });
            open_window(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("could not start the window")
        .run(|app, event| match event {
            // The last window closed (quitting has a code): stay in the status bar.
            RunEvent::ExitRequested { code: None, api, .. } if STATUS_BAR => api.prevent_exit(),
            // A click on the Dock icon.
            #[cfg(target_os = "macos")]
            RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } => show_window(app),
            _ => {
                let _ = app;
            }
        });
}
