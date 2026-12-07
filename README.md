# BAS Studio

BAS Studio is a Windows-first browser automation development environment for recording, designing, debugging, executing and publishing reusable browser automation projects.

## Current capabilities

- Electron desktop shell with context isolation and a restricted preload bridge
- React + TypeScript workflow editor with an ordered Scenario view and optional React Flow view
- Scenario action list with append/insert-after-selection, reorder, copy/paste, duplicate, delete and enable/disable controls
- Multi-select with Shift+click ranges or Ctrl+click toggles; copy/paste, duplicate, delete and reorder action blocks
- Keyboard shortcuts: Ctrl+C/Ctrl+V, Ctrl+D, Delete and Alt+Arrow Up/Down
- Per-action comments and bookmarks, plus search by action name, type or comment
- Collapsible action groups with group-level run and enable/disable controls
- Action palette, node configuration inspector, and execution console
- Versioned workflow schema, validation, and deterministic sequential execution ordering
- Workflow-scoped typed variables (string, number, boolean) with a visual manager and Set Variable action
- Live variable watch panel that updates during execution and retains final values after completion
- Workflow-scoped variables reset on each run; session-global variables are shared by name across workflows until BAS Studio closes, with overlapping writes guarded
- Variable groups organize the editor and live watch panel without changing expression names
- Visual condition builder for If and While blocks, with typed variable comparisons and AND / OR composition
- General visual expression builder for workflow variables, typed literals, operators and built-in/user-defined function templates across control-flow, loop and Set Variable expressions
- Reusable pure workflow functions with typed parameters, ordered local variables, typed return values and isolated local scopes
- Structured, nested If / Else / End If and Switch / Case / Default Case / End Switch blocks in the Scenario Editor
- Bounded For, For Each and While loops with Break / Continue and nested-loop support
- Structured Try / Catch / Finally blocks with error-message variables and correct Finally execution during errors and loop exits
- Safe expression evaluator for arithmetic, comparisons and boolean logic; no eval or arbitrary JavaScript execution
- Allowlisted expression helpers for string, numeric, date, conversion and JSON-array operations, with a built-in reference in the action inspector
- Dynamic text interpolation in action fields and logs using `{{variableName}}` or `{{expression}}`; expressions also support safe helpers such as `upper(name)`, `round(price, 2)`, `formatDate(now(), 'YYYY-MM-DD')` and `jsonItem(itemsJson, 0)`
- Workflow JSON save/load using native Windows dialogs
- Local Chromium automation using Playwright
- Visible browser recorder for navigation, clicks, text fields and single-select controls
- In-browser selector picker with hover highlighting and one-click CSS selector capture
- Multi-tab recorder controls: create, focus and close tabs
- Execution controls: pause, resume, single-step, stop, run from a selected action and run one selected action
- Workflow-wide execution deadlines with browser-context cancellation
- Stop/continue failure policies at workflow and individual-action level
- Browser navigation actions: Open URL, Reload, Back, Forward, Wait for Load State, Wait for URL and standalone Wait for Navigation
- Popup handling: Wait for Popup captures a window opened by the active tab, including a popup created by the preceding action, assigns a workflow tab name and switches execution to it.
- Wait for Element with visible/hidden/attached/detached states
- Native file picker, file upload and download-to-path actions
- Optional navigation-aware Click, Press Key and Select Option actions, including response status logging
- Click can accept, dismiss or answer JavaScript alert/confirm/prompt dialogs for that click only.
- Listen for Dialog registers a persistent per-tab handler for alert, confirm, prompt or beforeunload dialogs; unmatched dialog types are dismissed to prevent browser blocking.
- Element interactions: Click, Double Click, Right Click, Hover, Clear Field, Check Checkbox / Radio, Uncheck Checkbox and Drag and Drop
- Frame-aware element selectors and visual selector picking inside a single or nested iframe; separate outer-to-inner CSS selectors with `||` (maximum eight levels).
- Keyboard and page input: Press Key and Scroll Page. Pointer actions support locator auto-waiting or coordinate-based Playwright Mouse API events; text input supports Fill, sequential keyboard typing and Insert Text, and Press Key can target page focus or a selected element.
- Per-action timeout controls and bounded retries for safe actions on transient timeout/network failures
- Workflow actions for named tabs: New Tab, Switch Tab and Close Tab
- Password, one-time-code and other sensitive credential fields are excluded from recording
- Cloud runtime adapter boundary (cloud workers are not enabled yet)

