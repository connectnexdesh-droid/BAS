# BAS Studio — Product Roadmap

**Roadmap date:** 2026-12-04  
**Product target:** A Windows-first Browser Automation Studio-style IDE for building, testing, running, compiling, protecting and distributing browser automation applications.

## 1. Product definition

BAS Studio is an automation development environment, not an anti-detect browser or an account-profile manager.

The product is organized around:
- Projects and reusable automation scripts.
- A visual scenario/action editor and browser recorder.
- Browser and HTTP execution engines.
- Variables, expressions, resources, functions and modules.
- Multithreaded execution, debugging, reporting and scheduling.
- Standalone Windows application compilation.
- Premium application branding, protection, customer licensing and updates.
- An AI development agent that can create, edit, test and explain projects.

### Explicitly out of scope: AdsPower-style functionality

Do not build or retain:
- A persistent multi-account browser-profile manager.
- A profile dashboard with profile CRUD, profile groups or profile synchronization.
- Proxy pools assigned to browser profiles.
- Sticky/round-robin/failover proxy rotation as a profile-management feature.
- An anti-detect identity/profile product or a fingerprint marketplace.

Basic HTTP/SOCKS proxy support remains part of the automation engine. It belongs in a workflow Browser Settings / Proxy action and can read proxy endpoints from a file, URL or other resource for each execution thread. Browser sessions are isolated per worker/thread; they are not user-managed AdsPower profiles.

FingerprintSwitcher is a separate Bablosoft ecosystem product, not a BAS Premium entitlement. It is not part of this product's core scope.

## 2. Free and Premium product model

The core automation authoring and execution engine should remain usable without a paid creator licence. The Premium tier should primarily unlock publishing and commercial distribution features, rather than paywalling basic browser automation.

| Free / Builder | Premium Creator |
|---|---|
| Visual scenario editor | White-label application name, icon and branding |
| Browser recorder and browser actions | Custom application web interface |
| Conditions, loops, functions and variables | Source/project protection |
| Browser and HTTP clients | Customer license manager |
| Resources, data tables and database tools | License expiry, device limits, extension and revocation |
| Multithreaded local execution | Customer update publishing |
| Debugger, logs and execution reports | Dev/test/release channels and rollback |
| Built-in modules and JavaScript actions | License management API and payment webhooks |
| Local scheduler | Branded standalone distribution / lightweight launcher |
| Standard standalone compilation | Premium support and optional developer/source licence |

AI Agent usage can have its own credit or subscription allowance, separate from the Creator licence. External email, SMS, CAPTCHA or other provider services may require the user's own API key or a separate provider fee.

## 3. Implementation status and scope correction

The current prototype already has an Electron/React desktop shell, a React Flow editor, workflow JSON persistence, local Playwright execution, a visible recorder, selector picking and named-tab actions.

Phase 0 has removed persistent browser-profile CRUD, per-profile proxy settings and proxy-pool assignment/rotation from the desktop app. Recording and workflow runs now use isolated temporary Chromium contexts. Basic per-thread proxy configuration will be reintroduced as a native workflow action/resource, not as a profile manager.

The current runner supports only a single sequential path and a small action set. It is not yet BAS feature parity. Branching, loops, resources, functions, multithreading, the HTTP client, database editor, scheduler, compiler, custom app interface, premium licensing and AI Agent are still roadmap work.

## 4. Phased roadmap

### Phase 0 — Product realignment and cleanup

**Status: Source cleanup implemented on a dedicated branch.**

- Removed persistent Browser Profiles UI, profile CRUD, profile registry and profile-specific browser directories.
- Removed per-profile proxy settings, proxy-pool UI, profile assignments and proxy rotation state.
- Removed profile IDs from recorder and automation execution contracts.
- Replaced persistent Chromium profile launches with isolated temporary BrowserContexts for recording and workflow execution.
- Preserved the browser recorder, selector picker and multi-tab workflow actions.
- Kept the runtime proxy adapter seam for future per-thread workflow proxy configuration.
- Removed obsolete encrypted profile/proxy storage modules.
- Updated README, architecture, workflow types and phase status documentation.
- Legacy local browser data is not automatically deleted.

**Verification still required:** run the Windows typecheck/build and manual recorder/workflow smoke tests before declaring Phase 0 fully verified.

### Phase 2F — Reliable execution runtime

**Status: In progress — core run controls implemented; recovery features remain.**

