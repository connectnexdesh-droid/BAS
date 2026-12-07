# BAS Studio Architecture

**Product direction:** Browser Automation Studio-style automation IDE for Windows 10/11. This is a project-centric automation development tool, not an antidetect browser or account-profile manager.

## Architecture layers

1. **Desktop Studio:** Electron main process, React + TypeScript UI and React Flow visual editor.
2. **Workflow core:** Versioned project format, action definitions, validation, serialization, expressions and flow-control semantics.
3. **Browser engine:** Playwright-based browser lifecycle and action execution.
4. **Automation services:** HTTP client, resources, variables, data processing, functions, modules, debugger and scheduler.
5. **Publishing services:** Standalone Windows compiler, custom interface, source protection and customer licensing.
6. **Hybrid worker service (later):** Authenticated local/cloud worker protocol, queue, metering and result transport.

## Desktop security boundary

- The Electron main process owns browser lifecycle, filesystem dialogs, workflow persistence and execution orchestration.
- Preload exposes a narrow typed API through `contextBridge`.
- The renderer has no direct Node.js or filesystem access.
- IPC inputs are validated in the main process.
- Secrets are not sent to the renderer or written to execution logs.
- Browser actions execute in isolated Playwright contexts.

## Project and workflow model

A project is a versioned, runtime-neutral definition containing metadata, action nodes, configuration, positions and directed edges. It does not store Electron, Chromium, BrowserContext or Page objects.

The current editor persists workflow JSON through native Windows dialogs. The current engine validates a single sequential path and deliberately rejects unsupported branching, merging, disconnected nodes and cycles until proper control-flow semantics are implemented.

The target editor is scenario/action-centric, with an optional graph view. Users will be able to record browser actions, reorder and edit them, run individual steps, create reusable functions and compose larger projects.

## Browser session lifecycle

- Browser recording launches a visible Chromium browser and a fresh, temporary BrowserContext.
- Workflow execution launches a separate Chromium process and a fresh BrowserContext.
- Browser contexts close when recording or execution ends; cookies and session state are not persisted as named account profiles.
- Tabs created during a recording or workflow are scoped to that session.
- Browser sessions are isolated per worker/thread when multithreading is introduced.
- Browser proxy settings will be supplied per workflow execution/thread through a validated action/resource, not a profile dashboard or proxy-pool manager.

## Current recorder

- A narrowly scoped binding sends validated navigation, click, text-entry and single-select actions to the desktop UI.
- The injected recorder derives CSS selectors from unique IDs, stable attributes and structural paths.
- Password, hidden, file, checkbox, radio, button, submit and one-time-code values are not captured as text.
- The selector picker highlights a page element and captures its selector; Escape cancels selection.
- Tab creation, focus changes and closes are normalized into named workflow actions.
- Captured actions remain editable in the workflow canvas.

## Current execution semantics

- Local Playwright execution is implemented.
- Cloud execution is an explicit adapter stub and returns a clear not-configured error.
- Supported actions: Start, Open URL, Click, Type Text, Select Option, New Tab, Switch Tab, Close Tab, Wait, Screenshot and Log.
- The current runner executes one validated sequential path.
- Pause and resume take effect at safe action boundaries; stop finishes the current Playwright action, then closes the session.
- Single-step resumes a paused workflow for exactly one complete action, then pauses again at the next safe boundary.
- Navigation, selector and screenshot actions support configurable 100–120,000 ms timeouts; automatic retries are limited to three attempts and only enabled for Open URL, Type Text, Select Option and Screenshot on transient timeout/network failures.
- Workflow deadlines are optional (0 disables them; maximum 24 hours). Deadline expiry closes the active Playwright context and returns a distinct timed-out result.
- Workflow-level and per-action failure policies support Stop or Continue after safe retries are exhausted; continued failures are logged and counted separately.
- Click and tab-management actions are deliberately not retried automatically to avoid duplicate side effects. Branch-based Try/Catch/Finally, custom recovery handlers, conditions, loops, variables and multithreading remain future work.

## Product scope exclusions

The product does not include:
- Persistent multi-account browser profile management.
- Browser profile groups, profile synchronization or profile-specific storage dashboards.
- Per-profile proxy settings or proxy-pool assignments.
- Sticky, round-robin or failover proxy rotation as a profile-management feature.
- Antidetect fingerprint controls or a fingerprint marketplace.

These features were introduced in an earlier prototype direction and have been removed. Legacy local application data is not automatically deleted.

## Roadmap

See [ROADMAP.md](ROADMAP.md) for the complete BAS Free/Premium feature plan, including:
- Execution control and scenario editor.
- Browser actions, selectors, flow control and expressions.
- Resources, data tables, HTTP client, database and modules.
- Multithreaded local execution, debugging, reporting and scheduling.
- Standalone EXE compilation and Premium Creator publishing.
- AI Agent and optional MCP integration.
- Hybrid cloud workers and commercial hardening.
