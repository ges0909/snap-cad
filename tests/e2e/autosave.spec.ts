import { expect, test, type Page } from '@playwright/test';
import {
  AGENT_TOKEN,
  TestBridge,
  canvasCenter,
  documentInfo,
  fileMenu,
} from './helpers';

// E2E for AutoSave and crash recovery. The recovery copy lives in IndexedDB
// (database "scattocad", store "recovery") under a per-tab key that the app
// keeps in sessionStorage ("scattocad.recoveryKey"), so tabs never share a
// copy; the legacy shared key "current" is claimed by the first tab reading
// it. These tests read and write the store directly. Time is controlled with
// page.clock so no real minutes are waited. The agent bridge is only used to
// read the document state (entityCount) inside the running app.

const RECOVERY_HEADING = 'Recovery';
const LEGACY_RECOVERY_KEY = 'current';
const TAB_KEY_STORAGE = 'scattocad.recoveryKey';

interface RecoveryEnvelopeJson {
  format: string;
  version: number;
  savedAt: number;
  content: string;
  currentName?: string;
}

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

async function writeRecoveryKey(
  page: Page,
  key: string,
  raw: string,
): Promise<void> {
  return page.evaluate(
    ({ recoveryKey, value }) => {
      return new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('scattocad', 1);
        request.onupgradeneeded = () =>
          request.result.createObjectStore('recovery');
        request.onsuccess = () => {
          const db = request.result;
          const transaction = db.transaction('recovery', 'readwrite');
          transaction.objectStore('recovery').put(value, recoveryKey);
          transaction.oncomplete = () => {
            db.close();
            resolve();
          };
          transaction.onerror = () => {
            db.close();
            reject(transaction.error);
          };
        };
        request.onerror = () => reject(request.error);
      });
    },
    { recoveryKey: key, value: raw },
  );
}

