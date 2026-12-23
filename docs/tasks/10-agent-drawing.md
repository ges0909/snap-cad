# Task: Agent Drawing (Coding Agent / LLM Chat creates drawings live)

> **Update — Direct Mode:** On user request the proposal mode was replaced
> by direct mode: agent commands apply immediately to the drawing, the
> session lock remains while a session runs, and the whole session is
> recorded once as a single undo step. Accept/Reject, the proposal
> rendering and the `agent_accept/reject/get_proposal` tools were removed.
> Sections below describe the original proposal-based design.

## Context & Goal

A coding agent or LLM chat must be able to create and edit drawings **live** in the running SnapCAD app, including **associative dimensions**. This task covers the technical implementation only (no prompt design, no model choice).

Decisions made:

- **Live is mandatory.** The running PWA owns the document. The agent sends commands, the app executes them.
- **Dimensions are mandatory.** Linear, aligned, radial and angular, associative (anchor references by entity ID), with text override, tolerances and precision.
- **Document lock from the first agent command until the proposal is decided.** All document edits by the user are blocked, **including Undo/Redo**, while a session runs and while a proposal is pending. Zoom, pan, selection, layer visibility, Accept, Reject and Stop stay available. One lock state, no references can break.
- **Proposal mode from the start.** The agent draws into a temporary proposal; the user accepts (objects move to their target layers) or rejects it. The agent may snap to proposal objects; the user cannot (no user editing during review).
- **No fixed agent layer.** Objects keep their functional layers. Provenance is a separate optional field.

---

## Architecture

```text
Agent / MCP client  <--stdio/MCP-->  Bridge server (Node, localhost)  <--WebSocket-->  PWA
```

- `src/core/commands/` (new, pure TS): headless command layer. UI and agent call the same functions. No DOM, no host globals (`architecture.test.ts`). Commands follow the existing style of `core/entities` and `core/storage` (for example `convertDocumentUnits`): pure functions `(document, params) → {document, result}`, built on the existing core modules (`entities/duplicate`, `tools/trim`, `entities/dimensions/{build,anchors,resolve}`, `entities/dimensionAuto`, `entities/integrity`, `entities/selection`, `entities/zorder`, `layers/LayerManager`, `math` formulas and units).
- `src/core/commands/AgentPort.ts` (new): interface the UI uses to talk to an agent (connect state, incoming command requests, results). Lives in `core` like `FileStorageProvider`.
- `src/adapters/AgentBridge.ts` (new): WebSocket implementation of that interface in the PWA. Import rules (`architecture.test.ts`): `ui` may import only `adapters/UserPreferences`, and only `main.ts` creates concrete adapters. So `main.ts` creates `AgentBridge` and passes it to `App.svelte` as the interface type, like `BrowserStorage`. Extend the architecture test only for the new `core/commands` module; no new exception for `ui`.
- `tools/mcp/` (new, Node): MCP server that exposes the commands as tools and relays them to the PWA. Runs `core/commands` itself only for schema validation.
- `src/ui/`: connection status, session banner, proposal accept/reject controls. All text via `t(...)` in `en` and `de`; new terms in `docs/GLOSSARY.md`.

---

## Phase 1: Command Layer (`src/core/commands/`)

State after the architecture reorganisation (`docs/tasks/9-architecture-review-and-reorg.md`): the geometry operations already live in `core` (see the module list above). `App.svelte` (about 4,300 lines) still owns the document state (`drawing`, `recordChange`, `applyDocument`, `commit*`, `applyOperation`, `updateLayer`, `updateDocumentUnits`, …), and `DocumentHistory` stores serialized snapshots. Audit these functions first and extract the document-changing parts into `core/commands/`, so the UI uses the same code. Do not duplicate logic; move it and keep the E2E characterization tests (`tests/e2e/characterization.spec.ts`) green after each step.

1. **Create:** `addLine`, `addPolyline`, `addRectangle`, `addCircle`, `addArc`, `addLayer`. Note: `LayerManager` today has no `addLayer` function (only `createDefaultLayer`, `removeLayer`, `reassignToLayer`, `reorderLayer`); layer creation logic is new.
2. **Edit:** `move`, `copy`, `rotate`, `mirror`, `scale`, `offset`, `trim`, `linearDuplicate`, `polarDuplicate`, `delete`, `setLayer`.
3. **Dimensions:** `addDimensionLinear`, `addDimensionAligned`, `addDimensionRadial`, `addDimensionAngular`, `addDimensionAuto`, `setDimensionText`, `setDimensionTolerance`. References are `{entityId, anchor}`.
4. **Queries:** `listEntities` (filter by layer/type), `getEntity`, `getBounds`, `getAnchors(entityId)`, `measure`, `intersections`, `snapPoints`, `getDocumentInfo` (units, layers, revision). Note: `SnapCadDocument` has no `revision` field today — decide whether revision is persisted in `.snap` files or tracked only in the session/bridge layer.
5. **Validation:** `validate` reports open contours, duplicates, dangling dimension references, undimensioned contours, entities on locked/hidden layers. Note: this is largely new logic — `core/entities/integrity.ts` today only has `hatchesWithBoundaries` and `dimensionsWithTargets`.
6. **Rules:**
   - Inputs use the HUD parsers (formulas, unit suffixes) and are converted to document units.
   - Every command returns created/changed IDs and the new document revision.
   - Errors are machine readable: `{code, message, entityId?}`.
   - A batch is atomic: any error leaves the document unchanged.
   - Each request carries a request ID; a repeated ID does not create duplicates.
   - Limits: maximum entities per call, numeric range checks, finite numbers only.
   - Locked layers and `visible: false` follow the existing layer rules.
