# Command Bridge

Command Bridge is a local-first Windows desktop command center for coordinating multiple terminal-based AI CLIs. The app does not require API keys. Each pane runs a command from `~/.command-bridge/lanes.json`, and each CLI uses whatever auth or local model setup the tester already owns.

## Screenshots

![Full Command Bridge window](docs/screenshots/01-bridge-full.png)
![Terminal panes](docs/screenshots/02-bridge-terminals.png)
![Scratchpad board](docs/screenshots/03-bridge-scratchpad.png)

## What It Does

- Opens configurable terminal panes from `~/.command-bridge/lanes.json`.
- Ships defaults for `claude`, `codex`, `gemini`, and `powershell`.
- Falls back to a plain shell when a configured command is not on `PATH`.
- Maintains a local filesystem board under `~/.command-bridge/scratchpad`.
- Relays `@<lane>` messages using lane ids from `lanes.json`.
- Builds Windows installers through GitHub Actions on tag push.

## Install From A Release

1. Open the GitHub Releases page for this repo.
2. Download the Windows `.msi` attached to the latest release.
3. Run the installer.
4. Start Command Bridge.
5. Edit `~/.command-bridge/lanes.json` if your CLI commands differ from the defaults.

## Configure Lanes

On first run, Command Bridge creates:

```json
[
  { "id": "lane1", "title": "Claude", "command": "claude", "args": [], "cwd": "~" },
  { "id": "lane2", "title": "Codex", "command": "codex", "args": [], "cwd": "~" },
  { "id": "lane3", "title": "Gemini", "command": "gemini", "args": [], "cwd": "~" },
  { "id": "lane4", "title": "PowerShell", "command": "powershell", "args": [], "cwd": "~" }
]
```

Any command works. Examples:

```json
[
  { "id": "lane1", "title": "Claude", "command": "claude", "args": [], "cwd": "~" },
  { "id": "lane2", "title": "Codex", "command": "codex", "args": [], "cwd": "~" },
  { "id": "lane3", "title": "Gemini", "command": "gemini", "args": [], "cwd": "~" },
  { "id": "lane4", "title": "Ollama", "command": "ollama", "args": ["run", "llama3.2"], "cwd": "~" }
]
```

You can also put a short command with arguments in `command`, such as `"ollama run llama3.2"`, when `args` is empty.

## Board Quickstart

Command Bridge keeps board files in `~/.command-bridge/scratchpad`.

- `board.md` is the shared message board.
- `README.md` is created there with the local protocol.
- Relay targets come from `lanes.json`.
- Write fictional or test content in public demos; do not paste private board history.

Example board lines:

```text
@lane1 Please review docs/TESTER_GUIDE.md.
@lane4 npm run build
STATUS demo local check passed
```

## Development

Install prerequisites:

- Node.js 20 or newer
- Rust stable
- Windows WebView2 runtime

Local checks:

```powershell
npm install
npm run build
cd src-tauri
cargo check
```

Do not run `cargo build --release` on a machine where another Command Bridge install is running. The release workflow builds installers on GitHub Actions when a tag is pushed.
