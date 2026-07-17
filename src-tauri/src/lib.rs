use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::thread;
use tauri::{Emitter, Listener, Manager};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct LaneConfig {
    id: String,
    title: String,
    command: String,
    #[serde(default)]
    args: Vec<String>,
    #[serde(default = "default_cwd")]
    cwd: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LaneStatus {
    id: String,
    title: String,
    command: String,
    args: Vec<String>,
    cwd: String,
    available: bool,
    fallback: bool,
    message: String,
}

#[derive(Clone, Serialize)]
struct TerminalOutput {
    id: String,
    data: Vec<u8>,
}

#[derive(Clone, Serialize)]
struct TerminalExit {
    id: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScratchFile {
    name: String,
    content: String,
    modified_ms: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RelayDirective {
    target: String,
    message: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PathsInfo {
    base_dir: String,
    lanes_path: String,
    scratchpad_dir: String,
}

struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
}

#[derive(Default)]
struct TerminalHub {
    sessions: Mutex<HashMap<String, PtySession>>,
}

fn default_cwd() -> String {
    "~".to_string()
}

fn default_lanes() -> Vec<LaneConfig> {
    vec![
        LaneConfig {
            id: "lane1".to_string(),
            title: "Claude".to_string(),
            command: "claude".to_string(),
            args: vec![],
            cwd: "~".to_string(),
        },
        LaneConfig {
            id: "lane2".to_string(),
            title: "Codex".to_string(),
            command: "codex".to_string(),
            args: vec![],
            cwd: "~".to_string(),
        },
        LaneConfig {
            id: "lane3".to_string(),
            title: "Gemini".to_string(),
            command: "gemini".to_string(),
            args: vec![],
            cwd: "~".to_string(),
        },
        LaneConfig {
            id: "lane4".to_string(),
            title: "PowerShell".to_string(),
            command: "powershell".to_string(),
            args: vec![],
            cwd: "~".to_string(),
        },
    ]
}

fn home_dir() -> Result<PathBuf, String> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .ok_or("Could not find the current user's home directory.".to_string())
}

fn bridge_dir() -> Result<PathBuf, String> {
    Ok(home_dir()?.join(".command-bridge"))
}

fn scratchpad_dir() -> Result<PathBuf, String> {
    Ok(bridge_dir()?.join("scratchpad"))
}

fn lanes_path() -> Result<PathBuf, String> {
    Ok(bridge_dir()?.join("lanes.json"))
}

fn expand_user_path(input: &str) -> Result<PathBuf, String> {
    if input == "~" {
        return home_dir();
    }
    if let Some(rest) = input.strip_prefix("~/").or_else(|| input.strip_prefix("~\\")) {
        return Ok(home_dir()?.join(rest));
    }
    Ok(PathBuf::from(input))
}

fn ensure_layout() -> Result<PathsInfo, String> {
    let base = bridge_dir()?;
    let scratch = scratchpad_dir()?;
    fs::create_dir_all(&scratch).map_err(|error| format!("Could not create scratchpad: {error}"))?;

    let lanes = lanes_path()?;
    if !lanes.exists() {
        let json = serde_json::to_string_pretty(&default_lanes())
            .map_err(|error| format!("Could not serialize default lanes: {error}"))?;
        fs::write(&lanes, format!("{json}\n"))
            .map_err(|error| format!("Could not write lanes.json: {error}"))?;
    }

    let readme = scratch.join("README.md");
    if !readme.exists() {
        fs::write(&readme, scratchpad_readme())
            .map_err(|error| format!("Could not write scratchpad README: {error}"))?;
    }

    let board = scratch.join("board.md");
    if !board.exists() {
        fs::write(
            &board,
            "# Command Bridge Board\n\n@lane1 Welcome. Use @lane-id messages to route notes to configured lanes.\n",
        )
        .map_err(|error| format!("Could not write board.md: {error}"))?;
    }

    Ok(PathsInfo {
        base_dir: base.display().to_string(),
        lanes_path: lanes.display().to_string(),
        scratchpad_dir: scratch.display().to_string(),
    })
}

fn scratchpad_readme() -> &'static str {
    "# Command Bridge Scratchpad\n\n\
This folder is a plain-file relay board for local panes.\n\n\
- `board.md` is the shared board. Write column-0 lines like `@lane1 please review docs/TESTER_GUIDE.md`.\n\
- `README.md` describes this protocol.\n\
- Any extra `*.md` file can be a lane note, checklist, or handoff.\n\
- Lane ids come from `~/.command-bridge/lanes.json`; edit that file to rename panes or point them at your own CLIs.\n\
- The bridge never needs API keys. Each configured CLI uses its own login or local model setup.\n\n\
Example:\n\n\
```text\n\
@lane2 Run npm run build and report errors.\n\
@lane4 dir\n\
STATUS demo checked locally\n\
```\n"
}

fn read_lanes() -> Result<Vec<LaneConfig>, String> {
    ensure_layout()?;
    let content = fs::read_to_string(lanes_path()?)
        .map_err(|error| format!("Could not read lanes.json: {error}"))?;
    let lanes: Vec<LaneConfig> =
        serde_json::from_str(&content).map_err(|error| format!("lanes.json is invalid: {error}"))?;
    if lanes.is_empty() {
        return Err("lanes.json must contain at least one lane.".to_string());
    }
    Ok(lanes)
}

fn split_command(command: &str, args: &[String]) -> (String, Vec<String>) {
    if !args.is_empty() || !command.contains(char::is_whitespace) {
        return (command.to_string(), args.to_vec());
    }

    let mut parts = command.split_whitespace();
    let executable = parts.next().unwrap_or(command).to_string();
    let mut merged_args = parts.map(|part| part.to_string()).collect::<Vec<_>>();
    merged_args.extend(args.iter().cloned());
    (executable, merged_args)
}

fn path_has_separator(command: &str) -> bool {
    command.contains('\\') || command.contains('/') || command.contains(':')
}

fn command_exists(command: &str) -> bool {
    let (executable, _) = split_command(command, &[]);
    if path_has_separator(&executable) {
        return Path::new(&executable).exists();
    }

    let Some(paths) = std::env::var_os("PATH") else {
        return false;
    };

    #[cfg(windows)]
    let extensions = std::env::var("PATHEXT")
        .unwrap_or(".COM;.EXE;.BAT;.CMD".to_string())
        .split(';')
        .map(|ext| ext.to_ascii_lowercase())
        .collect::<Vec<_>>();

    for dir in std::env::split_paths(&paths) {
        let candidate = dir.join(&executable);
        if candidate.exists() {
            return true;
        }
        #[cfg(windows)]
        {
            for ext in &extensions {
                let candidate = dir.join(format!("{executable}{ext}"));
                if candidate.exists() {
                    return true;
                }
            }
        }
    }
    false
}

fn quote_for_shell(value: &str) -> String {
    if value.is_empty() {
        return "\"\"".to_string();
    }
    if !value.chars().any(char::is_whitespace) && !value.contains('"') {
        return value.to_string();
    }
    format!("\"{}\"", value.replace('"', "\\\""))
}

fn shell_fallback() -> (String, Vec<String>) {
    #[cfg(windows)]
    {
        if command_exists("powershell") {
            return ("powershell".to_string(), vec![]);
        }
        return ("cmd.exe".to_string(), vec![]);
    }
    #[cfg(not(windows))]
    {
        (std::env::var("SHELL").unwrap_or("/bin/sh".to_string()), vec![])
    }
}

fn build_command(lane: &LaneConfig, available: bool) -> CommandBuilder {
    let (command, args) = if available {
        split_command(&lane.command, &lane.args)
    } else {
        shell_fallback()
    };

    #[cfg(windows)]
    {
        let mut shell_line = quote_for_shell(&command);
        for arg in args {
            shell_line.push(' ');
            shell_line.push_str(&quote_for_shell(&arg));
        }
        let mut builder = CommandBuilder::new("cmd.exe");
        builder.args(["/K", &shell_line]);
        builder
    }

    #[cfg(not(windows))]
    {
        let mut builder = CommandBuilder::new(command);
        builder.args(args);
        builder
    }
}

fn spawn_terminal(app: &tauri::AppHandle, lane: LaneConfig) -> Result<LaneStatus, String> {
    let (executable, _) = split_command(&lane.command, &lane.args);
    let available = command_exists(&executable);
    let fallback = !available;
    let message = if available {
        format!("Starting {}.", lane.title)
    } else {
        format!(
            "'{}' not found - edit ~/.command-bridge/lanes.json; any CLI works here. Opening a plain shell.",
            lane.command
        )
    };

    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows: 32,
            cols: 110,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|error| format!("openpty failed: {error}"))?;

    let mut command = build_command(&lane, available);
    let cwd = expand_user_path(&lane.cwd)?;
    if cwd.exists() {
        command.cwd(cwd);
    }

    let child = pair
        .slave
        .spawn_command(command)
        .map_err(|error| format!("spawn failed: {error}"))?;
    drop(pair.slave);

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|error| format!("reader failed: {error}"))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|error| format!("writer failed: {error}"))?;

    let id = lane.id.clone();
    let app_handle = app.clone();
    if fallback {
        let notice = format!("\r\n{message}\r\n\r\n");
        let _ = app.emit(
            "terminal-output",
            TerminalOutput {
                id: id.clone(),
                data: notice.into_bytes(),
            },
        );
    }

    thread::spawn(move || {
        let mut buf = [0u8; 8192];
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let _ = app_handle.emit(
                        "terminal-output",
                        TerminalOutput {
                            id: id.clone(),
                            data: buf[..n].to_vec(),
                        },
                    );
                }
            }
        }
        let _ = app_handle.emit("terminal-exit", TerminalExit { id });
    });

    let state = app.state::<TerminalHub>();
    let mut sessions = state.sessions.lock().map_err(|_| {
        "terminal session lock was poisoned; restart Command Bridge and try again".to_string()
    })?;
    sessions.insert(
        lane.id.clone(),
        PtySession {
            master: pair.master,
            writer,
            child,
        },
    );

    Ok(LaneStatus {
        id: lane.id,
        title: lane.title,
        command: lane.command,
        args: lane.args,
        cwd: lane.cwd,
        available,
        fallback,
        message,
    })
}

