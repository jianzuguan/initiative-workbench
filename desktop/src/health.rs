//! What the server is doing, from its `/api/health`, and the words the status bar icon uses for it.

use serde::Deserialize;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;
use url::Url;

/// What shutting the server down would end.
#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Activity {
    pub chats: u32,
    pub terminals: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Stopped,
    Starting,
    ShuttingDown,
    /// No activity when the server is too old to say, or is reached over https (only checked for an answer).
    Running(Option<Activity>),
    /// Something answers, but not as a workbench this app may ask (a wrong token, another program).
    Refused(u16),
}

#[derive(Deserialize)]
struct Health {
    ok: bool,
    activity: Option<Activity>,
}

/// Opens a connection to the server, or None when nothing accepts one.
pub fn connect(server: &Url) -> Option<TcpStream> {
    let addresses = server.socket_addrs(|| None).ok()?;
    addresses
        .iter()
        .find_map(|a| TcpStream::connect_timeout(a, Duration::from_secs(2)).ok())
}

/// Asks the server how it is. Plain HTTP by hand: one small request, usually to this machine.
pub fn check(server: &Url, token: Option<&str>) -> Status {
    let Some(mut stream) = connect(server) else {
        return Status::Stopped;
    };
    if server.scheme() == "https" {
        return Status::Running(None);
    }
    let mut answer = Vec::new();
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
    let _ = stream.write_all(request(server, token).as_bytes());
    let _ = stream.take(64 * 1024).read_to_end(&mut answer);
    parse(&String::from_utf8_lossy(&answer))
}

/// HTTP/1.0, so the answer comes whole and the server closes the connection after it.
fn request(server: &Url, token: Option<&str>) -> String {
    let host = &server[url::Position::BeforeHost..url::Position::AfterPort];
    let authorization = token
        .map(|t| format!("Authorization: Bearer {t}\r\n"))
        .unwrap_or_default();
    format!("GET /api/health HTTP/1.0\r\nHost: {host}\r\n{authorization}Connection: close\r\n\r\n")
}

fn parse(answer: &str) -> Status {
    let code = answer
        .split_whitespace()
        .nth(1)
        .and_then(|c| c.parse().ok())
        .unwrap_or(0);
    let body = answer.split_once("\r\n\r\n").map_or("", |(_, body)| body);
    match serde_json::from_str::<Health>(body) {
        Ok(health) if code == 200 && health.ok => Status::Running(health.activity),
        _ => Status::Refused(code),
    }
}

/// `IW_SERVER_TOKEN` from the text of the server's `env` file (KEY=value lines).
pub fn token(env_file: &str) -> Option<String> {
    env_file.lines().find_map(|line| {
        let line = line.trim();
        let (name, value) = line.strip_prefix("export ").unwrap_or(line).split_once('=')?;
        let value = value.split(" #").next()?.trim().trim_matches(['"', '\'', '`']);
        (name.trim() == "IW_SERVER_TOKEN" && !value.is_empty()).then(|| value.to_string())
    })
}

fn count(n: u32, one: &str, many: &str) -> Option<String> {
    match n {
        0 => None,
        1 => Some(format!("1 {one}")),
        n => Some(format!("{n} {many}")),
    }
}

impl Activity {
    /// "2 chats working, 1 terminal open", or None when nothing is.
    fn words(self) -> Option<String> {
        let parts: Vec<String> = [
            count(self.chats, "chat working", "chats working"),
            count(self.terminals, "terminal open", "terminals open"),
        ]
        .into_iter()
        .flatten()
        .collect();
        (!parts.is_empty()).then(|| parts.join(", "))
    }
}

impl Status {
    /// The menu's first line.
    pub fn line(self) -> String {
        match self {
            Status::Stopped => "Server is not running".into(),
            Status::Starting => "Server is starting…".into(),
            Status::ShuttingDown => "Server is shutting down…".into(),
            Status::Running(None) => "Server is running".into(),
            Status::Running(Some(activity)) => match activity.words() {
                Some(words) => format!("Server is running: {words}"),
                None => "Server is running, nothing in progress".into(),
            },
            Status::Refused(code) => format!("Can't read the server's status (HTTP {code})"),
        }
    }

    pub fn is_running(self) -> bool {
        matches!(self, Status::Running(_))
    }

    /// The item that starts or shuts down the server: its text, and whether it can be picked now.
    pub fn server_item(self) -> (&'static str, bool) {
        match self {
            Status::Stopped => ("Start Server", true),
            Status::Starting => ("Start Server", false),
            Status::Running(_) => ("Shut Down Server…", true),
            Status::ShuttingDown | Status::Refused(_) => ("Shut Down Server…", false),
        }
    }