- [x] Start a workflow as an asynchronous execution session.
- [x] Live execution state events and run IDs.
- [x] Pause and resume at safe browser-action boundaries.
- [x] Stop/cancel after the current Playwright action settles.
- [x] Per-run ownership checks so one renderer window cannot control another window's execution.
- [x] Responsive, pause-aware Wait action.
- [x] Browser context cleanup after completion, failure or cancellation.
- [x] Step through the next action while paused; automatically pause again after that action.
- [ ] Run one action independently / restart from a selected step.
- [x] Per-action timeout configuration for navigation, selector and screenshot actions.
- [x] Bounded retries (maximum three) for selected idempotent actions on transient timeout/network failures.
- [x] Automatic retries disabled for clicks and tab-management actions to avoid duplicate side effects.
- [x] Workflow-wide deadline (0 disables; maximum 24 hours) with active browser-context cancellation.
- [x] Workflow-level and per-action Stop/Continue failure policies, with separate failed-action counts.
- [ ] Branch-based Try/Catch/Finally, custom recovery handlers and conditional failure routing.
- [ ] Browser crash detection and worker restart.
- [ ] Network interruption handling.
- [ ] Execution queue, persistent run history and emergency stop for all workers.

**Current stop semantics:** Playwright operations already in progress are allowed to settle (subject to their existing timeouts). Pause/stop are applied at the next safe action boundary; the browser context is then closed.

**Exit criteria:** an execution can be paused, resumed, cancelled and recovered without corrupting the project or leaving browser processes orphaned.

### Phase 2G — BAS-style Scenario Editor and Recorder

**Initial editor foundation implemented:** the ordered Scenario list is now the default view, with an optional Flow canvas.

- [x] Make the ordered Scenario/Action list the primary authoring view.
- [x] Keep an optional graph/flow view for users who prefer it.
- [x] Append actions from the Action Library; insert after the selected action when one is selected.
- [x] Record browser actions and insert them after the selected action in Scenario view.
- [x] Move actions up/down while preserving the execution sequence.
- [x] Duplicate and delete actions while protecting the required Start action.
- [x] Disable/enable individual actions; disabled actions are logged and skipped by the runtime.
- [x] Copy/paste individual actions inside the Scenario Editor.
- [x] Keyboard shortcuts: Ctrl+C, Ctrl+V, Ctrl+D, Delete/Backspace and Alt+Arrow Up/Down.
- [x] Multi-select actions with Shift+click ranges and Ctrl+click toggles.
- [x] Copy/paste, duplicate, delete and reorder selected action blocks.
- [x] Group adjacent actions by name and collapse/expand group sections.
- [x] Run a whole group or enable/disable all actions in a group.
- [x] Run the workflow from any selected action, skipping earlier actions while retaining the full workflow definition.
- [x] Run only the selected action without changing the saved scenario.
- [ ] Restart execution state from a selected action and preserve step history.
- [x] Add per-action comments and bookmarks, persisted with the workflow.
- [x] Search actions by name, action type or comment.
- Toolbox grouped by Browser, Logic, Variables, Resources, HTTP, Database, Email, Files and Modules.
- Function Manager and reusable function calls.
- Keep an optional graph/flow view for users who prefer it, but do not make an n8n-style graph the only editor.

**Exit criteria:** a user can record a task, edit its action sequence, run one step and save a reusable project.

### Phase 2H — Complete browser action library

**Initial navigation actions implemented:** Reload, Back, Forward and configurable page load-state waiting, in addition to the existing Open URL action.