#[tauri::command]
fn lanes_get() -> Result<Vec<LaneConfig>, String> {
    read_lanes()
}

#[tauri::command]
fn scratch_init() -> Result<PathsInfo, String> {
    ensure_layout()
}

#[tauri::command]
fn terminal_boot(app: tauri::AppHandle) -> Result<Vec<LaneStatus>, String> {
    let lanes = read_lanes()?;
    let mut statuses = Vec::with_capacity(lanes.len());
    for lane in lanes {
        statuses.push(spawn_terminal(&app, lane)?);
    }
    Ok(statuses)
}

#[tauri::command]
fn terminal_write(
    state: tauri::State<'_, TerminalHub>,
    id: String,
    data: String,
) -> Result<(), String> {
    let mut sessions = state
        .sessions
        .lock()
        .map_err(|_| "terminal session lock was poisoned".to_string())?;
    let session = sessions
        .get_mut(&id)
        .ok_or_else(|| format!("No terminal session named {id}."))?;
    session
        .writer
        .write_all(data.as_bytes())
        .map_err(|error| format!("terminal write failed: {error}"))?;
    session
        .writer
        .flush()
        .map_err(|error| format!("terminal flush failed: {error}"))
}

#[tauri::command]
fn terminal_resize(
    state: tauri::State<'_, TerminalHub>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let sessions = state
        .sessions
        .lock()
        .map_err(|_| "terminal session lock was poisoned".to_string())?;
    let session = sessions
        .get(&id)
        .ok_or_else(|| format!("No terminal session named {id}."))?;
    session
        .master
        .resize(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|error| format!("terminal resize failed: {error}"))
}

