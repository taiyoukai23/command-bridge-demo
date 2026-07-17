# Tester Guide

This guide is for a Windows tester installing Command Bridge from a GitHub Release.

## Install

1. Download the `.msi` installer from the release.
2. Run the installer and start Command Bridge.
3. On first run, the app creates `~/.command-bridge/lanes.json` and `~/.command-bridge/scratchpad`.

## Point Lanes At Your CLIs

Open `~/.command-bridge/lanes.json` in a text editor.

Use the CLI commands installed on your own machine. The bridge itself has no API key setup.

```json
[
  { "id": "lane1", "title": "Claude", "command": "claude", "args": [], "cwd": "~" },
  { "id": "lane2", "title": "Codex", "command": "codex", "args": [], "cwd": "~" },
  { "id": "lane3", "title": "Gemini", "command": "gemini", "args": [], "cwd": "~" },
  { "id": "lane4", "title": "Ollama", "command": "ollama", "args": ["run", "llama3.2"], "cwd": "~" }
]
```

If a command is missing from `PATH`, that pane will show a friendly message and open a plain shell instead.

## What To Try

1. Type a command in the PowerShell pane, such as `pwd`.
2. Send a relay message to a lane from the Scratchpad panel.
3. Confirm `board.md` updates under `~/.command-bridge/scratchpad`.
4. Edit `lanes.json`, restart the app, and confirm pane titles and relay targets change.
5. Configure a local Ollama lane and try `ollama run llama3.2`.

## Working Looks Like

- The window opens without asking for API keys.
- Four panes appear from `lanes.json`.
- Missing AI CLIs fall back to a shell instead of crashing.
- Relay targets match the lane ids in `lanes.json`.
- Board messages are written to local Markdown files.

Report issues with the installer version, Windows version, lane config, expected behavior, actual behavior, and any visible error text.
