//! Initiative Workbench in its own window. The server runs on its own (a login service); this
//! window shows a "connecting" page until the server answers, then loads the server's own page.
//! The server's page gets no access to Tauri: no capabilities are granted to remote URLs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod server;

use std::fs;
use tauri::{WebviewUrl, WebviewWindowBuilder};

fn read(dir: &Option<std::path::PathBuf>, name: &str) -> Option<String> {
    fs::read_to_string(dir.as_ref()?.join(name)).ok()
}

fn main() {
    let dir = server::config_dir(
        std::env::var("XDG_CONFIG_HOME").ok().as_deref(),
        std::env::var("HOME").ok().as_deref(),
    );
    let target = server::server_url(
        read(&dir, "desktop.json").as_deref(),
        read(&dir, "config.json").as_deref(),
    );
    // The connecting page reads these; a JSON string is safe to put in a script.
    let script = match &target {
        Ok(url) => format!("window.__IW_SERVER__ = {};", serde_json::json!(url.as_str())),
        Err(problem) => format!("window.__IW_PROBLEM__ = {};", serde_json::json!(problem)),
    };

    tauri::Builder::default()
        .setup(move |app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Initiative Workbench")
                .inner_size(1400.0, 900.0)
                .initialization_script(&script)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("could not start the window");
}