- [x] Open URL, reload, back, forward and wait for DOMContentLoaded, Load or Network Idle.
- [x] Wait for navigation events initiated by Click, Press Key and Select Option actions; capture response URL/status or same-document navigation.
- [x] Add a standalone Wait for Navigation action for the next main-frame navigation, including externally initiated navigation.
- [x] Wait for an element to become visible, hidden, attached or detached.
- [x] Wait for a main-page URL glob pattern to match.
- [x] Click, double-click, right-click and hover.
- [x] Drag/drop between CSS-selected source and target elements.
- [x] Clear fields and press keyboard keys.
- [x] Scroll the page up, down, left or right by a configurable distance.
- Type text, clear fields, press keys and send special keys.
- Native mouse and keyboard input modes where supported.
- [x] Check checkbox/radio inputs and uncheck checkboxes.
- [x] Configurable pointer modes: locator auto-waiting or coordinate-based Playwright Mouse API for click, double-click, right-click, hover and drag/drop.
- [x] Configurable keyboard/text modes: page-focus or element-targeted key presses, Fill, sequential typing and Insert Text.
- [x] Frame-aware CSS element targeting inside a selected iframe for click, type, select, hover, clear and drag/drop.
- Tabs and windows.
- [x] Nested iframe chains using ordered CSS selectors, with validation and an eight-level safety limit.
- [x] Frame-aware visual selector picking inside the selected iframe chain.
- [x] File upload through a selected local file and CSS file-input selector.
- [x] Download triggered by a selected element and saved to a chosen destination.
- [x] Native Windows file-open and save dialogs exposed through a restricted preload bridge.
- [x] Handle JavaScript alert, confirm, prompt and beforeunload dialogs from Click actions.
- [x] Standalone per-tab dialog listeners for alert, confirm, prompt and beforeunload, with configurable responses and safe dismissal of unmatched dialogs.
- [x] Browser popup management through Wait for Popup, including capture of popups opened by a preceding action, named-tab registration and focus switching.
- Browser dialogs, alerts and confirmations.
- Screenshots and page/element screenshots.
- Cookies, local/session storage and browser settings.
- Extension loading and extension-popup interaction.
- Element visibility, enabled state, text and attribute checks.
- CSS, XPath, text, role, label and attribute selectors.
- Image/visual element queries and selector fallback.
- DevTools, page console and browser error inspection.

**Exit criteria:** common browser tasks can be built without writing custom code for every interaction.

### Phase 2I — Control flow, variables and expressions

- [x] Structured nested If / Else / End If blocks with expression-based conditions.
- [x] Structured Switch / Case / Default Case / End Switch blocks with exact type-aware matching and no implicit fall-through.
- [x] For, For Each and While loops with nested-loop support and a 10,000-iteration safety limit per loop.
- [x] Break and Continue target the innermost active loop.
- [x] Try / Catch / Finally blocks with nested error routing and optional String error variables.
- [x] Finally runs after success, caught errors, uncaught errors, and before Break / Continue exits an enclosing Try block.
- [x] Workflow-scoped typed variables (string, number, boolean) with initial values and validation.
- [x] Set Variable action with literal or expression-based assignment.
- [x] Safe expression parser for arithmetic, comparison and boolean operators; no eval or arbitrary JavaScript.
- [x] Dynamic interpolation in text fields and logs using `{{variableName}}` or `{{expression}}`.
- [x] Live variable watch panel for workflow-scoped values, updated by Set Variable, For, For Each and error handlers.
- [x] Visual condition builder for If and While blocks, with typed variable values and AND / OR composition.
- [x] General visual expression builder for workflow variables, typed literals, operators and all allowlisted helper functions across If, Switch, Case, For, For Each, While and Set Variable expressions.
- [x] Workflow scope (reset on each run) and session-global scope (shared by name across workflows until BAS Studio closes).
- [x] Variable groups in the editor and live watch panel; group names are presentation metadata only.
- [x] Allowlisted string, numeric, date, conversion and JSON-array helper functions in the safe expression language.
- [ ] Advanced object/path helpers, regular expressions, XPath helpers and Spintax.
- [ ] Regular expressions, XPath helpers and Spintax.
- [ ] Permissioned custom JavaScript execution with a documented runtime context.
- [x] Reusable pure expression functions with typed parameters, ordered local variables, typed return values and isolated local scopes.
- [x] Workflow functions can call other declared workflow functions; recursive calls are rejected and call depth is capped at 16.

**Exit criteria:** the workflow engine supports real branching, loops and reusable logic; it no longer rejects non-linear workflows.

### Phase 2J — Resources and data management

- Resource wizard and automatic user-input forms.
- Text, number, password/secret, URL and file resources.
- Lines From File, Files From Directory, CSV and JSON resources.
- Resource presets and per-project defaults.
- Random values and random string/tag generation.
- Resource selection, shuffling, line deletion/consumption and reuse rules.
- Per-thread resource assignment and safe sharing rules.
- Data tables, import/export and column mapping.
- Input validation and required-field handling.
- Secure secret storage for credentials and API keys.

**Exit criteria:** a compiled automation can ask its user for inputs and process datasets without hard-coded values.

