# Board Protocol

Command Bridge uses plain Markdown files under `~/.command-bridge/scratchpad`.

## Files

- `board.md`: shared messages and status lines.
- `README.md`: local protocol reference created on first run.
- Any other `*.md`: notes, checklists, or handoffs.

## Messages

Use lane ids from `~/.command-bridge/lanes.json`.

```text
@lane1 Summarize the failing test.
@lane2 Run cargo check.
@all Please report current status.
STATUS demo build verified
```

The app validates relay targets against `lanes.json`. Rename lanes freely, but keep ids short and stable.

## Privacy

The board is local to the current Windows user. Do not commit real `board.md`, `registry.md`, archives, private notes, tokens, or account-specific paths to this repo.
