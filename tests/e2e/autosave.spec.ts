import { expect, test, type Page } from '@playwright/test';
import {
  AGENT_TOKEN,
  TestBridge,
  canvasCenter,
  documentInfo,
  fileMenu,
} from './helpers';

// E2E for AutoSave and crash recovery. The recovery copy lives in IndexedDB
// (database "snapcad", store "recovery", key "current"); these tests read and
// write it directly. Time is controlled with page.clock so no real minutes
// are waited. The agent bridge is only used to read the document state
// (entityCount) inside the running app.

const RECOVERY_HEADING = 'Recovery';

interface RecoveryEnvelopeJson {
  format: string;
  version: number;
  savedAt: number;
  content: string;
  currentName?: string;
}

async function readRecoveryRaw(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    return new Promise<string | null>((resolve, reject) => {
      const request = indexedDB.open('snapcad', 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore('recovery');
      request.onsuccess = () => {
        const db = request.result;
        const get = db
          .transaction('recovery', 'readonly')
          .objectStore('recovery')
          .get('current');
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
  });
}

async function writeRecoveryRaw(page: Page, raw: string): Promise<void> {
  return page.evaluate((value) => {
    return new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('snapcad', 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore('recovery');
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction('recovery', 'readwrite');
        transaction.objectStore('recovery').put(value, 'current');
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
  }, raw);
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
    const key = 'snapcad.preferences';
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
    localStorage.setItem(
      key,
      JSON.stringify({ introSeen: true, ...prefs, ...stored }),
    );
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
      expect(envelope.format).toBe('snapcad-recovery');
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
      await expect(recoveryDialog(page)).toContainText('untitled.snap');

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
          name: 'e2e.snap',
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
      await expect(page.locator('.drawing-name-text')).toHaveText('e2e.snap');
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

  // F15 coverage (agent connect dialog localhost pre-validation). Lives in
  // this granted spec file; agent.spec.ts is the thematic home if the main
  // agent wants it moved there.
  test('agent connect dialog explains the localhost-only policy before connecting', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const key = 'snapcad.preferences';
      const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
      localStorage.setItem(key, JSON.stringify({ introSeen: true, ...stored }));
    });
    await page.goto('/');
    await expect(page.locator('canvas.scene')).toBeVisible();

    await page.getByRole('button', { name: 'Connect Agent' }).click();
    await expect(page.getByText('Agent Connection')).toBeVisible();

    // Non-localhost URL: the dialog shows the policy reason itself instead of
    // the generic connection failure; no socket is opened.
    await page.getByLabel('WebSocket URL').fill('ws://example.com:8765');
    await page.getByLabel('Token').fill('secret');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText(
      'The agent bridge accepts localhost URLs only (ws://localhost, ws://127.0.0.1 or ws://[::1]).',
    );
    await expect(page.getByText('Agent Connection')).toBeVisible();

    // Editing the URL clears the policy message.
    await page.getByLabel('WebSocket URL').fill('ws://localhost:8765');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});