### Phase 2K — Multithreaded browser and HTTP workers

- Configurable thread count with hardware-aware safety limits.
- Separate browser process/session per browser worker.
- Independent local variables and browser state per thread.
- Shared global variables with safe synchronization.
- Success Number and Fail Number stop conditions.
- Thread start/stop/restart and crash recovery.
- Browser and non-browser worker types.
- Per-thread resource distribution.
- Per-thread proxy action using proxy values from resources.
- Live browser previews and per-thread status.
- CPU, memory and worker utilization monitoring.
- Concurrency limits and back-pressure to protect the user's PC.

**Exit criteria:** one project can run independent browser and HTTP tasks concurrently, with predictable resource limits and per-thread reporting.

### Phase 2L — HTTP client and network tools

- GET, POST, PUT, PATCH, DELETE and custom methods.
- Headers, cookies, query parameters, URL encoding and request bodies.
- JSON, form and multipart requests.
- Authentication headers and secure API credentials.
- HTTP proxy support and resource-driven proxy selection.
- Status, headers, body and response-time outputs.
- JSON, XML, XPath, regex and text response parsing.
- Request timeout, retry and redirect controls.
- Network request inspector and domain/method/status filters.
- Cache capture and filtered traffic saving.
- Exportable request/response diagnostics.
- Concurrent HTTP jobs with independent limits.

**Exit criteria:** projects can combine browser actions with direct HTTP requests and parse their responses.

### Phase 2M — Database, files and parsing tools

- Built-in database and visual database editor.
- SQLite initially; extensible database connectors later.
- Query, insert, update, delete and transaction actions.
- CSV, JSON, XML and text file operations.
- Read/write, append, copy, move and delete files with permission checks.
- ZIP/archive utilities.
- HTML parsing, XPath and regex extraction.
- Image queries and QR-code read/create.
- Structured result tables and export.

**Exit criteria:** a project can collect browser/HTTP data, transform it, store it and export a report.

### Phase 2N — Built-in modules and extension system

- Email: mailbox search/read and sending through configured providers.
- SMS receiving through supported providers.
- TOTP authenticator and QR-code module.
- Human-assisted and approved-provider CAPTCHA integrations.
- Browser extension manager.
- Reusable JavaScript/Node.js modules.
- Optional native module interface for trusted C/C++ extensions.
- Custom action/module SDK.
- Module Manager, versioning and dependency management.
- npm package support with lockfiles and dependency scanning.
- Module documentation and automated module tests.
- Module library/marketplace.

**Exit criteria:** new capabilities can be added as reusable modules without changing the core runtime.

### Phase 3A — Debugger, tests and reports

- Breakpoints and step debugging.
- Run one action, run selection and run function.
- Variable watch and execution-state inspection.
- Browser preview and screenshot capture.
- Per-thread logs and error stack.
- Group repeated errors and filter/search logs.
- Reports for success, failure, duration and resource consumption.
- JSON-based project test suites.
- Offline tests with mocked browser/network responses.
- Online tests against real sites only after explicit user approval.
- Regression test runner after project/module changes.

**Exit criteria:** users can diagnose failures and safely change projects without relying only on manual testing.

### Phase 3B — Scheduler and standalone task manager

- One-time and recurring schedules.
- Daily, weekly and custom recurrence.
- Windows startup and background execution.
- Silent/headless execution mode.
- Standalone task manager that runs without opening the Studio editor.
- Multiple scheduled projects and task lists.
- Job history, retry and missed-run handling.
- Schedule import/export and timezone support.

**Exit criteria:** local automations can run on a schedule without a user keeping the editor open.

### Phase 3C — Standalone Windows compiler and runtime

- Compile project to a standalone Windows executable.
- Include the default generated user interface.
- Set application name, version and build metadata.
- Bundle or securely download the required runtime.
- Runtime/version caching to avoid duplicate browser downloads.
- Compressed and optimized startup for large projects.
- Cache modules and web assets; download only changed versions.
- Magic-link-style lightweight launcher as an optional distribution method.
- Installer/portable packaging, diagnostics and crash reporting.

**Exit criteria:** a customer can run a compiled automation without installing the Studio development environment.

### Phase 3D — Premium Creator: branding, protection and licensing