## Requirements

- Windows 10 or Windows 11 (64-bit)
- Node.js 20+
- npm 10+

## Run on Windows

Open PowerShell in the repository root:

    npm install
    npm run install:browser
    npm run dev

## Typecheck and build

    npm run typecheck
    npm run build

## Create a Windows installer

    npm run package:win

The NSIS installer is generated in apps/desktop/release.

## Supported workflow actions

Start, Open URL, Click Element, Type Text, Select Option, New Tab, Switch Tab, Close Tab, Wait, Screenshot, Set Variable, If, Else, End If, Switch, Case, Default Case, End Switch, For, For Each, While, End Loop, Break, Continue, Try, Catch, Finally, End Try, and Log.

Phase 0 product realignment: persistent browser profiles, profile CRUD, per-profile proxy settings and proxy pools have been removed from the application. Browser recording and workflow runs now use isolated, temporary Chromium sessions. Basic proxy configuration will return as a workflow action/resource in a later phase.

The recorder supports navigation, button/link clicks, text entry and single-select dropdowns. The selector picker highlights page elements and applies the selected CSS selector to the active node. The recorder tab strip can create, focus and close tabs; tab changes are captured as named workflow actions. Workflow runs can create, switch between and close named tabs. Captured steps are appended to the current workflow as editable nodes. The current workflow executor intentionally uses an ordered Scenario sequence. Typed workflow variables and a safe expression language are available, including structured If/Else, Switch/Case, bounded For/For Each/While loop blocks, and Try/Catch/Finally error handling. Graph-based branching and parallel execution remain unsupported.

## Hybrid execution model

- Local: Playwright-managed Chromium launched in an isolated temporary context for each recording or workflow run.
- Cloud: an explicit adapter stub. A real cloud worker requires authenticated job dispatch, worker provisioning, tenant isolation, result transport, and usage metering.

## Product scope

BAS Studio is a project-centric browser automation IDE, not an antidetect browser or persistent profile manager. Browser state will be isolated per execution worker/thread. Basic proxy configuration will be part of the workflow and resource system. The full feature plan, including Premium Creator features, is documented in [docs/ROADMAP.md](docs/ROADMAP.md).

## Legacy data migration

This cleanup does not automatically delete any browser data created by earlier prototype versions. Old application data is no longer loaded by BAS Studio; back up or remove it manually if desired.

## Product roadmap

See [docs/ROADMAP.md](docs/ROADMAP.md) for the BAS Free/Premium-aligned product roadmap and implementation sequence.

## Repository layout

    apps/desktop/             Electron + React desktop application
    packages/workflow-core/   Workflow schema, validation, ordering
    packages/browser-engine/  Local and cloud runtime adapters
    docs/                     Architecture and phase status

## Security and commercial readiness

The renderer has no direct Node.js access. Electron context isolation and a narrow preload API are enabled. Workflow data is validated in the main process. The expression engine exposes documented built-in helpers and explicitly defined pure workflow functions with typed parameters and isolated local scopes; it does not expose arbitrary JavaScript execution, eval, property access, function constructors or browser globals. Custom JavaScript remains a separately permissioned future capability.

Before commercial release, BAS still needs a broader credential vault, signed installers, auto-update infrastructure, cloud worker isolation, authentication, authorization, audit logging, licensing, billing, observability, abuse controls, and a formal security review.