fn valid_scratch_name(name: &str) -> bool {
    !name.is_empty()
        && name.ends_with(".md")
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
}

fn modified_ms(path: &Path) -> u64 {
    path.metadata()
        .and_then(|metadata| metadata.modified())
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default()
}

#[tauri::command]
fn scratch_list() -> Result<Vec<ScratchFile>, String> {
    ensure_layout()?;
    let dir = scratchpad_dir()?;
    let mut files = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|error| format!("Could not read scratchpad: {error}"))?
    {
        let entry = entry.map_err(|error| format!("Could not read scratchpad entry: {error}"))?;
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if !valid_scratch_name(name) {
            continue;
        }
        let content = fs::read_to_string(&path).unwrap_or_default();
        files.push(ScratchFile {
            name: name.to_string(),
            content,
            modified_ms: modified_ms(&path),
        });
    }
    files.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(files)
}

#[tauri::command]
fn scratch_write(name: String, content: String) -> Result<(), String> {
    ensure_layout()?;
    if !valid_scratch_name(&name) {
        return Err("Scratchpad file names must be simple .md files.".to_string());
    }
    fs::write(scratchpad_dir()?.join(name), content)
        .map_err(|error| format!("Could not write scratchpad file: {error}"))
}

#[tauri::command]
fn relay_message(app: tauri::AppHandle, target: String, message: String) -> Result<(), String> {
    let target = target.trim().to_ascii_lowercase();
    let message = message.trim();
    if message.is_empty() {
        return Err("Relay message is empty.".to_string());
    }

    let lanes = read_lanes()?;
    let valid_target = target == "all" || lanes.iter().any(|lane| lane.id.eq_ignore_ascii_case(&target));
    if !valid_target {
        return Err(format!("{target} is not a lane in lanes.json."));
    }

    let board = scratchpad_dir()?.join("board.md");
    let line = format!("@{target} {message}\n");
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&board)
        .map_err(|error| format!("Could not open board.md: {error}"))?;
    file.write_all(line.as_bytes())
        .map_err(|error| format!("Could not append board.md: {error}"))?;

    let _ = app.emit(
        "relay-directive",
        RelayDirective {
            target,
            message: message.to_string(),
        },
    );
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .manage(TerminalHub::default())
        .setup(|app| {
            let _ = ensure_layout();
            let app_handle = app.handle().clone();
            app.listen("tauri://close-requested", move |_| {
                if let Ok(mut sessions) = app_handle.state::<TerminalHub>().sessions.lock() {
                    for (_, mut session) in sessions.drain() {
                        let _ = session.child.kill();
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            lanes_get,
            scratch_init,
            scratch_list,
            scratch_write,
            terminal_boot,
            terminal_write,
            terminal_resize,
            relay_message
        ])
        .run(tauri::generate_context!())
        .expect("error while running Command Bridge");
}