7. Each command has a typed input schema, from which the MCP tool definitions are generated.

## Phase 2: Session Lock

- `beginAgentSession` / `endAgentSession` (pair) with timeout on silence or connection loss. The session ends then, but the lock stays while a proposal exists.
- Lock states: `idle` → `agent running` → `proposal pending` → `idle` (on Accept or Reject). Without any proposal content, the end of a session releases the lock directly.
- While locked, block: drawing and editing tools, Undo/Redo, Cut/Paste, units change, New/Open, layer edits, grips, nudge. Keep: zoom, pan, selection, layer visibility, Stop, Accept, Reject.
- Stop ends the session at once; the proposal remains for review.
- Apply agent results through the shared `applyDocument` path (it already resets selection, transient tool/HUD/pointer state, overlay and assistant). Do not add a second reset path.
- History: `DocumentHistory` records the serialized state before a change. A whole agent session and an Accept each call `record` once, so each is one undo step. Rejected proposals and queries record nothing. The lock must also guard `recordChange`, `undo` and `redo`.
- Banner "agent is working" with Stop button. Tool rail visibly disabled.

## Phase 3: Proposal Mode

- Agent commands write to a proposal (a set of entities and dimensions tagged with a `proposalId`), not to the final document structure.
- Render: proposal in `SceneCanvas` with distinct style (for example translucent) on top of the real objects. The agent can snap to and reference proposal objects (`SnapEngine` gets them as extra candidates for agent commands only — note: `SnapEngine.snap()` currently accepts only document entities, so an `extraEntities` parameter or separate method is needed). The user's own snapping ignores them. Proposal objects cannot be selected or edited by the user.
- Proposal objects keep their intended target layer as a property. Layers that the proposal needs are created only on accept.
- **Accept:** converts the proposal into normal entities on their target layers as **one undo step**. **Reject:** discards it, no undo step.
- Schema: optional field `provenance` (for example `"agent"`; named `provenance` rather than `origin` because rectangles already use `origin` for their geometric corner) and optional `batchId` on entities and dimensions (new fields on `BaseEntityData` in `DocumentSchema.ts`, inherited by all entity and dimension types). Old `.snap` files stay valid (serialization preserves unknown fields). DXF ignores the fields. Menu action "Select last agent batch".
- Undo/Redo stays blocked while a session runs and while a proposal is pending; the user must accept or reject first.

## Phase 4: Bridge (live)

- WebSocket on `localhost` only. Pairing: the MCP server creates a token per server run and prints a URL (`…/?agent=ws://localhost:PORT&token=…`); the PWA reads it, connects and removes it from the address bar. Token entry in the UI is the fallback for an already open PWA. Origin check, no remote binding, CSP `connect-src` for localhost.
- Protocol: versioned messages `{version, id, method, params}` / `{id, result | error}`, plus events from the app (`selectionChanged`, `sessionStopped`, `proposalAccepted`, `proposalRejected`).
- Document revision counter in every result. The lock removes user edit conflicts; the revision guards reconnects.
- Reconnect and request-ID replay without duplicates.
- Fallback without PWA (file mode: open/save `.snap` headless) is out of scope unless trivial.

## Phase 5: Feedback for the Model

All optional; text queries are the default.

- Text: `listEntities`, `getDocumentInfo` (entity count per layer, bounds, units), `validate` as in Phase 1.
- `exportSvg({region?, withIds?, includeProposal?})`: uses the existing exporter in `core/storage`; `withIds` adds `data-id` and layer groups; size limit. Works without the PWA.
- `renderPng({region?, size?})`: rendered in the PWA from the canvas (same themes and dimension rendering), returned as MCP image content. For models that accept images. Needs the running PWA.

---

## Tests

- Unit tests for every command, atomic batches, request-ID idempotency, parser reuse, dimension anchors and errors.
- Lock tests: blocked actions, Undo/Redo blocked, timeout release, transient state reset.
- Proposal tests: accept = one undo step, reject = no change, old files load.
- Protocol test between bridge and app adapter.
- Playwright E2E: agent connects, draws a part with dimensions, user accepts, result saved and reloaded.
- `src/architecture.test.ts` stays green (no host globals in `core/`).
- Locale tests (`en`/`de` keys, `glossary.test.ts`).

## Checks

`npm run check`, `npm run format:check`, `npm test -- --run`, `npm run test:e2e`, `npm run build`.

## Open Points

- **Revision counter storage**: Should `revision` be persisted in `.snap` files (schema change) or tracked only in the session/bridge layer (not persisted)? Decide before Phase 1.
- Possible later extension: unlock user drawing and snapping during review (needs reference repair on Accept).
