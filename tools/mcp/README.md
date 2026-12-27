# SnapCAD Agent Bridge (MCP Server)

MCP server that exposes SnapCAD commands as MCP tools via stdio and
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

The server prints a pairing URL to stderr. The generated URL always uses
port 5173:

```
http://localhost:5173/?agent=ws://127.0.0.1:8765&token=<token>
```

Open this URL in the SnapCAD PWA. The PWA connects to the bridge
and removes the params from the address bar. For `npm run preview`
(default port 4173), replace `5173` with `4173` in the URL first. For an
already open PWA, click "Agent" in the header and enter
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
    "snapcad": {
      "command": "node",
      "args": ["/path/to/snap-cad/tools/mcp/dist/index.js"]
    }
  }
}
```

### Mistral Vibe

For [Vibe](https://github.com/mistralai/mistral-vibe), add the server to the
project-local `.vibe/config.toml` (loaded only for trusted folders):

```toml
[[mcp_servers]]
name = "snapcad"
transport = "stdio"
command = "node"
args = ["/absolute/path/to/snap-cad/tools/mcp/dist/index.js"]
```

Use the absolute path to your `node` binary if `node` is not on Vibe's
`PATH` (e.g. an nvm installation).

## Pairing and security

`127.0.0.1` is the loopback interface of your own computer. Port 8766
belongs to the running SnapCAD Agent Bridge process; it is not an external
service and does not listen on the local network.

The HTTP endpoint returns the current pairing URL and token without
additional authentication. Any local process can query the same endpoint.
Together with the WebSocket Origin check, the token helps prevent
cross-site WebSocket hijacking from websites. It does not protect against
local malware or other local processes. Do not share pairing URLs or tokens.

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
- `add_layer`

### Edit

- `move_entities`, `copy_entities`, `rotate_entities`, `mirror_entities`
- `scale_entities`, `offset_entities`, `delete_entities`, `set_entity_layer`
- `linear_duplicate`, `polar_duplicate`

### Dimensions

- `add_dimension_linear`, `add_dimension_aligned`
- `add_dimension_radial`, `add_dimension_angular`
- `add_dimension_auto` — picks the dimension type from the entity
  (line → aligned, circle/arc → radial, two lines → angular)
- `set_dimension_text`, `set_dimension_tolerance`

### Export / Render

- `render_png` — render the canvas as PNG (MCP image content)

### Queries

- `list_entities`, `get_entity`, `get_bounds`, `get_anchors`
- `measure_distance`, `get_intersections`, `get_snap_points`
- `get_document_info`

### Validation

- `validate_document`

## Architecture

```
MCP Client  <--stdio/MCP-->  This server  <--WebSocket-->  SnapCAD PWA
```

The server:

1. Starts a WebSocket server on `localhost:8765`
2. Generates a token for this run
3. Prints a pairing URL to stderr
4. Exposes 40+ commands as MCP tools via stdio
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
