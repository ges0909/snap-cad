import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LINE_STYLES,
  ENTITY_TYPES,
} from '../../../src/core/storage/DocumentSchema.js';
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

test('list_entities type enum matches core ENTITY_TYPES', () => {
  const listEntities = TOOLS.find(
    (tool) => tool.method === 'query.listEntities',
  );
  assert.ok(listEntities, 'query.listEntities tool definition missing');
  const type = (listEntities.inputSchema.properties as Record<string, any>)
    .type;
  assert.ok(type?.enum, 'list_entities type enum missing');
  assert.deepEqual([...type.enum].sort(), [...ENTITY_TYPES].sort());
});

test('entity addEllipse tool schema exposes the native ellipse fields', () => {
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

test('annotation and tool commands expose their MCP tool definitions', () => {
  const expected: Record<string, string> = {
    set_entity_lock: 'entity.setLock',
    add_text: 'text.add',
    edit_text: 'text.edit',
    create_hatch: 'hatch.create',
    fill_hatch: 'hatch.fill',
    divide_entities: 'entity.divide',
    flooring_grid: 'entity.flooringGrid',
    measure_area: 'query.areaPerimeter',
    set_draw_order: 'entity.drawOrder',
    copy_properties: 'entity.copyProperties',
    add_smart_wall: 'entity.addSmartWall',
    trim_entity: 'entity.trim',
    split_entity: 'entity.split',
    extend_entity: 'entity.extend',
    corner_trim: 'entity.cornerTrim',
    fillet_entities: 'entity.fillet',
    chamfer_entities: 'entity.chamfer',
    chamfer_angular: 'entity.chamferAngular',
    add_dimension_arc_length: 'dimension.addArcLength',
    add_dimension_center_line: 'dimension.addCenterLine',
    add_dimension_balloon: 'dimension.addBalloon',
    add_dimension_perpendicular_baseline: 'dimension.addPerpendicularBaseline',
    add_dimension_perpendicular_chain: 'dimension.addPerpendicularChain',
    add_polygon: 'entity.addPolygon',
    add_parallelogram: 'entity.addParallelogram',
    add_midpoint_line: 'entity.addMidpointLine',
    add_parallel_line: 'entity.addParallelLine',
    edit_hatch: 'hatch.edit',
    update_layer: 'layer.update',
    delete_layer: 'layer.delete',
    set_active_layer: 'layer.setActive',
    reorder_layer: 'layer.reorder',
    edit_entities: 'entity.edit',
    copy_to_clipboard: 'clipboard.copy',
    paste_entities: 'clipboard.paste',
    group_entities: 'entity.group',
    ungroup_entities: 'entity.ungroup',
    set_units: 'document.setUnits',
    set_drawing_settings: 'document.setDrawingSettings',
  };
  for (const [name, method] of Object.entries(expected)) {
    const tool = TOOLS.find((candidate) => candidate.name === name);
    assert.ok(tool, `${name} tool definition missing`);
    assert.equal(tool.method, method, `${name} method mismatch`);
  }
});

test('dimension text editing is limited to the balloon label tool', () => {
  const balloon = TOOLS.find((tool) => tool.name === 'set_balloon_text');
  assert.ok(balloon, 'set_balloon_text tool definition missing');
  assert.equal(balloon.method, 'dimension.setBalloonText');
  assert.deepEqual(balloon.inputSchema.required, ['dimensionId', 'text']);
  assert.deepEqual(Object.keys(balloon.inputSchema.properties).sort(), [
    'dimensionId',
    'text',
  ]);
  for (const removed of [
    'set_dimension_text',
    'set_dimension_tolerance',
    'dimension.setText',
    'dimension.setTolerance',
  ]) {
    assert.equal(
      TOOLS.some((tool) => tool.name === removed || tool.method === removed),
      false,
      `${removed} must stay removed`,
    );
  }
});
