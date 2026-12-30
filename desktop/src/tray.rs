//! The status bar icon (macOS): shows whether the server runs and what it is doing, starts it or shuts it
//! down, and quits the app, alone or together with the server.

use crate::health::{self, Status};
use crate::server;
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{include_image, AppHandle, Manager, Url};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

const NAME: &str = "Initiative Workbench";
/// Black on transparent: macOS tints a template image for a light or dark menu bar.
const RUNNING: Image<'_> = include_image!("icons/tray-running.png");
const STOPPED: Image<'_> = include_image!("icons/tray-stopped.png");

/// How to start the server and shut it down.
pub struct Commands {
    start: Vec<String>,
    stop: Vec<String>,
}

impl Commands {
    pub fn from_start(start: Option<Vec<String>>) -> Option<Self> {
        let start = start?;
        let stop = server::stop_command(&start)?;
        Some(Commands { start, stop })
    }
}

struct Tray {
    icon: TrayIcon,
    line: MenuItem<tauri::Wry>,
    server_item: Option<MenuItem<tauri::Wry>>,
    server: Url,
    token: Option<String>,
    commands: Option<Commands>,
    /// Starting or ShuttingDown while a command runs, shown instead of what the server answers.
    change: Mutex<Option<Status>>,
    shown: Mutex<Option<Status>>,
    /// Held from a click until it is done, so a second click meanwhile does nothing.
    acting: Mutex<()>,
}

/// Adds the icon. `commands` is None when the app can't control the server: another machine's, or no
/// start command in desktop.json yet. The icon then only shows its status.
pub fn add(app: &AppHandle, server: Url, token: Option<String>, commands: Option<Commands>) -> tauri::Result<()> {
    let item = |id: &str, text: &str, enabled| MenuItem::with_id(app, id, text, enabled, None::<&str>);
    let line = item("status", "Checking the server…", false)?;
    let menu = Menu::with_items(app, &[&line, &PredefinedMenuItem::separator(app)?])?;
    menu.append(&item("open", &format!("Open {NAME}"), true)?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    let mut server_item = None;
    if commands.is_some() {
        let toggle = item("server", "Shut Down Server…", false)?;
        menu.append(&toggle)?;
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        menu.append(&item("quit-completely", "Quit and Shut Down Server…", true)?)?;
        server_item = Some(toggle);
    }
    menu.append(&item("quit", "Quit, Keep Server Running", true)?)?;

    let icon = TrayIconBuilder::with_id("server")
        .icon_templated(STOPPED)
        .tooltip(NAME)
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => crate::show_window(app),
            "server" => act(app, toggle_server),
            "quit-completely" => act(app, quit_completely),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    app.manage(Tray {
        icon,
        line,
        server_item,
        server,
        token,
        commands,
        change: Mutex::new(None),
        shown: Mutex::new(None),
        acting: Mutex::new(()),
    });
    let app = app.clone();
    thread::spawn(move || loop {
        app.state::<Tray>().refresh();
        thread::sleep(Duration::from_secs(3));
    });
    Ok(())
}

/// Runs a menu action off the main thread, which has to stay free to draw the menu and the dialogs.
fn act(app: &AppHandle, action: fn(&AppHandle, &Tray, &Commands)) {
    let app = app.clone();
    thread::spawn(move || {
        let tray = app.state::<Tray>();
        let Ok(_acting) = tray.acting.try_lock() else {
            return;
        };
        if let Some(commands) = &tray.commands {
            action(&app, &tray, commands);
        }
    });
}

fn toggle_server(app: &AppHandle, tray: &Tray, commands: &Commands) {
    match tray.check() {
        Status::Stopped => {
            if let Err(problem) = tray.run(Status::Starting, &commands.start) {
                tell(app, "The server did not start", &problem);
            }
        }
        _ => {
            shut_down(app, tray, commands, "Shut down the server?", "Shut Down");
        }
    }
}

/// Quits only once the server is down, so the icon never goes away over a server that is still running.
fn quit_completely(app: &AppHandle, tray: &Tray, commands: &Commands) {
    if shut_down(
        app,
        tray,
        commands,
        "Shut down the server and quit?",
        "Shut Down and Quit",
    ) {
        app.exit(0);
    }
}

/// Asks first if that would end something. True once the server is down.
fn shut_down(app: &AppHandle, tray: &Tray, commands: &Commands, question: &str, yes: &str) -> bool {
    if let Some(warning) = tray.check().warning() {
        activate(app);
        let confirmed = app
            .dialog()
            .message(warning)
            .title(question)
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(yes.into(), "Cancel".into()))
            .blocking_show();
        if !confirmed {
            return false;
        }
    }
    // Also when nothing answers: a login service that keeps failing to start is stopped too.
    match tray.run(Status::ShuttingDown, &commands.stop) {
        Ok(()) => true,
        Err(problem) => {
            tell(app, "The server did not shut down", &problem);
            false
        }
    }
}

