# BAS Studio

BAS Studio is a Windows-first hybrid browser automation platform. It is being developed as a visual workflow builder with a runtime-neutral workflow format, local browser execution, and a future cloud-worker architecture.

## Current capabilities

- Electron desktop shell with context isolation and a restricted preload bridge
- React + TypeScript workflow editor using React Flow
- Action palette, node configuration inspector, and execution console
- Versioned workflow schema, validation, and deterministic sequential execution ordering
- Workflow JSON save/load using native Windows dialogs
- Local Chromium automation using Playwright
- Persistent browser profiles with separate cookies, local storage, cache and session data
- Profile creation, selection and deletion from the desktop UI
- Visible browser recorder for navigation, clicks, text fields and single-select controls
- In-browser selector picker with hover highlighting and one-click CSS selector capture
- Multi-tab recorder controls: create, focus and close tabs
- Per-profile HTTP, HTTPS and SOCKS5 proxy configuration
- Proxy connection testing and bypass rules
- Proxy credentials encrypted with the operating system secure-storage service
- Encrypted proxy pools with per-profile sticky, round-robin and failover rotation
- Proxy health checks, manual next-session rotation and failed-endpoint exclusion
- Workflow actions for named tabs: New Tab, Switch Tab and Close Tab
- Password, one-time-code and other sensitive credential fields are excluded from recording
- One active workflow per profile to avoid Chromium user-data directory conflicts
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

Start, Open URL, Click Element, Type Text, Select Option, New Tab, Switch Tab, Close Tab, Wait, Screenshot, and Log.

Phase 2A adds persistent local browser profiles. Phase 2B adds a visible Chromium recorder and selector picker. Phase 2C adds live tab management and named-tab workflow actions. Phase 2D adds per-profile proxy settings, connection testing and encrypted credential storage. Phase 2E adds encrypted proxy pools, health checks, profile assignments and sticky, round-robin or failover selection at each new browser launch. Each profile has its own Chromium user-data directory. A profile can execute one workflow at a time; select a different profile to run another local workflow concurrently.

The recorder supports navigation, button/link clicks, text entry and single-select dropdowns. The selector picker highlights page elements and applies the selected CSS selector to the active node. The recorder tab strip can create, focus and close tabs; tab changes are captured as named workflow actions. Workflow runs can create, switch between and close named tabs. Captured steps are appended to the current workflow as editable nodes. The current workflow executor intentionally supports a single sequential path. Branching, merges, cycles, conditions, loops and parallel execution are rejected instead of being run in an ambiguous order.

## Hybrid execution model

- Local: Playwright-managed Chromium on the user's Windows PC, with a persistent BAS-managed profile.
- Cloud: an explicit adapter stub. A real cloud worker requires authenticated job dispatch, worker provisioning, tenant isolation, result transport, and usage metering.

## Local profile data

Profile metadata and browser data are stored under the Electron application user-data directory in the browser-profiles folder. Direct proxy settings and proxy pools are stored in separate encrypted files using Electron safeStorage (Windows DPAPI on Windows); saved credentials are never returned to the renderer. Proxy-pool assignments override direct profile proxy settings until the pool is unassigned. The Default profile cannot be deleted. Deleting another profile permanently removes its local browser data and proxy assignment. This is scoped proxy credential storage, not a general-purpose password manager.

## Repository layout

    apps/desktop/             Electron + React desktop application
    packages/workflow-core/   Workflow schema, validation, ordering
    packages/browser-engine/  Local and cloud runtime adapters
    docs/                     Architecture and phase status

## Security and commercial readiness

The renderer has no direct Node.js access. Electron context isolation and a narrow preload API are enabled. Workflow data is validated in the main process. Phase 1/2A workflows cannot execute arbitrary JavaScript.

Before commercial release, BAS still needs a broader credential vault, signed installers, auto-update infrastructure, cloud worker isolation, authentication, authorization, audit logging, licensing, billing, observability, abuse controls, and a formal security review.
