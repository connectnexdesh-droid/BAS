# BAS Studio Architecture

## Layers
1. Studio UI: Electron + React desktop workflow editor.
2. Workflow core: versioned workflow schema, validation, serialization, and execution ordering.
3. Browser engine: runtime adapters. Local Playwright execution is implemented in Phase 1; cloud execution is reserved for a later worker service.

## Desktop security boundary
- Main process owns windows, filesystem dialogs, workflow persistence, and execution orchestration.
- Preload exposes a narrow typed API through contextBridge.
- Renderer has no direct Node.js or filesystem access.
- Playwright launches a separate Chromium process.

## Runtime-neutral workflow format
A workflow stores metadata, action nodes, positions, configuration, and directed edges. It does not store Electron or Playwright objects, so the same JSON can later be executed by a cloud worker.

## Hybrid execution
The runner accepts local or cloud. Local is implemented. Cloud deliberately returns a clear not-configured error until Phase 2 implements authenticated job dispatch, worker provisioning, tenant isolation, and result transport.

## Roadmap
- Phase 1: desktop shell, visual canvas, workflow JSON, local Playwright actions, execution logs.
- Phase 2: recorder, selector picker, persistent profiles, multi-tab, proxy/session management, retries and cancellation.
- Phase 3: conditions, loops, variables, data tables, reusable subflows, permissioned JavaScript sandbox.
- Phase 4: API, PostgreSQL, authentication, Redis/BullMQ, cloud workers, concurrency and usage metering.
- Phase 5: credential vault, signed installer, auto-update, billing, licensing, observability, audit events and security review.
