import {
  createRecoveryEnvelope,
  serializeRecoveryEnvelope,
  type RecoveryStorage,
} from './recovery';

/** Host callbacks; the UI wires them to the current document state. */
export interface AutoSaveHost {
  isDirty(): boolean;
  /** serializeDocument() output of the current drawing. */
  serialize(): string;
  currentName(): string | undefined;
  onWritten(): void;
  onWriteError(): void;
}

/**
 * Periodic recovery writer. Writes only while the document is dirty and the
 * serialized state changed since the last recovery write. Never touches
 * isDirty, savedContent, history or the document revision — it only reads.
 * Writes never overlap: a tick during an in-flight write is skipped, so an
 * older write can never complete after (and overwrite) a newer one.
 */
export class AutoSaveController {
  private timer: ReturnType<typeof setInterval> | undefined;
  private inFlight = false;
  private lastContent = '';
  private blocked = false;

  constructor(
    private readonly storage: RecoveryStorage,
    private readonly host: AutoSaveHost,
    private readonly now: () => number = Date.now,
  ) {}

  start(intervalMinutes: number): void {
    this.stop();
    this.timer = setInterval(() => void this.tick(), intervalMinutes * 60_000);
  }

  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Blocks writes so unreadable startup data is never silently overwritten. */
  block(): void {
    this.blocked = true;
  }

  unblock(): void {
    this.blocked = false;
  }

  /** Records content as already stored: an identical state is not rewritten. */
  markClean(content: string): void {
    this.lastContent = content;
  }

  get writing(): boolean {
    return this.inFlight;
  }

  async tick(): Promise<void> {
    if (this.blocked || this.inFlight || !this.host.isDirty()) return;
    const content = this.host.serialize();
    if (content === this.lastContent) return;
    this.inFlight = true;
    try {
      const envelope = createRecoveryEnvelope(
        content,
        this.now(),
        this.host.currentName(),
      );
      await this.storage.write(serializeRecoveryEnvelope(envelope));
      this.lastContent = content;
      this.host.onWritten();
    } catch {
      // Storage errors (quota, missing IndexedDB) must not abort editing.
      this.host.onWriteError();
    } finally {
      this.inFlight = false;
    }
  }
}
