# BAS Studio

BAS Studio is a Windows-first hybrid browser automation platform. It is being developed as a visual workflow builder with a runtime-neutral workflow format, local browser execution, and a future cloud-worker architecture.

## Current capabilities

- Electron desktop shell with context isolation and a restricted preload bridge
- React + TypeScript workflow editor using React Flow
- Action palette, node configuration inspector, and execution console
- Versioned workflow schema, validation, and deterministic sequential execution ordering
- Workflow JSON save/load using native Windows dialogs
- Local Chromium automation using Playwright
- Visible browser recorder for navigation, clicks, text fields and single-select controls
- In-browser selector picker with hover highlighting and one-click CSS selector capture
- Multi-tab recorder controls: create, focus and close tabs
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

Start, Open URL, Click Element, Type Text, Select Option, New Tab, Switch Tab, Close Tab, Wait, Screenshot, and Log.

Scope correction: persistent browser profiles, per-profile proxy settings and proxy pools were temporary AdsPower-influenced prototype features. They are not part of the target product and are scheduled for removal in Phase 0. Basic proxy support will remain as a workflow action/resource, with proxy values assigned per execution thread. See docs/ROADMAP.md for the corrected BAS-aligned product roadmap.

The recorder supports navigation, button/link clicks, text entry and single-select dropdowns. The selector picker highlights page elements and applies the selected CSS selector to the active node. The recorder tab strip can create, focus and close tabs; tab changes are captured as named workflow actions. Workflow runs can create, switch between and close named tabs. Captured steps are appended to the current workflow as editable nodes. The current workflow executor intentionally supports a single sequential path. Branching, merges, cycles, conditions, loops and parallel execution are rejected instead of being run in an ambiguous order.

## Hybrid execution model

- Local: Playwright-managed Chromium on the user's Windows PC, with a persistent BAS-managed profile.
- Cloud: an explicit adapter stub. A real cloud worker requires authenticated job dispatch, worker provisioning, tenant isolation, result transport, and usage metering.

## Product scope

BAS Studio is a project-centric browser automation IDE, not an antidetect browser or persistent profile manager. Browser state will be isolated per execution worker/thread. Basic proxy configuration will be part of the workflow and resource system. The full feature plan, including Premium Creator features, is documented in [docs/ROADMAP.md](docs/ROADMAP.md).

## Product roadmap

See [docs/ROADMAP.md](docs/ROADMAP.md) for the corrected BAS Free/Premium-aligned roadmap. The previous profile-manager and proxy-pool direction is deprecated and will be removed in Phase 0.

## Repository layout

    apps/desktop/             Electron + React desktop application
    packages/workflow-core/   Workflow schema, validation, ordering
    packages/browser-engine/  Local and cloud runtime adapters
    docs/                     Architecture and phase status

## Security and commercial readiness

The renderer has no direct Node.js access. Electron context isolation and a narrow preload API are enabled. Workflow data is validated in the main process. Phase 1/2A workflows cannot execute arbitrary JavaScript.

Before commercial release, BAS still needs a broader credential vault, signed installers, auto-update infrastructure, cloud worker isolation, authentication, authorization, audit logging, licensing, billing, observability, abuse controls, and a formal security review.
