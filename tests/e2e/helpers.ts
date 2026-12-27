import { expect, type Page } from '@playwright/test';
import { WebSocketServer, WebSocket } from 'ws';

export interface Point {
  x: number;
  y: number;
}

/** Page coordinates of the world origin: the canvas centre in a fresh drawing. */
export async function canvasCenter(page: Page): Promise<Point> {
  const box = await page.locator('canvas.scene').boundingBox();
  if (!box) throw new Error('canvas not visible');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export async function openApp(page: Page): Promise<Point> {
  // Skip the first-start card; keeps preferences other init scripts have set.
  await page.addInitScript(() => {
    const key = 'snapcad.preferences';
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
    localStorage.setItem(key, JSON.stringify({ introSeen: true, ...stored }));
  });
  await page.goto('/');
  await expect(page.locator('canvas.scene')).toBeVisible();
  return canvasCenter(page);
}

export async function fileMenu(page: Page, item: string): Promise<void> {
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

/** Selects through the subpalette, including when the tool is already displayed. */
export async function selectRailTool(
  page: Page,
  groupId: string,
  toolId: string,
): Promise<void> {
  const group = page.locator(`[data-group="${groupId}"]`);
  const entry = group.locator(`.subpalette-item[data-tool="${toolId}"]`);
  if (!(await entry.isVisible()))
    await group.locator('.subpalette-arrow').click();
  await entry.click();
}

/** Click all but the last vertex, then double-click the last one to apply. */
export async function drawSelectionPolygon(
  page: Page,
  points: readonly Point[],
): Promise<void> {
  const last = points.at(-1);
  if (!last) throw new Error('selection polygon needs a last point');
  for (const point of points.slice(0, -1)) {
    await page.mouse.click(point.x, point.y);
  }
  await page.mouse.dblclick(last.x, last.y);
}

/**
 * Draws a rectangle with two clicks at multiples of the 10 px grid around the
 * origin, then switches to the select tool and selects it with a click on an edge.
 * Returns the page coordinates of the four corners (bottom-left first, counter-clockwise).
 */
export async function drawAndSelectRectangle(
  page: Page,
  origin: Point,
  halfWidth = 100,
  halfHeight = 50,
): Promise<{ bl: Point; br: Point; tr: Point; tl: Point }> {
  const bl = { x: origin.x - halfWidth, y: origin.y + halfHeight };
  const tr = { x: origin.x + halfWidth, y: origin.y - halfHeight };
  await page.keyboard.press('r');
  await page.mouse.click(bl.x, bl.y);
  await page.mouse.click(tr.x, tr.y);
  await page.keyboard.press('v');
  // A click on the bottom edge selects the rectangle.
  await page.mouse.click(origin.x, bl.y);
  return {
    bl,
    br: { x: tr.x, y: bl.y },
    tr,
    tl: { x: bl.x, y: tr.y },
  };
}

export const helpLine = (page: Page) => page.locator('.help-line');

/** Whether the overlay canvas has any drawn pixel on a horizontal span around `at`. */
export async function overlayInk(
  page: Page,
  at: Point,
  halfSpan = 12,
): Promise<boolean> {
  return page.locator('canvas.overlay').evaluate(
    (canvas: HTMLCanvasElement, { at, halfSpan }) => {
      const box = canvas.getBoundingClientRect();
      const ratio = canvas.width / box.width;
      const context = canvas.getContext('2d')!;
      const data = context.getImageData(
        Math.round((at.x - box.left - halfSpan) * ratio),
        Math.round((at.y - box.top - 2) * ratio),
        Math.round(2 * halfSpan * ratio),
        Math.round(4 * ratio),
      ).data;
      for (let index = 3; index < data.length; index += 4)
        if (data[index]! > 0) return true;
      return false;
    },
    { at, halfSpan },
  );
}

/**
 * Counts overlay pixels around `at` whose color matches `hex` (within
 * `tolerance` per channel, alpha above 200). Color-specific probing isolates
 * drawn elements that share their location with other ink, like the pick
 * marker dot sitting on the highlighted edge.
 */
export async function overlayColorCount(
  page: Page,
  at: Point,
  hex: string,
  halfSpan = 8,
  tolerance = 60,
): Promise<number> {
  const value = hex.replace('#', '');
  const expected = [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
  return page.locator('canvas.overlay').evaluate(
    (canvas: HTMLCanvasElement, { at, halfSpan, expected, tolerance }) => {
      const box = canvas.getBoundingClientRect();
      const ratio = canvas.width / box.width;
      const context = canvas.getContext('2d')!;
      const data = context.getImageData(
        Math.round((at.x - box.left - halfSpan) * ratio),
        Math.round((at.y - box.top - halfSpan) * ratio),
        Math.round(2 * halfSpan * ratio),
        Math.round(2 * halfSpan * ratio),
      ).data;
      let count = 0;
      for (let index = 0; index < data.length; index += 4) {
        if (data[index + 3]! <= 200) continue;
        const matches = expected.every(
          (channel, channelIndex) =>
            Math.abs(data[index + channelIndex]! - channel) <= tolerance,
        );
        if (matches) count += 1;
      }
      return count;
    },
    { at, halfSpan, expected, tolerance },
  );
}

export const AGENT_TOKEN = 'e2e-test-token';
interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

/** Test double for the MCP bridge: a WebSocket server the PWA pairs with. */
export class TestBridge {
  private server!: WebSocketServer;
  private socket: WebSocket | null = null;
  private pending = new Map<string, PendingRequest>();
  private requestId = 0;
  port = 0;

  async start(): Promise<void> {
    this.server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    this.server.on('connection', (ws, req) => {
      const url = new URL(req.url ?? '/', 'ws://127.0.0.1');
      if (url.searchParams.get('token') !== AGENT_TOKEN) {
        ws.close(4001, 'Invalid token');
        return;
      }
      this.socket = ws;
      ws.on('message', (data) => this.onMessage(data.toString()));
      ws.on('close', () => {
        this.socket = null;
      });
      ws.send(JSON.stringify({ version: 1, type: 'ready' }));
    });
    await new Promise<void>((resolve) => this.server.on('listening', resolve));
    const address = this.server.address();
    this.port = address && typeof address === 'object' ? address.port : 0;
    if (!this.port) throw new Error('Failed to determine bridge port');
  }

  get connected(): boolean {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  private onMessage(data: string): void {
    let message: { id?: string; result?: unknown; error?: unknown };
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (message.id && this.pending.has(message.id)) {
      const req = this.pending.get(message.id)!;
      this.pending.delete(message.id);
      if (message.error) req.reject(new Error(JSON.stringify(message.error)));
      else req.resolve(message.result);
    }
  }

  /** Send a command to the PWA and wait for its result. */
  send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.connected || !this.socket) {
        reject(new Error('PWA not connected'));
        return;
      }
      const id = `e2e-${++this.requestId}`;
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ version: 1, id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`Timeout: ${method}`));
        }
      }, 10_000);
    });
  }

  async stop(): Promise<void> {
    this.socket?.close();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

export async function openAppWithAgent(
  page: Page,
  bridge: TestBridge,
): Promise<void> {
  await page.addInitScript(() => {
    const key = 'snapcad.preferences';
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
    localStorage.setItem(key, JSON.stringify({ introSeen: true, ...stored }));
  });
  await page.goto(`/?agent=ws://127.0.0.1:${bridge.port}&token=${AGENT_TOKEN}`);
  await expect(page.locator('canvas.scene')).toBeVisible();
  // The pairing params are removed from the address bar after connecting.
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => bridge.connected).toBe(true);
}

export async function documentInfo(
  bridge: TestBridge,
): Promise<{ entityCount: number; dimensionCount: number }> {
  return (await bridge.send('query.getDocumentInfo')) as {
    entityCount: number;
    dimensionCount: number;
  };
}
