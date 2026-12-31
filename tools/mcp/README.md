# ScattoCAD Agent Bridge (MCP Server)

MCP server that exposes ScattoCAD commands as MCP tools via stdio and
relays them to the running PWA over a WebSocket connection on localhost.

## Setup

```bash
cd tools/mcp
npm install
npm run build
```

## Usage

```bash
npm start
# or after build:
node dist/index.js
```

The server prints a pairing URL to stderr. By default it points at the
dev server on port 5173:

```
http://localhost:5173/?agent=ws://127.0.0.1:8765&token=<token>
```

Open this URL in the ScattoCAD PWA. The PWA connects to the bridge
and removes the params from the address bar. If the PWA is served elsewhere
(e.g. `npm run preview` on port 4173), override the origin:
`SCATTOCAD_AGENT_APP_URL=http://localhost:4173/ npm start`.
For an already open PWA, click "Agent" in the header and enter
`ws://127.0.0.1:8765` and the token manually.

The token rotates on every server start. While the server is running,
fetch a fresh pairing URL at any time:

```bash
curl -s http://127.0.0.1:8766/
```

Then configure your MCP client to run:

```json
{
  "mcpServers": {
    "scattocad": {
      "command": "node",
      "args": ["/path/to/scatto-cad/tools/mcp/dist/index.js"]
    }
  }
}
```

### Mistral Vibe

