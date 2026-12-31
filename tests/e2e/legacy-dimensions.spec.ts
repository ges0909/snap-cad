import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createEmptyDocument } from '../../src/core/layers/LayerManager';
import {
  makeDimensionAnchor,
  makeLineParameterAnchor,
} from '../../src/core/entities/dimensions';
import { serializeDocument } from '../../src/core/storage/serialization';
import type {
  GeometryEntityData,
  ScattoCadDocument,
} from '../../src/core/storage/DocumentSchema';
import { fileMenu, openApp } from './helpers';

/**
 * Compatibility coverage for the legacy dimension variants whose UI creation
 * was removed on 2026-12-31 (backlog decision): existing documents must keep
 * opening, round-tripping, selecting and deleting their dimensions, and the
 * dimension tool offering is exactly the Home-Core set.
 */

function legacyDocument(): string {
  const doc = createEmptyDocument({
    geometry: 'Geometry',
    dimensions: 'Dimensions',
  });
  const baseline: GeometryEntityData = {
    id: 'baseline',
    type: 'line',
    layerId: 'layer-0',
    start: { x: 0, y: 0 },
    end: { x: 100, y: 0 },
  };
  const target: GeometryEntityData = {
    id: 'target',
    type: 'line',
    layerId: 'layer-0',
    start: { x: 30, y: 40 },
    end: { x: 30, y: 60 },
  };
  const circle: GeometryEntityData = {
    id: 'circle',
    type: 'circle',
    layerId: 'layer-0',
    center: { x: 200, y: 0 },
    radius: 20,
  };
  const arc: GeometryEntityData = {
    id: 'arc',
    type: 'arc',
    layerId: 'layer-0',
    center: { x: 300, y: 0 },
    radius: 30,
    startAngle: 0,
    endAngle: Math.PI / 2,
    counterClockwise: true,
  };
  doc.entities = [baseline, target, circle, arc];
  const baseAnchor = makeLineParameterAnchor({ x: 10, y: 0 }, baseline)!;
  const free = (point: { x: number; y: number }) =>
    makeDimensionAnchor(point, null, doc.entities);
  doc.dimensions = [
    {
      id: 'dim-pb',
      type: 'dimension_perpendicularBaseline',
      layerId: 'layer-dimensions',
      baselineEntityId: baseline.id,
      anchor1: baseAnchor,
      anchor2: free({ x: 30, y: 40 }),
      offsetDistance: 10,
    },
    {
      id: 'dim-pc',
      type: 'dimension_perpendicularChain',
      layerId: 'layer-dimensions',
      baselineEntityId: baseline.id,
      anchor1: baseAnchor,
      anchor2: free({ x: 30, y: 40 }),
      chainSegmentIndex: 0,
      offsetDistance: 10,
    },
    {
      id: 'dim-cl',
      type: 'dimension_centerLine',
      layerId: 'layer-dimensions',
      targetEntityId: circle.id,
      overlap: 3,
      threadSymbol: true,
      lineStyle: 'center',
    },
    {
      id: 'dim-ba',
      type: 'dimension_balloon',
      layerId: 'layer-dimensions',
      anchor: free({ x: 30, y: 40 }),
      balloonPoint: { x: 60, y: 80 },
      text: '1',
      width: 10,
    },
    {
      id: 'dim-al',
      type: 'dimension_arcLength',
      layerId: 'layer-dimensions',
      targetEntityId: arc.id,
      arcOffset: 10,
      startAngle: 0,
      midAngle: Math.PI / 4,
      endAngle: Math.PI / 2,
    },
  ];
  return serializeDocument(doc);
}

async function openFile(page: Page, name: string, contents: string) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    fileMenu(page, 'Open...'),
  ]);
  await chooser.setFiles({
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(contents),
  });
}

async function savedDrawing(page: Page): Promise<ScattoCadDocument> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Control+s'),
  ]);
  return JSON.parse(readFileSync((await download.path())!, 'utf8'));
}

test.beforeEach(async ({ page }) => {
  // Without the File System Access API, saving falls back to a download.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
});

test('opens and round-trips existing legacy dimensions', async ({ page }) => {
  await openApp(page);
  await openFile(page, 'legacy.scatto', legacyDocument());
  const saved = await savedDrawing(page);
  expect(saved.entities.map((entity) => entity.id)).toEqual([
    'baseline',
    'target',
    'circle',
    'arc',
  ]);
  expect(saved.dimensions.map((dimension) => dimension.type)).toEqual([
    'dimension_perpendicularBaseline',
    'dimension_perpendicularChain',
    'dimension_centerLine',
    'dimension_balloon',
    'dimension_arcLength',
  ]);
});

test('offers exactly the ten Home-Core dimension tools', async ({ page }) => {
  await openApp(page);
  const group = page.locator('[data-group="dimension"]');
  const items = group.locator('.subpalette-item');
  if (!(await items.first().isVisible()))
    await group.locator('.subpalette-arrow').click();
  await expect(items).toHaveCount(10);
  const tools = await items.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('data-tool')),
  );
  expect(tools).toEqual(
    expect.arrayContaining([
      'dimensionAuto',
      'dimensionLinear',
      'dimensionAligned',
      'dimensionRadial',
      'dimensionAngular',
      'dimensionArcLength',
      'dimensionHorizontalBaseline',
      'dimensionVerticalBaseline',
      'dimensionHorizontalChain',
      'dimensionVerticalChain',
    ]),
  );
});

test('selects and deletes existing legacy dimensions', async ({ page }) => {
  await openApp(page);
  await openFile(page, 'legacy.scatto', legacyDocument());
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  const saved = await savedDrawing(page);
  expect(saved.entities).toHaveLength(0);
  expect(saved.dimensions).toHaveLength(0);
});
