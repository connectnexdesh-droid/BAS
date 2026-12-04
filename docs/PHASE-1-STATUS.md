# Phase 1 Status

## Included
- [x] Electron desktop shell
- [x] Secure preload bridge
- [x] React + React Flow workflow canvas
- [x] Action palette and node properties
- [x] Workflow JSON save/load
- [x] Workflow validation and topological ordering
- [x] Local Playwright Chromium runner
- [x] Execution log streaming
- [x] Cloud runtime adapter boundary

## Not included yet
- [ ] Browser recorder and selector picker
- [ ] Persistent browser profiles and multi-tab controls
- [ ] Proxy/session manager
- [ ] Conditions, loops, variables and data tables
- [ ] Parallel execution and retries
- [ ] Cloud worker and SaaS control plane
- [ ] User accounts, subscriptions, billing and licensing
- [ ] Signed installer and auto-update

## Manual acceptance test
1. Install dependencies and Playwright Chromium.
2. Start BAS Studio.
3. Add an Open URL node and configure a website.
4. Add a Click Element, Type Text, Wait, Screenshot, or Log node.
5. Connect Start to the intended actions.
6. Run the workflow and confirm Chromium opens and logs appear.
7. Save the workflow, restart the app, and load the saved JSON.