async function clearRecoveryKey(page: Page, key: string): Promise<void> {
  return page.evaluate((recoveryKey) => {
    return new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('scattocad', 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore('recovery');
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction('recovery', 'readwrite');
        transaction.objectStore('recovery').delete(recoveryKey);
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onerror = () => {
          db.close();
          reject(transaction.error);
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

async function writeRecoveryRaw(page: Page, raw: string): Promise<void> {
  return writeRecoveryKey(page, await recoveryKey(page), raw);
}

/** The legacy shared key, used to seed pre-per-tab recovery data. */
async function readLegacyRecoveryRaw(page: Page): Promise<string | null> {
  return readRecoveryKey(page, LEGACY_RECOVERY_KEY);
}

function parseEnvelope(raw: string): RecoveryEnvelopeJson {
  return JSON.parse(raw) as RecoveryEnvelopeJson;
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

async function openApp(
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

async function drawCircle(page: Page): Promise<void> {
  const origin = await canvasCenter(page);
  await page.keyboard.press('c');
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 40, origin.y);
  await page.keyboard.press('v');
}

const recoveryDialog = (page: Page) =>
  page
    .locator('dialog[open]')
    .filter({ has: page.getByRole('heading', { name: RECOVERY_HEADING }) });

test.describe('AutoSave and crash recovery', () => {
  test('writes a recovery copy when dirty, offers restore after reload, restored drawing is dirty', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    const dialogs = trackDialogs(page);
    try {
      await openApp(page, bridge, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });

      // Clean document: no recovery write even after the interval.
      await page.clock.fastForward('01:00');
      expect(await readRecoveryRaw(page)).toBeNull();

      await drawRectangle(page);
      expect((await documentInfo(bridge)).entityCount).toBe(1);

      // One interval later the recovery copy exists and holds the rectangle.
      await page.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(page)).not.toBeNull();
      const raw = await readRecoveryRaw(page);
      const envelope = parseEnvelope(raw!);
      expect(envelope.format).toBe('scattocad-recovery');
      expect(envelope.version).toBe(1);
      expect(typeof envelope.savedAt).toBe('number');
      const saved = JSON.parse(envelope.content) as {
        entities: { type: string }[];
      };
      expect(saved.entities).toHaveLength(1);
      expect(saved.entities[0]!.type).toBe('rectangle');

      // Reload (dirty: beforeunload fires and is accepted).
      await page.reload();
      await expect(page.locator('canvas.scene')).toBeVisible();
      await expect.poll(() => bridge.connected).toBe(true);
      expect(dialogs.seen).toContain('beforeunload');

      // The recovery dialog offers the copy with its display name.
      await expect(recoveryDialog(page)).toBeVisible();
      await expect(recoveryDialog(page)).toContainText('untitled.scatto');

      // Restore: geometry is back, history is empty, document is dirty.
      await recoveryDialog(page)
        .getByRole('button', { name: 'Restore' })
        .click();
      await expect(recoveryDialog(page)).toHaveCount(0);
      expect((await documentInfo(bridge)).entityCount).toBe(1);
      await page.keyboard.press('Control+z');
      expect((await documentInfo(bridge)).entityCount).toBe(1);

      // No rewrite of the unchanged recovered state.
      const beforeWait = await readRecoveryRaw(page);
      await page.clock.fastForward('01:00');
      expect(await readRecoveryRaw(page)).toBe(beforeWait);

      // The restored document is dirty: beforeunload protects it, and the
      // recovery copy is offered again because restoring does not delete it.
      dialogs.seen.length = 0;
      await page.reload();
      await expect(page.locator('canvas.scene')).toBeVisible();
      expect(dialogs.seen).toContain('beforeunload');
      await expect(recoveryDialog(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(recoveryDialog(page)).toHaveCount(0);
    } finally {
      await bridge.stop();
    }
  });

  test('discard deletes the recovery copy only after confirmation', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    const dialogs = trackDialogs(page);
    try {
      await openApp(page, bridge, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });
      await drawRectangle(page);
      await page.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(page)).not.toBeNull();

      await page.reload();
      await expect(recoveryDialog(page)).toBeVisible();

      // Cancel the confirmation: the dialog stays, the data stays.
      dialogs.setConfirmAction('dismiss');
      await recoveryDialog(page)
        .getByRole('button', { name: 'Discard' })
        .click();
      expect(dialogs.seen).toContain('confirm');
      await expect(recoveryDialog(page)).toBeVisible();
      expect(await readRecoveryRaw(page)).not.toBeNull();

      // Confirm: the copy is deleted and the dialog closes.
      dialogs.setConfirmAction('accept');
      await recoveryDialog(page)
        .getByRole('button', { name: 'Discard' })
        .click();
      await expect(recoveryDialog(page)).toHaveCount(0);
      await expect.poll(() => readRecoveryRaw(page)).toBeNull();

      // Next start offers nothing.
      await page.reload();
      await expect(page.locator('canvas.scene')).toBeVisible();
      await expect(recoveryDialog(page)).toHaveCount(0);
    } finally {
      await bridge.stop();
    }
  });

  test('discard keeps a newer dirty drawing eligible for AutoSave', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    trackDialogs(page);
    const reopenButton = page.locator('button.recovery-reopen');
    try {
      await openApp(page, bridge, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });
      await drawRectangle(page);
      await page.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(page)).not.toBeNull();

      await page.reload();
      await expect(recoveryDialog(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(reopenButton).toBeVisible();

      // The current document now has newer, unsaved work while the older
      // recovery offer is still pending.
      await drawCircle(page);
      expect((await documentInfo(bridge)).entityCount).toBe(1);
      await reopenButton.click();
      await recoveryDialog(page)
        .getByRole('button', { name: 'Discard' })
        .click();
      await expect(recoveryDialog(page)).toHaveCount(0);
      await expect.poll(() => readRecoveryRaw(page)).toBeNull();

      // Discard must not mark the current dirty circle as already stored.
      await page.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(page)).not.toBeNull();
      const current = parseEnvelope((await readRecoveryRaw(page))!);
      const saved = JSON.parse(current.content) as {
        entities: { type: string }[];
      };
      expect(saved.entities).toHaveLength(1);
      expect(saved.entities[0]!.type).toBe('circle');
    } finally {
      await bridge.stop();
    }
  });

  test('Esc keeps the recovery data and the next start offers it again', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    trackDialogs(page);
    try {
      await openApp(page, bridge, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });
      await drawRectangle(page);
      await page.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(page)).not.toBeNull();
      const raw = await readRecoveryRaw(page);

      await page.reload();
      await expect(recoveryDialog(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(recoveryDialog(page)).toHaveCount(0);
      expect(await readRecoveryRaw(page)).toBe(raw);

      await page.reload();
      await expect(recoveryDialog(page)).toBeVisible();
    } finally {
      await bridge.stop();
    }
  });

  test('AutoSave is off by default and beforeunload still protects dirty drawings', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    const dialogs = trackDialogs(page);
    try {
      await openApp(page, bridge, {});
      await drawRectangle(page);
      await page.clock.fastForward(60 * 60_000);
      expect(await readRecoveryRaw(page)).toBeNull();

      dialogs.seen.length = 0;
      await page.reload();
      await expect(page.locator('canvas.scene')).toBeVisible();
      expect(dialogs.seen).toContain('beforeunload');
      expect(await readRecoveryRaw(page)).toBeNull();
    } finally {
      await bridge.stop();
    }
  });

  test('corrupt recovery data warns, is never overwritten silently and can be discarded', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    const dialogs = trackDialogs(page);
    try {
      await openApp(page, bridge, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });
      await writeRecoveryRaw(page, '{broken json');

      await page.reload();
      await expect(page.locator('canvas.scene')).toBeVisible();
      await expect(recoveryDialog(page)).toBeVisible();
      await expect(recoveryDialog(page)).toContainText(
        'damaged or has an unsupported version',
      );
      // No restore button for unreadable data.
      await expect(
        recoveryDialog(page).getByRole('button', { name: 'Restore' }),
      ).toHaveCount(0);

      // Esc keeps the data; AutoSave must not overwrite it either.
      await page.keyboard.press('Escape');
      await expect(recoveryDialog(page)).toHaveCount(0);
      await drawRectangle(page);
      await page.clock.fastForward('01:00');
      expect(await readRecoveryRaw(page)).toBe('{broken json');

      // The next start warns again; discard removes the data after confirmation.
      await page.reload();
      await expect(recoveryDialog(page)).toBeVisible();
      await recoveryDialog(page)
        .getByRole('button', { name: 'Discard' })
        .click();
      expect(dialogs.seen).toContain('confirm');
      await expect.poll(() => readRecoveryRaw(page)).toBeNull();
    } finally {
      await bridge.stop();
    }
  });

  test('New with cancel keeps document and recovery; confirmed New clears both', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    const dialogs = trackDialogs(page);
    try {
      await openApp(page, bridge, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });
      await drawRectangle(page);
      await page.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(page)).not.toBeNull();

      await page.reload();
      await expect(recoveryDialog(page)).toBeVisible();
      await recoveryDialog(page)
        .getByRole('button', { name: 'Restore' })
        .click();
      await expect(recoveryDialog(page)).toHaveCount(0);
      expect((await documentInfo(bridge)).entityCount).toBe(1);

      // Cancel: nothing changes, recovery data stays.
      dialogs.setConfirmAction('dismiss');
      await fileMenu(page, 'New');
      expect(dialogs.seen).toContain('confirm');
      expect((await documentInfo(bridge)).entityCount).toBe(1);
      expect(await readRecoveryRaw(page)).not.toBeNull();
      // The early return leaves the File menu open; close it first.
      await page.keyboard.press('Escape');

      // Confirmed: new empty document, recovery copy retired.
      dialogs.setConfirmAction('accept');
      await fileMenu(page, 'New');
      expect((await documentInfo(bridge)).entityCount).toBe(0);
      await expect.poll(() => readRecoveryRaw(page)).toBeNull();
    } finally {
      await bridge.stop();
    }
  });

  test('settings dialog enables AutoSave, applies immediately and persists', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    trackDialogs(page);
    try {
      await openApp(page, bridge, {});

      await fileMenu(page, 'Options...');
      const dialog = page.locator('dialog[open].settings-dialog');
      await expect(dialog).toBeVisible();
      const checkbox = dialog.getByRole('checkbox', {
        name: 'Enable AutoSave',
      });
      await expect(checkbox).not.toBeChecked();
      await checkbox.check();
      const interval = dialog.getByRole('spinbutton', {
        name: 'Interval (minutes)',
      });
      await expect(interval).toBeEnabled();
      await interval.fill('1');
      await interval.blur();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);

      // The new setting already drives the timer: one minute is enough.
      await drawRectangle(page);
      await page.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(page)).not.toBeNull();

      // Persisted: after reload the checkbox is still checked.
      await page.reload();
      await expect(page.locator('canvas.scene')).toBeVisible();
      await page.keyboard.press('Escape'); // close the recovery offer
      await fileMenu(page, 'Options...');
      await expect(
        page
          .locator('dialog[open].settings-dialog')
          .getByRole('checkbox', { name: 'Enable AutoSave' }),
      ).toBeChecked();
    } finally {
      await bridge.stop();
    }
  });

  test('Esc leaves a header button that reopens the recovery offer until it is resolved', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    trackDialogs(page);
    const reopenButton = page.locator('button.recovery-reopen');
    try {
      await openApp(page, bridge, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });
      // No offer pending: no button.
      await expect(reopenButton).toHaveCount(0);

      await drawRectangle(page);
      await page.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(page)).not.toBeNull();

      await page.reload();
      await expect(recoveryDialog(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(recoveryDialog(page)).toHaveCount(0);

      // The offer is still pending (AutoSave stays blocked): the header keeps
      // a way back to it instead of losing it for the whole session.
      await expect(reopenButton).toBeVisible();
      await reopenButton.click();
      await expect(recoveryDialog(page)).toBeVisible();

      // Resolving the offer (restore) removes the button again.
      await recoveryDialog(page)
        .getByRole('button', { name: 'Restore' })
        .click();
      await expect(recoveryDialog(page)).toHaveCount(0);
      await expect(reopenButton).toHaveCount(0);
      await expect.poll(() => bridge.connected).toBe(true);
      expect((await documentInfo(bridge)).entityCount).toBe(1);
    } finally {
      await bridge.stop();
    }
  });

  test('New with a pending offer retires the copy and clears the offer state', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    const dialogs = trackDialogs(page);
    const reopenButton = page.locator('button.recovery-reopen');
    try {
      await openApp(page, bridge, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });
      await drawRectangle(page);
      await page.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(page)).not.toBeNull();

      await page.reload();
      await expect(recoveryDialog(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(reopenButton).toBeVisible();

      // Confirmed New asks about the recovery copy, deletes it and must also
      // resolve the offer state: no phantom button, AutoSave unblocked again.
      await fileMenu(page, 'New');
      expect(dialogs.seen).toContain('confirm');
      await expect.poll(() => readRecoveryRaw(page)).toBeNull();
      await expect(reopenButton).toHaveCount(0);
      await expect.poll(() => bridge.connected).toBe(true);
      expect((await documentInfo(bridge)).entityCount).toBe(0);

      await drawRectangle(page);
      await page.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(page)).not.toBeNull();
    } finally {
      await bridge.stop();
    }
  });

  test('corrupt copy: Esc keeps the header reopen button and a confirmed save does not delete the copy', async ({
    page,
  }) => {
    const bridge = new TestBridge();
    await bridge.start();
    const dialogs = trackDialogs(page);
    const reopenButton = page.locator('button.recovery-reopen');
    try {
      // Stub the File System Access picker so Ctrl+S produces a CONFIRMED
      // save; the download fallback is unconfirmed and never retires copies.
      await page.addInitScript(() => {
        (
          window as unknown as { showSaveFilePicker: unknown }
        ).showSaveFilePicker = async () => ({
          name: 'e2e.scatto',
          createWritable: async () => ({
            write: async () => {},
            close: async () => {},
            abort: async () => {},
          }),
        });
      });
      await openApp(page, bridge, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });
      await writeRecoveryRaw(page, '{broken json');

      await page.reload();
      await expect(recoveryDialog(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(recoveryDialog(page)).toHaveCount(0);
      await expect(reopenButton).toBeVisible();

      // A confirmed save on the clean document must not silently delete the
      // damaged copy: discarding it requires explicit confirmation.
      await page.keyboard.press('Control+s');
      await expect(page.locator('.status-message')).toHaveText('Drawing saved');
      await expect(page.locator('.drawing-name-text')).toHaveText('e2e.scatto');
      // Let a hypothetical fire-and-forget delete settle, then verify.
      await page.clock.fastForward('00:05');
      expect(await readRecoveryRaw(page)).toBe('{broken json');
      await expect(reopenButton).toBeVisible();

      // The reopen button leads back to the offer; discarding there deletes
      // the copy after confirmation and removes the button.
      await reopenButton.click();
      await expect(recoveryDialog(page)).toBeVisible();
      await recoveryDialog(page)
        .getByRole('button', { name: 'Discard' })
        .click();
      expect(dialogs.seen).toContain('confirm');
      await expect.poll(() => readRecoveryRaw(page)).toBeNull();
      await expect(reopenButton).toHaveCount(0);
    } finally {
      await bridge.stop();
    }
  });

  test('two tabs keep their recovery copies fully separate', async ({
    context,
  }) => {
    // One shared bridge: the agent pairing lives in localStorage, which both
    // tabs share, so per-tab bridges would cross-connect on reload. The test
    // only uses `connected` as a readiness signal, never bridge commands.
    const bridge = new TestBridge();
    await bridge.start();
    const pageA = await context.newPage();
    const pageB = await context.newPage();
    trackDialogs(pageA);
    const dialogsB = trackDialogs(pageB);
    try {
      await openApp(pageA, bridge, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });
      await openApp(pageB, bridge, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });

      // Each tab has its own key.
      const keyA = await recoveryKey(pageA);
      const keyB = await recoveryKey(pageB);
      expect(keyA).not.toBe(keyB);

      // Tab A draws; the copy lands under tab A's key only.
      await drawRectangle(pageA);
      await pageA.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(pageA)).not.toBeNull();
      const rawA = await readRecoveryRaw(pageA);

      // Tab B cannot see tab A's copy: its own key is empty and a reload
      // offers no recovery dialog.
      expect(await readRecoveryRaw(pageB)).toBeNull();
      await pageB.reload();
      await expect(pageB.locator('canvas.scene')).toBeVisible();
      await expect.poll(() => bridge.connected).toBe(true);
      await expect(recoveryDialog(pageB)).toHaveCount(0);

      // Tab B draws its own copy; tab A's copy stays untouched.
      await drawRectangle(pageB);
      await pageB.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(pageB)).not.toBeNull();
      const rawB = await readRecoveryRaw(pageB);
      expect(await readRecoveryRaw(pageA)).toBe(rawA);

      // Tab B overwrites only its own copy.
      await drawRectangle(pageB);
      await pageB.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(pageB)).not.toBe(rawB);
      expect(await readRecoveryRaw(pageA)).toBe(rawA);

      // Tab B discards only its own copy; tab A's copy survives.
      await pageB.reload();
      await expect.poll(() => bridge.connected).toBe(true);
      await expect(recoveryDialog(pageB)).toBeVisible();
      await recoveryDialog(pageB)
        .getByRole('button', { name: 'Discard' })
        .click();
      expect(dialogsB.seen).toContain('confirm');
      await expect.poll(() => readRecoveryRaw(pageB)).toBeNull();
      expect(await readRecoveryRaw(pageA)).toBe(rawA);

      // Tab A still gets its own copy offered after the reload.
      await pageA.reload();
      await expect.poll(() => bridge.connected).toBe(true);
      await expect(recoveryDialog(pageA)).toBeVisible();
      await expect(recoveryDialog(pageA)).toContainText('untitled.scatto');
    } finally {
      // Close both pages first: the shared bridge tracks only the latest
      // socket, and server.close() waits for the other page's socket too.
      await pageA.close();
      await pageB.close();
      await bridge.stop();
    }
  });

  test('the legacy shared copy is claimed by one tab only', async ({
    context,
  }) => {
    const bridgeA = new TestBridge();
    const bridgeB = new TestBridge();
    await bridgeA.start();
    await bridgeB.start();
    const pageA = await context.newPage();
    const pageB = await context.newPage();
    trackDialogs(pageA);
    trackDialogs(pageB);
    try {
      await openApp(pageA, bridgeA, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });

      // Produce a valid envelope with the app, then move it to the legacy
      // shared key, simulating recovery data written before per-tab keys.
      await drawRectangle(pageA);
      await pageA.clock.fastForward('01:00');
      await expect.poll(() => readRecoveryRaw(pageA)).not.toBeNull();
      const raw = await readRecoveryRaw(pageA);
      const keyA = await recoveryKey(pageA);
      await clearRecoveryKey(pageA, keyA);
      await writeRecoveryKey(pageA, LEGACY_RECOVERY_KEY, raw!);

      // Reload: tab A claims the legacy record into its own key and offers it.
      await pageA.reload();
      await expect.poll(() => bridgeA.connected).toBe(true);
      await expect(recoveryDialog(pageA)).toBeVisible();
      await expect(recoveryDialog(pageA)).toContainText('untitled.scatto');
      await expect.poll(() => readLegacyRecoveryRaw(pageA)).toBeNull();
      expect(await readRecoveryRaw(pageA)).toBe(raw);

      // A second tab cannot claim it too: no offer and an empty own key.
      await openApp(pageB, bridgeB, {
        autoSaveEnabled: true,
        autoSaveIntervalMinutes: 1,
      });
      await expect(recoveryDialog(pageB)).toHaveCount(0);
      expect(await readRecoveryRaw(pageB)).toBeNull();
      expect(await readRecoveryRaw(pageA)).toBe(raw);
    } finally {
      await bridgeA.stop();
      await bridgeB.stop();
    }
  });
});
