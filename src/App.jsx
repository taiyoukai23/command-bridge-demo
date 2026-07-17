import { useEffect, useMemo, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import "./styles.css";

const tauri = window.__TAURI__ ?? null;
const invoke = tauri?.core?.invoke ?? null;
const listen = tauri?.event?.listen ?? null;

const decoder = new TextDecoder();

function decodeTerminalData(data) {
  if (typeof data === "string") return data;
  if (Array.isArray(data)) return decoder.decode(new Uint8Array(data));
  if (data instanceof Uint8Array) return decoder.decode(data);
  return "";
}

function commandLine(lane) {
  const args = lane.args?.length ? ` ${lane.args.join(" ")}` : "";
  return `${lane.command}${args}`;
}

export default function App() {
  const [lanes, setLanes] = useState([]);
  const [statuses, setStatuses] = useState({});
  const [paths, setPaths] = useState(null);
  const [scratchFiles, setScratchFiles] = useState([]);
  const [activeFile, setActiveFile] = useState("board.md");
  const [draft, setDraft] = useState("");
  const [relayTarget, setRelayTarget] = useState("all");
  const [relayMessage, setRelayMessage] = useState("");
  const [notice, setNotice] = useState(invoke ? "Starting Command Bridge..." : "Browser preview mode");
  const terminalRefs = useRef(new Map());
  const didInit = useRef(false);

  const activeScratchFile = useMemo(
    () => scratchFiles.find((file) => file.name === activeFile) ?? scratchFiles[0],
    [scratchFiles, activeFile],
  );

  useEffect(() => {
    if (activeScratchFile) {
      setActiveFile(activeScratchFile.name);
      setDraft(activeScratchFile.content);
    }
  }, [activeScratchFile?.name, activeScratchFile?.modifiedMs]);

  useEffect(() => {
    if (!invoke || !listen || didInit.current) return;
    didInit.current = true;
    let disposed = false;
    const unlisteners = [];

    async function refreshScratch() {
      const files = await invoke("scratch_list");
      if (!disposed) setScratchFiles(files);
    }

    async function boot() {
      try {
        const [pathsInfo, configuredLanes] = await Promise.all([invoke("scratch_init"), invoke("lanes_get")]);
        if (disposed) return;
        setPaths(pathsInfo);
        setLanes(configuredLanes);
        setRelayTarget(configuredLanes[0]?.id ?? "all");
        await refreshScratch();

        unlisteners.push(
          await listen("terminal-output", (event) => {
            const payload = event.payload;
            const entry = terminalRefs.current.get(payload.id);
            if (entry) entry.term.write(decodeTerminalData(payload.data));
          }),
        );
        unlisteners.push(
          await listen("terminal-exit", (event) => {
            const id = event.payload.id;
            setStatuses((current) => ({
              ...current,
              [id]: { ...(current[id] ?? {}), message: "Process exited.", exited: true },
            }));
          }),
        );
        unlisteners.push(
          await listen("relay-directive", (event) => {
            setNotice(`Relayed @${event.payload.target}: ${event.payload.message}`);
            refreshScratch().catch(() => {});
          }),
        );

        const bootStatuses = await invoke("terminal_boot");
        if (disposed) return;
        const next = {};
        for (const status of bootStatuses) next[status.id] = status;
        setStatuses(next);
        setNotice("Live panes attached.");
      } catch (error) {
        setNotice(String(error));
      }
    }

    boot();
    return () => {
      disposed = true;
      for (const unlisten of unlisteners) unlisten();
    };
  }, []);

  function registerTerminal(id, entry) {
    if (entry) terminalRefs.current.set(id, entry);
    else terminalRefs.current.delete(id);
  }

  function writeTerminal(id, data) {
    if (!invoke) return;
    invoke("terminal_write", { id, data }).catch((error) => setNotice(String(error)));
  }

  function resizeTerminal(id, cols, rows) {
    if (!invoke) return;
    invoke("terminal_resize", { id, cols, rows }).catch(() => {});
  }

  async function saveScratch() {
    if (!invoke || !activeFile) return;
    try {
      await invoke("scratch_write", { name: activeFile, content: draft });
      const files = await invoke("scratch_list");
      setScratchFiles(files);
      setNotice(`Saved ${activeFile}.`);
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function relay() {
    if (!invoke || !relayMessage.trim()) return;
    try {
      await invoke("relay_message", { target: relayTarget, message: relayMessage });
      setRelayMessage("");
      const files = await invoke("scratch_list");
      setScratchFiles(files);
    } catch (error) {
      setNotice(String(error));
    }
  }

  return (
    <main className="app-shell">
      <header className="top-bar">
        <div>
          <p className="eyebrow">Bring-your-own AI CLI</p>
          <h1>Command Bridge</h1>
        </div>
        <div className="path-stack">
          <span>{invoke ? "Desktop live" : "Desktop APIs unavailable"}</span>
          <code title={paths?.lanesPath}>{paths?.lanesPath ?? "~/.command-bridge/lanes.json"}</code>
        </div>
      </header>

      <section className="terminal-grid" aria-label="Configured command lanes">
        {lanes.map((lane) => (
          <TerminalPane
            key={lane.id}
            lane={lane}
            status={statuses[lane.id]}
            onData={writeTerminal}
            onResize={resizeTerminal}
            registerTerminal={registerTerminal}
          />
        ))}
        {lanes.length === 0 && (
          <div className="empty-state">
            <h2>No lanes loaded</h2>
            <p>{notice}</p>
          </div>
        )}
      </section>

      <aside className="board-panel" aria-label="Scratchpad board">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Filesystem board</p>
            <h2>Scratchpad</h2>
          </div>
          <button type="button" onClick={saveScratch} disabled={!invoke || !activeFile}>
            Save
          </button>
        </div>

        <div className="relay-row">
          <select value={relayTarget} onChange={(event) => setRelayTarget(event.target.value)}>
            <option value="all">all</option>
            {lanes.map((lane) => (
              <option key={lane.id} value={lane.id}>
                {lane.id} - {lane.title}
              </option>
            ))}
          </select>
          <input
            value={relayMessage}
            onChange={(event) => setRelayMessage(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") relay();
            }}
            placeholder="@lane message"
          />
          <button type="button" onClick={relay} disabled={!invoke || !relayMessage.trim()}>
            Relay
          </button>
        </div>

        <div className="scratch-layout">
          <nav className="file-list" aria-label="Scratchpad files">
            {scratchFiles.map((file) => (
              <button
                type="button"
                key={file.name}
                className={file.name === activeFile ? "active" : ""}
                onClick={() => {
                  setActiveFile(file.name);
                  setDraft(file.content);
                }}
              >
                {file.name}
              </button>
            ))}
          </nav>
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            spellCheck="false"
            aria-label={`${activeFile} content`}
          />
        </div>

        <footer className="status-line">
          <span>{notice}</span>
          <code title={paths?.scratchpadDir}>{paths?.scratchpadDir ?? "~/.command-bridge/scratchpad"}</code>
        </footer>
      </aside>
    </main>
  );
}

function TerminalPane({ lane, status, onData, onResize, registerTerminal }) {
  const containerRef = useRef(null);
  const title = status?.fallback ? `${lane.title} (shell fallback)` : lane.title;

  useEffect(() => {
    if (!containerRef.current) return undefined;
    const term = new Terminal({
      cursorBlink: true,
      fontFamily: '"Cascadia Mono", Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.15,
      theme: {
        background: "#0b0f14",
        foreground: "#d7e1ea",
        cursor: "#79ffe1",
        selectionBackground: "#2e4a5f",
      },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(containerRef.current);
    fitAddon.fit();
    term.write(`\x1b[36m${lane.title}\x1b[0m ${commandLine(lane)}\r\n`);
    const disposable = term.onData((data) => onData(lane.id, data));
    const observer = new ResizeObserver(() => {
      fitAddon.fit();
      onResize(lane.id, term.cols, term.rows);
    });
    observer.observe(containerRef.current);
    registerTerminal(lane.id, { term, fitAddon });

    return () => {
      observer.disconnect();
      disposable.dispose();
      registerTerminal(lane.id, null);
      term.dispose();
    };
  }, [lane.id]);

  return (
    <article className="terminal-pane">
      <header>
        <div>
          <h2>{title}</h2>
          <code>{lane.id}</code>
        </div>
        <span className={status?.fallback ? "badge warn" : "badge"}>{status?.fallback ? "fallback" : "configured"}</span>
      </header>
      <p className="command-label" title={commandLine(lane)}>
        {commandLine(lane)}
      </p>
      <div ref={containerRef} className="terminal-host" />
      {status?.message && <p className="pane-message">{status.message}</p>}
    </article>
  );
}
