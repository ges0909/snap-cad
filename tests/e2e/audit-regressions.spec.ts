import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import {
  AGENT_TOKEN,
  TestBridge,
  canvasCenter,
  documentInfo,
  drawAndSelectRectangle,
  openApp,
  openAppWithAgent,
  type Point,
} from './helpers';

// Focused regressions for already-implemented audit fixes, one test per
// finding. The expected localized texts are read from the en locale file so a
// wording change cannot silently weaken the assertions.
//
// Finding 1: Edit Objects rejects a geometry edit that would open an existing
// hatch boundary (localized status, unchanged document).
// Finding 3: Recovery Restore is ignored while an explicit agent session is
// locked; document and undo history stay unchanged, Restore works after.
// Finding 4: A modifying agent command during an in-flight grip drag first
// restores the pre-drag geometry; pointer-up commits nothing, undo removes
// only the agent change.
// Finding 15: The hatch dialog rejects spacing above the 10000-line render
// cap, keeps the dialog open and creates/edits nothing.
// Finding 17: A delayed asynchronous clipboard paste during a balloon-frame
// drag is ignored.

interface LocaleMessages {
  hatch: { tooDense: string };
  statusMessage: {
    editHatchBoundary: string;
    hatchDone: string;
    recovered: string;
  };
}

const messages = JSON.parse(
  readFileSync(
    new URL('../../src/core/i18n/locales/en.json', import.meta.url),
    'utf8',
  ),
) as LocaleMessages;

test.beforeEach(async ({ page }) => {
  // Without the File System Access API, saving falls back to a download and
  // opening to <input type="file">, both observable from Playwright.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
});

async function savedDrawing(page: Page): Promise<ScattoCadDocument> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Control+s'),
  ]);
  return JSON.parse(readFileSync((await download.path())!, 'utf8'));
}

/** Draws a square from four independent lines and returns the corners. */
async function drawLineSquare(
  page: Page,
  origin: Point,
  half = 50,
): Promise<{ bl: Point; br: Point; tr: Point; tl: Point }> {
  const bl = { x: origin.x - half, y: origin.y + half };
  const br = { x: origin.x + half, y: origin.y + half };
  const tr = { x: origin.x + half, y: origin.y - half };
  const tl = { x: origin.x - half, y: origin.y - half };
  await page.keyboard.press('l');
  for (const [from, to] of [
    [bl, br],
    [br, tr],
    [tr, tl],
    [tl, bl],
  ] as const) {
    await page.mouse.click(from.x, from.y);
    await page.mouse.click(to.x, to.y);
  }
  await page.keyboard.press('v');
  return { bl, br, tr, tl };
}

async function drawCircle(
  page: Page,
  center: Point,
  radius: number,
): Promise<void> {
  await page.keyboard.press('c');
  await page.mouse.click(center.x, center.y);
  await page.mouse.click(center.x + radius, center.y);
  await page.keyboard.press('v');
}

async function listEntityIds(bridge: TestBridge): Promise<string[]> {
  const listed = (await bridge.send('query.listEntities')) as {
    entities: { id: string }[];
  };
  return listed.entities.map((entity) => entity.id);
}

test('finding 1: Edit Objects rejects a geometry edit that would open a hatch boundary', async ({
  page,
}) => {
  const origin = await openApp(page);
  const { bl } = await drawLineSquare(page, origin);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  const before = await savedDrawing(page);
  expect(before.entities).toHaveLength(4);
  expect(before.hatches).toHaveLength(1);

  // Select only the bottom boundary line and open Edit Objects.
  await page.mouse.click(origin.x, bl.y);
  await page.keyboard.press('Control+i');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const startX = dialog.getByLabel('Start X', { exact: true });
  const originalStartX = Number(await startX.inputValue());
  // Moving the start point off the shared corner opens the hatched loop.
  await startX.fill(String(originalStartX + 10));
  await dialog.getByRole('button', { name: 'Apply' }).click();

  // Rejected: the dialog stays open with the localized error and status.
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.dialog-error')).toHaveText(
    messages.statusMessage.editHatchBoundary,
  );
  await expect(page.locator('.status-message')).toHaveText(
    messages.statusMessage.editHatchBoundary,
  );
  await page.keyboard.press('Escape');

  // The document is unchanged.
  const after = await savedDrawing(page);
  expect(after.entities).toEqual(before.entities);
  expect(after.hatches).toEqual(before.hatches);
});

// ---------------------------------------------------------------------------
// Finding 3 helpers: per-tab IndexedDB recovery copies (copied from
// autosave.spec.ts). The recovery copy lives in IndexedDB (database
// "scattocad", store "recovery") under a per-tab key kept in sessionStorage.
// ---------------------------------------------------------------------------

const RECOVERY_HEADING = 'Recovery';
const TAB_KEY_STORAGE = 'scattocad.recoveryKey';