fn tell(app: &AppHandle, title: &str, problem: &str) {
    activate(app);
    app.dialog()
        .message(problem)
        .title(title)
        .kind(MessageDialogKind::Error)
        .blocking_show();
}

/// Brings the app forward: picking from the status bar menu doesn't, and a dialog would open behind.
pub fn activate(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.run_on_main_thread(|| {
        if let Some(main) = objc2::MainThreadMarker::new() {
            #[allow(deprecated)] // `activate` needs macOS 14.
            objc2_app_kit::NSApplication::sharedApplication(main).activateIgnoringOtherApps(true);
        }
    });
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

impl Tray {
    fn check(&self) -> Status {
        health::check(&self.server, self.token.as_deref())
    }

    /// Runs a command to its end, showing `during` meanwhile. Err says what it printed.
    fn run(&self, during: Status, command: &[String]) -> Result<(), String> {
        *self.change.lock().unwrap() = Some(during);
        self.refresh();
        let result = run(command);
        *self.change.lock().unwrap() = None;
        self.refresh();
        result
    }

    fn refresh(&self) {
        let checked = self.check();
        // Held while drawing, so an older check can't overwrite a newer one's words.
        let mut shown = self.shown.lock().unwrap();
        let status = self.change.lock().unwrap().unwrap_or(checked);
        if *shown == Some(status) {
            return;
        }
        if let Err(error) = self.draw(status) {
            eprintln!("could not update the status bar icon: {error}");
        }
        *shown = Some(status);
    }

    fn draw(&self, status: Status) -> tauri::Result<()> {
        let line = status.line();
        self.line.set_text(&line)?;
        self.icon.set_tooltip(Some(format!("{NAME}: {line}")))?;
        self.icon
            .set_icon_templated(Some(if status.is_running() { RUNNING } else { STOPPED }))?;
        if let Some(item) = &self.server_item {
            let (text, enabled) = status.server_item();
            item.set_text(text)?;
            item.set_enabled(enabled)?;
        }
        Ok(())
    }
}

fn run(command: &[String]) -> Result<(), String> {
    let (program, args) = command.split_first().ok_or("No command.")?;
    let output = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .output()
        .map_err(|error| format!("Could not run {program}: {error}"))?;
    if output.status.success() {
        return Ok(());
    }
    let said = String::from_utf8_lossy(&output.stderr).trim().to_string();
    Err(if said.is_empty() {
        format!("{program} ended with {}.", output.status)
    } else {
        said
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(words: &[&str]) -> Vec<String> {
        words.iter().map(|w| w.to_string()).collect()
    }

    #[test]
    fn controls_the_server_only_with_both_commands() {
        let commands = Commands::from_start(Some(words(&["node", "cli.ts", "start"]))).unwrap();
        assert_eq!(commands.start, words(&["node", "cli.ts", "start"]));
        assert_eq!(commands.stop, words(&["node", "cli.ts", "stop"]));
        assert!(Commands::from_start(None).is_none());
        assert!(Commands::from_start(Some(words(&["my-server"]))).is_none());
    }

    #[test]
    #[cfg(unix)]
    fn reports_what_a_failed_command_said() {
        assert_eq!(run(&words(&["true"])), Ok(()));
        assert_eq!(
            run(&words(&["sh", "-c", "echo out; echo why >&2; exit 1"])),
            Err("why".into())
        );
        assert!(run(&words(&["false"])).unwrap_err().starts_with("false ended with"));
        assert!(run(&words(&["/no/such/program"]))
            .unwrap_err()
            .starts_with("Could not run /no/such/program"));
        assert!(run(&[]).is_err());
    }
}
