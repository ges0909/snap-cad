# SnapCAD Agent Bridge (MCP Server)

MCP server that exposes SnapCAD commands as tools and relays them to the
running PWA over a WebSocket connection on localhost.

## Setup

```bash
cd tools/mcp
npm install
npm run build
```

## Usage

```bash
npm start
```

The server prints a pairing URL:

```
http://localhost:5173/?agent=ws://localhost:8765&token=<token>
```

Open this URL in the SnapCAD PWA. The PWA will connect to the bridge
and remove the params from the address bar.

## Architecture

```
MCP Client  <--stdio/MCP-->  This server  <--WebSocket-->  SnapCAD PWA
```

The server:
1. Starts a WebSocket server on `localhost:8765`
2. Generates a token for this run
3. Prints a pairing URL
4. Relays commands from MCP tools to the PWA
5. Relays results back to the MCP client

## Protocol

Messages are JSON with version 1:

```json
{ "version": 1, "id": "req-1", "method": "entity.addLine", "params": {...} }
{ "version": 1, "id": "req-1", "result": {...} }
{ "version": 1, "id": "req-1", "error": { "code": "...", "message": "..." } }
```

Events from the PWA:

```json
{ "version": 1, "type": "event", "event": { "type": "selectionChanged", ... } }
```