    /// What to ask before shutting the server down, or None when that would end nothing.
    pub fn warning(self) -> Option<String> {
        let what = match self {
            Status::Running(Some(activity)) => format!("Now: {}. ", activity.words()?),
            Status::Running(None) => String::new(),
            _ => return None,
        };
        Some(format!(
            "{what}This ends the turns in progress and closes every terminal, with whatever runs in it. \
             Chats keep their history and carry on from your next message."
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    fn running(chats: u32, terminals: u32) -> Status {
        Status::Running(Some(Activity { chats, terminals }))
    }

    #[test]
    fn reads_the_answer() {
        let ok = "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n\r\n";
        assert_eq!(
            parse(&format!(
                r#"{ok}{{"ok":true,"pid":1,"activity":{{"chats":2,"terminals":1}}}}"#
            )),
            running(2, 1)
        );
        // A server from before `activity`.
        assert_eq!(parse(&format!(r#"{ok}{{"ok":true,"pid":1}}"#)), Status::Running(None));
        assert_eq!(parse(&format!("{ok}<html>")), Status::Refused(200));
        assert_eq!(parse(&format!(r#"{ok}{{"ok":false}}"#)), Status::Refused(200));
        assert_eq!(
            parse("HTTP/1.1 401 Unauthorized\r\n\r\n{\"error\":\"no\"}"),
            Status::Refused(401)
        );
        assert_eq!(parse(""), Status::Refused(0));
    }

    #[test]
    fn asks_a_real_socket_with_the_token() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut seen = [0; 1024];
            let n = stream.read(&mut seen).unwrap();
            let body = r#"{"ok":true,"activity":{"chats":0,"terminals":3}}"#;
            stream
                .write_all(format!("HTTP/1.0 200 OK\r\n\r\n{body}").as_bytes())
                .unwrap();
            String::from_utf8_lossy(&seen[..n]).to_string()
        });
        assert_eq!(check(&url, Some("tok")), running(0, 3));
        let seen = server.join().unwrap();
        assert!(seen.starts_with("GET /api/health HTTP/1.0\r\n"));
        assert!(seen.contains(&format!("Host: 127.0.0.1:{}\r\n", url.port().unwrap())));
        assert!(seen.contains("Authorization: Bearer tok\r\n"));
        // The listener is gone: nothing accepts a connection.
        assert_eq!(check(&url, None), Status::Stopped);
    }

    #[test]
    fn finds_the_token_in_the_env_file() {
        assert_eq!(token("A=1\nIW_SERVER_TOKEN=abc\n"), Some("abc".into()));
        assert_eq!(token("export IW_SERVER_TOKEN = \"abc\" # mine"), Some("abc".into()));
        assert_eq!(token("# IW_SERVER_TOKEN=abc"), None);
        assert_eq!(token("IW_SERVER_TOKEN="), None);
        assert_eq!(token("not a line\nOTHER=2"), None);
    }

    #[test]
    fn says_what_the_server_is_doing() {
        assert_eq!(
            running(2, 1).line(),
            "Server is running: 2 chats working, 1 terminal open"
        );
        assert_eq!(running(1, 0).line(), "Server is running: 1 chat working");
        assert_eq!(running(0, 2).line(), "Server is running: 2 terminals open");
        assert_eq!(running(0, 0).line(), "Server is running, nothing in progress");
        assert_eq!(Status::Running(None).line(), "Server is running");
        assert_eq!(Status::Stopped.line(), "Server is not running");
        assert_eq!(Status::Refused(401).line(), "Can't read the server's status (HTTP 401)");
    }

    #[test]
    fn offers_what_can_be_done_now() {
        assert_eq!(Status::Stopped.server_item(), ("Start Server", true));
        assert_eq!(Status::Starting.server_item(), ("Start Server", false));
        assert_eq!(running(0, 0).server_item(), ("Shut Down Server…", true));
        assert_eq!(Status::ShuttingDown.server_item(), ("Shut Down Server…", false));
        assert_eq!(Status::Refused(500).server_item(), ("Shut Down Server…", false));
    }

    #[test]
    fn asks_first_only_when_something_would_end() {
        assert_eq!(running(0, 0).warning(), None);
        assert_eq!(Status::Stopped.warning(), None);
        assert!(running(1, 0)
            .warning()
            .unwrap()
            .starts_with("Now: 1 chat working. This ends"));
        assert!(Status::Running(None).warning().unwrap().starts_with("This ends"));
    }
}
