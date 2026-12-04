# BAS Studio Architecture

> **Product scope reset (2026-12-04):** This project targets a Browser Automation Studio-style automation IDE, not AdsPower. The current persistent profile manager, per-profile proxy settings and proxy-pool rotation are temporary prototype scaffolding scheduled for removal in Phase 0. Basic per-thread proxy configuration remains in scope as a workflow action/resource. See [ROADMAP.md](ROADMAP.md) for the authoritative feature plan.

## Layers
1. Studio UI: Electron + React desktop workflow editor.
2. Workflow core: versioned workflow schema, validation, serialization, and deterministic execution ordering.
3. Browser engine: runtime adapters. Local Playwright execution is implemented; cloud execution is reserved for a later worker service.

## Desktop security boundary
- Main process owns windows, profile registry, profile directories, filesystem dialogs, workflow persistence, and execution orchestration.
- Preload exposes a narrow typed API through contextBridge.
- Renderer has no direct Node.js or filesystem access.
- Playwright launches a separate Chromium process.

## Runtime-neutral workflow format
A workflow stores metadata, action nodes, positions, configuration, and directed edges. It does not store Electron or Playwright objects, so the same JSON can later be executed by a cloud worker.

## Legacy prototype: browser profile model (scheduled for removal in Phase 0)
- Profile metadata is stored in the Electron application user-data directory.
- Each profile ID maps to a BAS-managed Chromium user-data directory.
- The renderer can list, create, select and delete profiles through validated IPC methods; it never receives profile filesystem paths.
- The main process validates profile IDs against the registry and constructs paths itself, preventing renderer-supplied path traversal.
- Each profile is locked while a local workflow is running. A second run against the same profile is rejected; different profiles can run independently.
- Chromium is launched with the persistent-context API, so cookies, local storage and other browser session data survive workflow completion and app restarts.
- The Default profile cannot be deleted. Deleting a named profile removes its browser data.
- Profiles are not an encrypted credential vault. OS-level access controls and a dedicated credential vault are future hardening work.

## Browser recorder (Phase 2B)
- The main process launches a visible persistent Playwright Chromium context using the selected BAS profile.
- A narrowly scoped binding sends validated navigation, click, text-entry and single-select actions to the desktop UI.
- The injected recorder derives CSS selectors from unique IDs, stable attributes, and structural paths.
- The selector picker adds a temporary hover outline, captures one element on click, and applies its selector to the selected workflow node. Escape cancels picking.
- Password, hidden, file, checkbox, radio, and one-time-code values are not captured as text.
- Recorded steps are converted into ordinary workflow nodes; they remain editable and use the same validated sequential runner.
- The profile lock is shared with workflow execution so the same Chromium user-data directory is never opened by two BAS sessions simultaneously.

## Multi-tab management (Phase 2C)
- The recorder assigns stable per-session tab IDs for UI operations and workflow aliases (main, tab2, tab3, etc.) for serialized workflow steps.
- The renderer receives tab snapshots through a typed preload event; it never receives BrowserContext or Page objects.
- Tab creation, focus changes and closes are normalized into New Tab, Switch Tab and Close Tab workflow actions.
- The local runtime maintains a page registry, automatically registers popup tabs, and resolves named aliases for subsequent steps.
- Closing the final remaining tab is rejected so the active browser context remains usable.
- Tab IDs are ephemeral to a recording session; workflow definitions use stable tab names instead.

## Legacy prototype: per-profile proxy management (scheduled for removal in Phase 0)
- Proxy configuration is scoped to a validated BAS browser profile ID.
- HTTP, HTTPS and SOCKS5 proxy endpoints are validated in the Electron main process; renderer input is never used as a filesystem path or passed directly to Playwright.
- Proxy settings and credentials are serialized together, encrypted through Electron safeStorage, and written atomically to a separate application user-data file. On Windows, Electron uses the Windows DPAPI-backed secure storage provider.
- The renderer receives only non-secret settings and a hasCredentials flag. Saved usernames and passwords are never returned to the renderer; blank credential fields preserve existing values, and an explicit clear action removes them.
- Proxy settings are injected into Playwright persistent-context launch options for both the visible recorder and local workflow execution. Disabled profiles use a direct connection.
- The connection test uses a temporary headless Chromium process and a public HTTPS test page; it does not open or mutate the profile's persistent browser data.
- Deleting a profile also removes its proxy assignment. Proxy settings cannot be edited while that profile is reserved by a recorder or workflow.

## Legacy prototype: proxy pools and rotation (scheduled for removal in Phase 0)
- Proxy pools are stored in a separate encrypted application-data file using Electron safeStorage; proxy endpoint credentials remain in the main process and are never sent to the renderer.
- The pool manager enforces a maximum of 20 pools and 25 endpoints per pool, validates all endpoint input in the main process, and preserves saved credentials when an endpoint is edited without entering new credentials.
- A browser profile can be assigned one pool and a strategy: Sticky retains the selected endpoint, Round-robin advances on each new browser launch, and Failover retains the current endpoint until a health check marks it failed, then selects a known healthy endpoint (or an untested endpoint if no healthy result exists).
- Manual rotation changes the selected endpoint for the next browser launch. Running Chromium sessions are not hot-swapped; a session must be stopped and restarted to use the new endpoint.
- Health checks launch temporary headless Chromium instances in batches of three, test enabled endpoints against a public HTTPS test page, and persist status, response latency and a sanitized error message. Results are merged only when the endpoint configuration has not changed during the check.
- Pool changes and assignments are blocked while a profile using that pool is running. Deleting a pool unassigns profiles; deleting a profile removes its pool assignment.
- When a pool is assigned, it takes precedence over the profile's direct proxy setting. Unassigning restores the direct proxy behavior.

## Workflow execution semantics
The current engine supports a single sequential path from Start. It rejects branching, merges, disconnected nodes and cycles. This is deliberate: topological sorting alone can produce misleading execution order for a branched graph when conditions and branch semantics do not yet exist.

## Hybrid execution
The runner accepts local or cloud. Local is implemented. Cloud deliberately returns a clear not-configured error until a later phase implements authenticated job dispatch, worker provisioning, tenant isolation, and result transport.

## Previous implementation notes

The phase list below records the earlier prototype sequence only. It is superseded by [ROADMAP.md](ROADMAP.md), which is the current product roadmap.

## Previous roadmap (superseded)
- Phase 1: desktop shell, visual canvas, workflow JSON, local Playwright actions, execution logs.
- Phase 2A: persistent profiles, profile management, safe sequential workflow validation.
- Phase 2B: browser recorder and selector picker implemented.
- Phase 2C: multi-tab recorder controls and named-tab workflow actions implemented.
- Phase 2D: per-profile HTTP/HTTPS/SOCKS5 proxy configuration, connection testing and encrypted credential storage implemented.
- Phase 2E: encrypted proxy pools, health checks, per-profile assignment, sticky/round-robin/failover selection and manual next-launch rotation implemented.
- Phase 3: conditions, loops, variables, data tables, reusable subflows, permissioned JavaScript sandbox.
- Phase 4: API, PostgreSQL, authentication, Redis/BullMQ, cloud workers, concurrency and usage metering.
- Phase 5: credential vault, signed installer, auto-update, billing, licensing, observability, audit events and security review.