/** The IndexedDB key of this tab's recovery copy, as stored by the app. */
async function recoveryKey(page: Page): Promise<string> {
  let key: string | null = null;
  await expect
    .poll(async () => {
      key = await page.evaluate(
        (storageKey) => sessionStorage.getItem(storageKey),
        TAB_KEY_STORAGE,
      );
      return key;
    })
    .not.toBeNull();
  return key!;
}

async function readRecoveryKey(
  page: Page,
  key: string,
): Promise<string | null> {
  return page.evaluate((recoveryKey) => {
    return new Promise<string | null>((resolve, reject) => {
      const request = indexedDB.open('scattocad', 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore('recovery');
      request.onsuccess = () => {
        const db = request.result;
        const get = db
          .transaction('recovery', 'readonly')
          .objectStore('recovery')
          .get(recoveryKey);
        get.onsuccess = () => {
          db.close();
          resolve(typeof get.result === 'string' ? get.result : null);
        };
        get.onerror = () => {
          db.close();
          reject(get.error);
        };
      };
      request.onerror = () => reject(request.error);
    });
  }, key);
}

/** This tab's own recovery copy. */
async function readRecoveryRaw(page: Page): Promise<string | null> {
  return readRecoveryKey(page, await recoveryKey(page));
}

/** Accepts beforeunload always; confirms follow the switchable action. */
function trackDialogs(page: Page) {
  const seen: string[] = [];
  let confirmAction: 'accept' | 'dismiss' = 'accept';
  page.on('dialog', (dialog) => {
    seen.push(dialog.type());
    if (dialog.type() === 'beforeunload' || confirmAction === 'accept')
      void dialog.accept();
    else void dialog.dismiss();
  });
  return {
    seen,
    setConfirmAction(action: 'accept' | 'dismiss') {
      confirmAction = action;
    },
  };
}

async function openRecoveryApp(
  page: Page,
  bridge: TestBridge,
  preferences: Record<string, unknown>,
): Promise<void> {
  await page.clock.install();
  await page.addInitScript((prefs) => {
    // Merge so a reload keeps the preferences the app persisted meanwhile.
    const key = 'scattocad.preferences';
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
    localStorage.setItem(key, JSON.stringify({ ...prefs, ...stored }));
  }, preferences);
  await page.goto(`/?agent=ws://127.0.0.1:${bridge.port}&token=${AGENT_TOKEN}`);
  await expect(page.locator('canvas.scene')).toBeVisible();
  await expect.poll(() => bridge.connected).toBe(true);
}

async function drawRectangle(page: Page): Promise<void> {
  const origin = await canvasCenter(page);
  await page.keyboard.press('r');
  await page.mouse.click(origin.x - 100, origin.y + 50);
  await page.mouse.click(origin.x + 100, origin.y - 50);
  await page.keyboard.press('v');
}

const recoveryDialog = (page: Page) =>
  page
    .locator('dialog[open]')
    .filter({ has: page.getByRole('heading', { name: RECOVERY_HEADING }) });

test('finding 3: recovery Restore is ignored while an explicit agent session is locked', async ({
  page,
}) => {
  const bridge = new TestBridge();
  await bridge.start();
  trackDialogs(page);
  const reopenButton = page.locator('button.recovery-reopen');
  try {
    await openRecoveryApp(page, bridge, {
      autoSaveEnabled: true,
      autoSaveIntervalMinutes: 1,
    });
    await drawRectangle(page);
    expect((await documentInfo(bridge)).entityCount).toBe(1);
    const [rectangleId] = await listEntityIds(bridge);
    await page.clock.fastForward('01:00');
    await expect.poll(() => readRecoveryRaw(page)).not.toBeNull();
    const raw = await readRecoveryRaw(page);

    // Reload with the recovery copy offered; the document itself is empty.
    await page.reload();
    await expect(page.locator('canvas.scene')).toBeVisible();
    await expect.poll(() => bridge.connected).toBe(true);
    await expect(recoveryDialog(page)).toBeVisible();
    expect((await documentInfo(bridge)).entityCount).toBe(0);

    // Keep the offer pending but close the dialog, then edit the document so
    // an undo step exists that must survive the locked Restore attempt.
    await page.keyboard.press('Escape');
    await expect(recoveryDialog(page)).toHaveCount(0);
    await expect(reopenButton).toBeVisible();
    const origin = await canvasCenter(page);
    await drawCircle(page, { x: origin.x + 200, y: origin.y }, 30);
    expect((await documentInfo(bridge)).entityCount).toBe(1);
    const circleIds = await listEntityIds(bridge);

    // Lock an explicit agent session and reopen the offer.
    await bridge.send('agent.beginSession');
    await expect(page.locator('.agent-dot-active')).toBeVisible();
    await reopenButton.click();
    await expect(recoveryDialog(page)).toBeVisible();

    // Restore is ignored while locked: dialog, document, undo history and
    // the stored copy all stay unchanged.
    await recoveryDialog(page).getByRole('button', { name: 'Restore' }).click();
    await expect(recoveryDialog(page)).toBeVisible();
    expect((await documentInfo(bridge)).entityCount).toBe(1);
    expect(await listEntityIds(bridge)).toEqual(circleIds);
    expect(await readRecoveryRaw(page)).toBe(raw);

    // The session ends; the undo history still holds the circle step.
    await bridge.send('agent.endSession');
    await expect(page.locator('.agent-dot-connected')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(recoveryDialog(page)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    expect((await documentInfo(bridge)).entityCount).toBe(0);

    // Restore works after the session ends and brings back the saved copy.
    await reopenButton.click();
    await expect(recoveryDialog(page)).toBeVisible();
    await recoveryDialog(page).getByRole('button', { name: 'Restore' }).click();
    await expect(recoveryDialog(page)).toHaveCount(0);
    expect(await listEntityIds(bridge)).toEqual([rectangleId]);
    await expect(page.locator('.status-message')).toHaveText(
      messages.statusMessage.recovered,
    );

    // Restoring replaces the history: there is nothing to undo.
    await page.keyboard.press('Control+z');
    expect((await documentInfo(bridge)).entityCount).toBe(1);
  } finally {
    await bridge.stop();
  }
});

test('finding 4: a modifying agent command during a grip drag restores the pre-drag geometry', async ({
  page,
}) => {
  const bridge = new TestBridge();
  await bridge.start();
  try {
    await openAppWithAgent(page, bridge);
    const lineResult = (await bridge.send('entity.addLine', {
      start: { x: 0, y: 0 },
      end: { x: 100, y: 0 },
    })) as { ok: boolean; changedIds: string[] };
    expect(lineResult.ok).toBe(true);
    const lineId = lineResult.changedIds[0]!;
    await page.keyboard.press('Control+a');
    const origin = await canvasCenter(page);
    const entityOf = async () =>
      (
        (await bridge.send('query.getEntity', { entityId: lineId })) as {
          entity: unknown;
        }
      ).entity;
    const beforeDrag = await entityOf();

    // In-flight grip drag on the line's end point.
    await page.mouse.move(origin.x + 100, origin.y);
    await page.mouse.down();
    await page.mouse.move(origin.x + 120, origin.y + 20, { steps: 5 });
    expect(await entityOf()).not.toEqual(beforeDrag);

    // A modifying agent command mid-drag restores the pre-drag geometry
    // first, then applies its own change.
    const added = (await bridge.send('entity.addLine', {
      start: { x: 0, y: 50 },
      end: { x: 100, y: 50 },
    })) as { ok: boolean };
    expect(added.ok).toBe(true);
    expect((await documentInfo(bridge)).entityCount).toBe(2);
    expect(await entityOf()).toEqual(beforeDrag);

    // Pointer-up must not commit the half drag.
    await page.mouse.up();
    expect(await entityOf()).toEqual(beforeDrag);
    expect((await documentInfo(bridge)).entityCount).toBe(2);

    // Undo removes only the agent change, leaving the pre-drag line.
    await page.keyboard.press('Control+z');
    expect((await documentInfo(bridge)).entityCount).toBe(1);
    expect(await listEntityIds(bridge)).toEqual([lineId]);
    expect(await entityOf()).toEqual(beforeDrag);
  } finally {
    await bridge.stop();
  }
});

test('finding 15: the hatch dialog rejects spacing above the 10000-line render cap', async ({
  page,
}) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin);
  await page.keyboard.press('Control+h');
  const dialog = page.getByRole('dialog', { name: 'Crosshatch' });
  await expect(dialog).toBeVisible();

  // A spacing far below the cap for a 200x100 rectangle is rejected; the
  // dialog stays open, the localized status shows and nothing is created.
  await dialog.getByLabel('Spacing').fill('0.001');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeVisible();
  await expect(page.locator('.status-message')).toHaveText(
    messages.hatch.tooDense,
  );
  await page.keyboard.press('Escape');
  const rejected = await savedDrawing(page);
  expect(rejected.hatches ?? []).toHaveLength(0);
  expect(rejected.entities).toHaveLength(1);

  // A supported spacing still creates the hatch.
  await page.keyboard.press('Control+h');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Spacing').fill('2');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.status-message')).toHaveText(
    messages.statusMessage.hatchDone,
  );
  const created = await savedDrawing(page);
  expect(created.hatches).toHaveLength(1);
  expect(created.hatches![0]).toMatchObject({ kind: 'pattern', spacing: 2 });

  // Editing the existing hatch with an over-cap spacing is rejected too.
  await page.mouse.click(origin.x, origin.y);
  await page.keyboard.press('Control+h');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Spacing').fill('0.001');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeVisible();
  await expect(page.locator('.status-message')).toHaveText(
    messages.hatch.tooDense,
  );
  await page.keyboard.press('Escape');
  const afterEdit = await savedDrawing(page);
  expect(afterEdit.hatches).toEqual(created.hatches);
  expect(afterEdit.entities).toEqual(created.entities);
});

