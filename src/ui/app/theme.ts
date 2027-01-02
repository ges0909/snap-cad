/**
 * Theme application — maps ResolvedTheme tokens to CSS custom properties
 * on the document root and propagates the theme to the canvases.
 *
 * Extracted from App.svelte as a pure function with explicit dependencies.
 */

import type { ResolvedTheme } from '../../core/theme/ThemeDefinition';
import type { SceneCanvas } from '../../canvas/SceneCanvas';
import type { OverlayCanvas } from '../../canvas/OverlayCanvas';

export function applyTheme(
  theme: ResolvedTheme,
  scene: SceneCanvas | undefined,
  overlay: OverlayCanvas | undefined,
): void {
  const tokens = theme.tokens;
  const root = globalThis.document?.documentElement;
  if (root) {
    const variables: Record<string, string> = {
      '--sl-bg-primary': tokens.bgPrimary,
      '--sl-bg-secondary': tokens.bgSecondary,
      '--sl-bg-elevated': tokens.bgElevated,
      '--sl-surface': tokens.surface,
      '--sl-surface-hover': tokens.surfaceHover,
      '--sl-surface-active': tokens.surfaceActive,
      '--sl-border': tokens.border,
      '--sl-border-strong': tokens.borderStrong,
      '--sl-text-primary': tokens.textPrimary,
      '--sl-text-muted': tokens.textMuted,
      '--sl-accent': tokens.accent,
      '--sl-accent-contrast': tokens.accentContrast,
      '--sl-accent-text': tokens.accentText,
      '--sl-input-bg': tokens.inputBg,
      '--sl-overlay-bg': tokens.overlayBg,
      '--sl-shadow': tokens.shadow,
      '--sl-warning': tokens.warning,
      '--sl-danger': tokens.danger,
      '--sl-success': tokens.success,
      '--sl-backdrop': tokens.backdrop,
      '--sl-canvas-bg': tokens.canvasBackground,
      '--sl-grid-minor': tokens.gridMinor,
    };
    for (const [name, value] of Object.entries(variables))
      root.style.setProperty(name, value);
  }
  scene?.setTheme(theme);
  overlay?.setTheme(theme);
}
