/**
 * StatusMessage — transient status bar message with auto-clear timer.
 *
 * Extracted from App.svelte. Shows a message for 4 seconds, then clears it.
 * A new message replaces any pending clear timer.
 */
export class StatusMessage {
  message = $state('');
  private timer: ReturnType<typeof setTimeout> | undefined;

  set(message: string): void {
    this.message = message;
    if (this.timer) clearTimeout(this.timer);
    this.timer = message
      ? setTimeout(() => {
          this.message = '';
          this.timer = undefined;
        }, 4000)
      : undefined;
  }

  clear(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.message = '';
  }

  destroy(): void {
    if (this.timer) clearTimeout(this.timer);
  }
}
