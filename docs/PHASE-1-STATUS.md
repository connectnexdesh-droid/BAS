# BAS Studio Development Status

## Phase 1 — Desktop foundation
- [x] Electron desktop shell with context isolation
- [x] React + React Flow workflow canvas
- [x] Action palette and node properties
- [x] Workflow JSON save/load
- [x] Local Playwright execution
- [x] Execution log streaming
- [x] Cloud runtime adapter boundary

## Phase 2A — Persistent browser profiles
- [x] Profile registry in the Electron user-data directory
- [x] Create, list, select and delete browser profiles
- [x] Separate persistent Chromium user-data directory per profile
- [x] Persist cookies and browser session data between runs
- [x] Prevent concurrent runs using the same profile
- [x] Validate profile IDs in the main process; never accept renderer file paths
- [x] Reject branched, merged, cyclic and disconnected workflows until flow-control semantics are implemented

## Phase 2B — Next
- [ ] Browser recorder
- [ ] Selector picker
- [ ] Multi-tab controls
- [ ] Proxy and session manager
- [ ] Retry policies and execution cancellation

## Later phases
- [ ] Conditions, loops, variables, data tables and reusable subflows
- [ ] Permissioned JavaScript sandbox
- [ ] Cloud worker and SaaS control plane
- [ ] User accounts, subscriptions, billing and licensing
- [ ] Signed installer and auto-update

## Manual acceptance checks
1. Start BAS Studio and confirm the Default profile is listed.
2. Create two named profiles and verify both appear in the profile selector.
3. Run the same workflow with each profile; confirm Chromium opens with separate user-data directories.
4. Visit a test page that stores a harmless cookie/local-storage value, close the workflow and run it again using the same profile; verify the value persists.
5. Verify two simultaneous runs cannot use the same profile, while different profiles are allowed.
6. Delete a named profile and confirm it disappears from the list and its local browser data directory is removed.
7. Create a disconnected or branched workflow and verify the engine rejects it with a clear validation message.