- Custom application name, icon and brand assets.
- Custom web interface editor with preview.
- HTML, CSS and JavaScript customization.
- npm package support for the custom interface.
- Automatic input forms from project resources.
- Interface API to call project functions and receive execution events.
- Source/project protection and signed packages.
- Customer accounts and license generation.
- License expiry, device limits, activation, extension and revocation.
- Online license manager and REST API.
- Payment gateway/webhook integration.
- Publish updates to all licensed customers.
- Development, testing and production release channels.
- Revision history, merge and rollback.
- Long-term support release channels.
- Optional team access and developer/source licence.

**Exit criteria:** a developer can create a branded automation product, issue customer licenses and deliver controlled updates.

### Phase 3E — AI Agent

- Create a project from plain-language instructions.
- Understand project actions, functions, resources, modules and data.
- Edit existing projects without rebuilding them from scratch.
- Generate browser actions and JavaScript when needed.
- Run the project in a real browser and inspect results.
- Analyze screenshots and suggest selectors.
- Diagnose failed steps and propose fixes.
- Refactor and optimize slow workflows.
- Generate and run offline tests automatically.
- Require approval before online tests or sensitive actions.
- Generate custom modules, tests and documentation.
- Work across multiple projects.
- Voice input and image/screenshot attachments as optional capabilities.
- MCP integration for supported external coding agents.

**Exit criteria:** the Agent can create, test, debug and explain a project while keeping the user in control of external actions.

### Phase 3F — Project collaboration and release management

- Project templates and sample workflows.
- Module/template library.
- Project import/export and version history.
- Development/test/production variants.
- Safe merge and rollback.
- Team invitations and project permissions.
- Review/approval before publishing.
- Audit history for project and release changes.

### Phase 4 — Hybrid execution (custom extension)

The desktop/local engine remains the first-class runtime. Hybrid execution is added after local execution is stable.

- Authenticated remote worker registration.
- Local/cloud execution target per run.
- Secure job dispatch and result transport.
- Worker health, concurrency and resource limits.
- Remote logs, screenshots and artifacts.
- Queue, retry and cancellation across workers.
- Usage metering and cloud execution limits.
- Tenant isolation and encrypted transport.
- Optional self-hosted worker deployment.

This is an additional product capability, not an AdsPower-style profile cloud.

### Phase 5 — Commercial hardening and release

- Signed Windows installer and signed updates.
- Secure auto-update and rollback.
- Encrypted secrets and credential vault.
- Authentication, authorization and audit events.
- License validation and billing reliability.
- Dependency and module security checks.
- Crash recovery and diagnostics.
- Performance and memory profiling.
- Automated Windows 10/11 regression tests.
- Documentation, onboarding and release channels.
- Security and privacy review.

## 5. Main application navigation

1. Projects
2. Scenario Editor
3. Browser Recorder / Manual Control
4. Browser Actions
5. HTTP Client
6. Resources
7. Variables & Expressions
8. Functions
9. Database
10. Modules
11. Debugger
12. Execution / Threads
13. Reports & Logs
14. Scheduler
15. Web Interface Builder
16. Compile & Publish
17. Customer Licenses (Premium)
18. Updates & Releases (Premium)
19. AI Agent
20. Settings

There is deliberately no Browser Profiles, Antidetect Profiles or Proxy Pools section.

## 6. Development rules

- Windows 10/11 is the primary desktop target.
- Keep the core local-first and use small, reviewable phases.
- Do not add dependencies without a concrete need.
- Do not run unnecessary CLI or CI jobs; run targeted typecheck/build/tests at phase gates.
- Preserve the current branch as a rollback point before cleanup.
- Keep Electron main-process security boundaries and typed IPC.
- Validate project files and module inputs before execution.
- Never expose stored credentials to the renderer or logs.
- Use per-thread isolation and bounded concurrency.
- Require approval for online tests and externally consequential actions.
- Add tests for every new action/runtime contract.
- Do not claim a feature is complete until it is implemented and verified on Windows.

## 7. Immediate next sequence

1. Phase 2F: build reliable execution control around project runs and worker threads.
2. Phase 2G: make the BAS-style Scenario Editor the primary workflow authoring experience.
3. Phase 2H–2N: complete browser, logic, resource, multithread, HTTP, database and module capabilities.
4. Phase 3A–3E: debugging, scheduler, compiler, Premium publishing and AI Agent.
5. Phase 4–5: hybrid workers and commercial hardening.

This roadmap supersedes the earlier AdsPower-influenced roadmap.