For [Vibe](https://github.com/mistralai/mistral-vibe), add the server to the
project-local `.vibe/config.toml` (loaded only for trusted folders):

```toml
[[mcp_servers]]
name = "scattocad"
transport = "stdio"
command = "node"
args = ["/absolute/path/to/scatto-cad/tools/mcp/dist/index.js"]
```

Use the absolute path to your `node` binary if `node` is not on Vibe's
`PATH` (e.g. an nvm installation).

## Pairing and security

`127.0.0.1` is the loopback interface of your own computer. Port 8766
belongs to the running ScattoCAD Agent Bridge process; it is not an external
service and does not listen on the local network.

The HTTP endpoint returns the current pairing URL and token only to
requests whose Host header names the loopback host (`127.0.0.1`,
`localhost` or `[::1]`); any other Host header gets a 403, so a
DNS-rebinding page cannot read the token. Any local process can still
query the endpoint with a loopback Host header. Together with the
WebSocket Origin check, the token helps prevent cross-site WebSocket
hijacking from websites. It does not protect against local malware or
other local processes. Do not share pairing URLs or tokens.

The PWA stores successful pairing credentials in `localStorage` for
reconnection. Disconnecting or an authentication rejection removes them.

## Available Tools

### Session

- `agent_begin_session` — Begin agent session (locks document)
- `agent_end_session` — End session (releases the lock directly)
- `agent_stop_session` — Stop session immediately

Agent commands apply directly to the drawing; the whole session is a
single undo step.

### Create

- `add_line`, `add_polyline`, `add_rectangle`, `add_circle`, `add_ellipse`, `add_arc`
  (`add_line` accepts `infiniteConstruction` — legacy infinite construction
  line marker)
- `add_polygon` — inscribed/circumscribed regular polygon
- `add_parallelogram` — three corners, fourth computed
- `add_midpoint_line` — line mirrored around a center point
- `add_parallel_line` — parallel offset of a source line
- `add_smart_wall` — double-line wall that resolves against existing walls
- `add_text` — single-line text annotation
- `create_hatch` — pattern or solid fill on closed boundaries
- `flooring_grid` — tile/panel grid inside a parent rectangle

### Edit

- `move_entities`, `copy_entities`, `rotate_entities`, `mirror_entities`
- `scale_entities`, `offset_entities`, `delete_entities`, `set_entity_layer`
- `set_entity_lock` — lock/unlock entities, dimensions, hatches, texts
- `linear_duplicate`, `polar_duplicate`, `divide_entities`
- `set_draw_order` — front/back/forward/backward for entities and dimensions
- `copy_properties` — eye dropper: style + layer from source to targets
- `edit_text`, `fill_hatch`
- `edit_hatch` — edit pattern/spacing/angle of an existing hatch
- `edit_entities` — Edit Objects: style, arrowheads and geometry in one
  atomic apply (angles in degrees)
- `trim_entity` — trim/relimit at a pick point (optional boundary cutters)
- `split_entity` — point split or split at boundary intersections
- `extend_entity` — extend to nearest boundary or a reference line
- `corner_trim` — corner from two lines
- `fillet_entities`, `chamfer_entities`, `chamfer_angular` — corner treatments
  as pick-point commands (rectangle dissolution, connector replacement included)
- `group_entities`, `ungroup_entities` — group/ungroup (UI Ctrl+G / Ctrl+Shift+G)

### Layers

- `add_layer`, `update_layer` — create/rename/restyle layers
- `delete_layer` — delete and reassign content (geometry layer protected)
- `set_active_layer`, `reorder_layer`

### Clipboard

- `copy_to_clipboard` — selection to `scattocad-clipboard` JSON envelope
  (read-only; referenced geometry travels with dimensions and hatches)
- `paste_entities` — paste an envelope centered on a world point (fresh ids,
  source-unit conversion, layer fallback like the UI Paste command)

### Document

- `set_units` — change document units (all lengths scale, real-world sizes stay)
- `set_drawing_settings` — merge drawing settings (grid, hit radius, dimension
  format, snap filter) and precision; validated like `serializeDocument`

### Dimensions

- `add_dimension_linear`, `add_dimension_aligned`
- `add_dimension_radial`, `add_dimension_angular`
- `add_dimension_auto` — picks the dimension type from the entity
  (line → aligned, circle/arc → radial, two lines → angular)
- `add_dimension_arc_length` — full-arc or sub-arc length on an arc
  (sub-arc via `startAngle`/`midAngle`/`endAngle`, absolute world angles in
  radians that must lie on the arc's sweep)
- `add_dimension_center_line` — center-line cross on a circle/arc
- `add_dimension_balloon` — labeled balloon frame on an anchor
- `add_dimension_perpendicular_baseline`, `add_dimension_perpendicular_chain` —
  perpendicular dimensions against a baseline line
- `set_dimension_text`, `set_dimension_tolerance`

Note: horizontal/vertical/oblique baseline, chain and ordinate workflows
produce `dimension_linear`/`dimension_aligned` entities and are covered by
`add_dimension_linear`/`add_dimension_aligned` with explicit anchors and
offsets — no separate tools needed.

### Export / Render

- `render_png` — render the canvas as PNG (MCP image content)

### Queries

- `list_entities`, `get_entity`, `get_bounds`, `get_anchors`
- `measure_distance`, `measure_area`, `get_intersections`, `get_snap_points`
- `get_document_info`

### Validation

- `validate_document`

## Architecture

```
MCP Client  <--stdio/MCP-->  This server  <--WebSocket-->  ScattoCAD PWA
```

The server:

1. Starts a WebSocket server on `localhost:8765`
2. Generates a token for this run
3. Prints a pairing URL to stderr
4. Exposes 76 commands as MCP tools via stdio
5. Relays tool calls to the PWA and returns results

## Protocol

WebSocket messages (version 1). The PWA completes pairing only after the
server confirms successful authentication with `ready`:

```json
// Ready (server → PWA, after successful authentication)
{ "version": 1, "type": "ready" }

// Request (server → PWA)
{ "version": 1, "id": "req-1", "method": "entity.addLine", "params": {...} }

// Response (PWA → server)
{ "version": 1, "id": "req-1", "result": {...} }
{ "version": 1, "id": "req-1", "error": { "code": "...", "message": "..." } }

// Event (PWA → server)
{ "version": 1, "type": "event", "event": { "type": "selectionChanged", ... } }
```
