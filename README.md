# BAS Studio

BAS Studio is a Windows-first hybrid browser automation platform. It is being developed as a visual workflow builder with a runtime-neutral workflow format, local browser execution, and a cloud-worker architecture.

## Phase 1 foundation

- Electron desktop shell with context isolation and a restricted preload bridge
- React + TypeScript workflow editor using React Flow
- Action palette, node configuration inspector, and execution console
- Versioned workflow schema, validation, and topological execution ordering
- Workflow JSON save/load using native Windows dialogs
- Local Chromium automation using Playwright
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

## Supported Phase 1 actions

Start, Open URL, Click Element, Type Text, Wait, Screenshot, and Log.

Actions run in topological order. Cycles, conditions, loops, parallel execution, persistent profiles, proxy configuration, and browser recording are not implemented in this phase.

## Hybrid execution model

- Local: implemented with Playwright-managed Chromium on the user's Windows PC.
- Cloud: an explicit adapter stub. A real cloud worker requires authenticated job dispatch, isolation, worker provisioning, result transport, and usage metering.

## Repository layout

    apps/desktop/             Electron + React desktop application
    packages/workflow-core/   Workflow schema, validation, ordering
    packages/browser-engine/  Local and cloud runtime adapters
    docs/                     Architecture and phase status

## Security and commercial readiness

The renderer has no direct Node.js access. Electron context isolation and a narrow preload API are enabled. Phase 1 workflows cannot execute arbitrary JavaScript.

Before commercial release, BAS needs secure credential storage, signed installers, auto-update infrastructure, cloud worker isolation, authentication, authorization, audit logging, licensing, billing, observability, abuse controls, and a formal security review.
