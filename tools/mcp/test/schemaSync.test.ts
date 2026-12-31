import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LINE_STYLES } from '../../../src/core/storage/DocumentSchema.js';
import { TOOLS } from '../src/tools.js';

// The MCP package cannot import the PWA's core in production code (separate
// package with its own tsconfig rootDir — such an import fails tsc), so the
// line-style enum is duplicated in tools.ts. This test makes drift loud:
// adding a style to core LINE_STYLES without updating the MCP schema fails
// here instead of silently rejecting valid styles.
//
// Run from tools/mcp:  npm test
test('layer.add lineStyle enum matches core LINE_STYLES', () => {
  const layerAdd = TOOLS.find((tool) => tool.method === 'layer.add');
  assert.ok(layerAdd, 'layer.add tool definition missing');
  const lineStyle = (layerAdd.inputSchema.properties as Record<string, any>)
    .lineStyle;
  assert.ok(lineStyle?.enum, 'layer.add lineStyle enum missing');
  assert.deepEqual([...lineStyle.enum].sort(), [...LINE_STYLES].sort());
});

test('entity.addEllipse tool schema exposes the native ellipse fields', () => {
  const ellipse = TOOLS.find((tool) => tool.method === 'entity.addEllipse');
  assert.ok(ellipse, 'entity.addEllipse tool definition missing');
  assert.equal(ellipse.name, 'add_ellipse');
  assert.deepEqual(ellipse.inputSchema.required, [
    'center',
    'radiusX',
    'radiusY',
  ]);
  assert.deepEqual(Object.keys(ellipse.inputSchema.properties).sort(), [
    'center',
    'layerId',
    'radiusX',
    'radiusY',
    'rotation',
  ]);
});

test('entity delete and layer schemas expose hatchIds', () => {
  for (const method of ['entity.delete', 'entity.setLayer']) {
    const tool = TOOLS.find((candidate) => candidate.method === method);
    assert.ok(tool, `${method} tool definition missing`);
    const hatchIds = (tool.inputSchema.properties as Record<string, any>)
      .hatchIds;
    assert.equal(hatchIds?.type, 'array', `${method} hatchIds type`);
    assert.deepEqual(
      hatchIds?.items,
      { type: 'string' },
      `${method} hatchIds items`,
    );
  }
});