test('finding 17: a delayed clipboard paste during a balloon-frame drag is ignored', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: 'http://127.0.0.1:4173',
  });
  const bridge = new TestBridge();
  await bridge.start();
  try {
    await openAppWithAgent(page, bridge);
    const origin = await canvasCenter(page);
    const lineResult = (await bridge.send('entity.addLine', {
      start: { x: -100, y: 0 },
      end: { x: 100, y: 0 },
    })) as { ok: boolean; changedIds: string[] };
    const lineId = lineResult.changedIds[0]!;
    // Set up the legacy balloon whose frame will be dragged.
    const balloonResult = (await bridge.send('dimension.addBalloon', {
      anchor: {
        entityId: lineId,
        anchorType: 'midpoint',
        fallbackPoint: { x: 0, y: 0 },
      },
      point: { x: 0, y: 60 },
      text: '1',
      width: 20,
    })) as { ok: boolean };
    expect(balloonResult.ok).toBe(true);

    // Copy the line so a paste would add an entity.
    await page.mouse.click(origin.x - 50, origin.y);
    await page.keyboard.press('Control+c');
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('scattocad-clipboard');
    const systemText = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );

    // Make the system clipboard read resolve only when the test allows it.
    await page.evaluate((text) => {
      const target = window as unknown as { finishClipboardRead?: () => void };
      Object.defineProperty(navigator.clipboard, 'readText', {
        configurable: true,
        value: () =>
          new Promise<string>((resolve) => {
            target.finishClipboardRead = () => resolve(text);
          }),
      });
    }, systemText);

    // Select the balloon frame (world 0,60 -> page origin.x, origin.y - 60).
    const frame = { x: origin.x, y: origin.y - 60 };
    await page.mouse.click(frame.x, frame.y);
    const balloonHud = page.locator('.context-hud');
    await expect(balloonHud.getByLabel('Text', { exact: true })).toHaveValue(
      '1',
    );
    await expect(balloonHud.getByLabel('Width', { exact: true })).toHaveValue(
      '20',
    );
    await expect(
      balloonHud.getByLabel('Tolerance +', { exact: true }),
    ).toHaveCount(0);

    // Start the paste; it stays pending on the stubbed clipboard read.
    await page.keyboard.press('Control+v');
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            typeof (window as unknown as { finishClipboardRead?: unknown })
              .finishClipboardRead === 'function',
        ),
      )
      .toBe(true);

    // Drag the balloon frame while the paste is in flight.
    await page.mouse.move(frame.x, frame.y);
    await page.mouse.down();
    await page.mouse.move(frame.x + 30, frame.y - 30, { steps: 5 });

    const info = () =>
      bridge.send('query.getDocumentInfo') as Promise<{
        ok: boolean;
        entityCount: number;
        dimensionCount: number;
        revision: number;
      }>;
    const midDrag = await info();
    expect(midDrag.entityCount).toBe(1);
    expect(midDrag.dimensionCount).toBe(1);

    // Let the delayed paste resolve during the drag: it must be ignored, so
    // counts and document revision stay unchanged.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const target = window as unknown as {
            finishClipboardRead?: () => void;
          };
          target.finishClipboardRead?.();
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    expect(await info()).toEqual(midDrag);

    // Releasing the pointer commits the drag, still without pasted entities.
    await page.mouse.up();
    const saved = await savedDrawing(page);
    expect(saved.entities).toHaveLength(1);
    expect(saved.entities[0]!.id).toBe(lineId);
    expect(saved.dimensions).toHaveLength(1);
    const balloon = saved.dimensions[0]!;
    if (balloon.type !== 'dimension_balloon')
      throw new Error('expected a balloon dimension');
    expect(balloon.balloonPoint).not.toEqual({ x: 0, y: 60 });

    // Control: without a drag the same delayed paste applies.
    await page.keyboard.press('Control+v');
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            typeof (window as unknown as { finishClipboardRead?: unknown })
              .finishClipboardRead === 'function',
        ),
      )
      .toBe(true);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const target = window as unknown as {
            finishClipboardRead?: () => void;
          };
          target.finishClipboardRead?.();
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    const afterControl = await info();
    expect(afterControl.entityCount).toBe(2);
    expect(afterControl.dimensionCount).toBe(1);
  } finally {
    await bridge.stop();
  }
});
