// @vitest-environment jsdom
import { act, cleanup, render, screen, setup } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../core/i18n';
import StatusBar from './StatusBar.svelte';

type Props = ComponentProps<typeof StatusBar>;
type Actions = Props['actions'];

function createActions(): Actions {
  return {
    fieldInput: vi.fn(),
    fieldFocus: vi.fn(),
    zoomScaleInput: vi.fn(),
    zoomScaleFocus: vi.fn(),
    zoomScaleCommit: vi.fn(),
    zoomScaleCancel: vi.fn(),
  };
}

function renderStatusBar(overrides: Partial<Props> = {}) {
  const props: Props = {
    cursorPosition: { x: 1.25, y: -2.5 },
    cursorDelta: null,
    snapType: null,
    precision: 2,
    units: 'mm',
    statusMessage: '',
    helpItems: [],
    held: { shift: false, ctrl: false, alt: false },
    items: [],
    activeTool: 'line',
    snapEnabled: false,
    agentConnected: true,
    agentActive: false,
    language: 'en',
    zoomScaleDraft: '100%',
    actions: createActions(),
    ...overrides,
  };
  return render(StatusBar, { props });
}

beforeEach(async () => {
  setLocale('en');
  await setup();
});

afterEach(async () => {
  await act();
  cleanup();
});

describe('StatusBar', () => {
  it('renders localized HUD fields with primary and invalid states', () => {
    renderStatusBar({
      items: [
        { field: 'length', value: '12.5', invalid: false },
        { field: 'angle', value: '45', invalid: true },
      ],
    });

    expect(screen.getByRole('group', { name: 'Line' })).toBeTruthy();
    const length = screen.getByRole('textbox', {
      name: 'Length',
    }) as HTMLInputElement;
    const angle = screen.getByRole('textbox', {
      name: 'Angle',
    }) as HTMLInputElement;
    expect(length.value).toBe('12.5');
    expect(length.getAttribute('aria-invalid')).toBe('false');
    expect(length.closest('label')?.classList.contains('primary')).toBe(true);
    expect(angle.value).toBe('45');
    expect(angle.getAttribute('aria-invalid')).toBe('true');
    expect(angle.closest('label')?.classList.contains('primary')).toBe(false);
  });

  it('selects focused drafts and forwards field input', async () => {
    const user = userEvent.setup();
    const actions = createActions();
    renderStatusBar({
      actions,
      items: [
        { field: 'length', value: '12.5', invalid: false },
        { field: 'angle', value: '45', invalid: false },
      ],
    });

    await user.tab();
    const length = screen.getByRole('textbox', { name: 'Length' });
    expect(document.activeElement).toBe(length);
    expect(actions.fieldFocus).toHaveBeenLastCalledWith(0);

    await user.tab();
    const angle = screen.getByRole('textbox', {
      name: 'Angle',
    }) as HTMLInputElement;
    expect(document.activeElement).toBe(angle);
    expect(actions.fieldFocus).toHaveBeenLastCalledWith(1);
    expect(angle.selectionStart).toBe(0);
    expect(angle.selectionEnd).toBe(2);

    await user.keyboard('30');
    expect(actions.fieldInput).toHaveBeenLastCalledWith('angle', '30');
  });

  it('updates coordinate visibility from HUD fields and cursor delta', async () => {
    const { container, rerender } = renderStatusBar({
      items: [{ field: 'width', value: '200', invalid: false }],
    });
    expect(container.querySelector('.coordinate')).toBeNull();

    await rerender({
      items: [{ field: 'length', value: '12.5', invalid: false }],
      cursorDelta: { x: 3, y: 4 },
    });
    const coordinates = container.querySelectorAll('.coordinate');
    expect(coordinates).toHaveLength(2);
    expect(coordinates[0]?.textContent).toContain('ΔX');
    expect(coordinates[0]?.textContent).toContain('3.00');
    expect(coordinates[1]?.textContent).toContain('ΔY');
    expect(coordinates[1]?.textContent).toContain('4.00');
  });

  it('forwards zoom edits and commits Enter', async () => {
    const user = userEvent.setup();
    const actions = createActions();
    renderStatusBar({ actions });
    const zoom = screen.getByRole('textbox', {
      name: 'Zoom scale',
    }) as HTMLInputElement;

    await user.tab();
    expect(document.activeElement).toBe(zoom);
    expect(actions.zoomScaleFocus).toHaveBeenCalledWith(true);
    expect(zoom.selectionStart).toBe(0);
    expect(zoom.selectionEnd).toBe(4);

    await user.keyboard('250');
    expect(actions.zoomScaleInput).toHaveBeenLastCalledWith('250');
    await user.keyboard('{Enter}');
    expect(actions.zoomScaleCommit).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(zoom);
  });

  it('cancels zoom editing with Escape', async () => {
    const user = userEvent.setup();
    const actions = createActions();
    renderStatusBar({ actions });
    const zoom = screen.getByRole('textbox', { name: 'Zoom scale' });

    await user.tab();
    await user.keyboard('{Escape}');
    expect(actions.zoomScaleCancel).toHaveBeenCalled();
    expect(document.activeElement).not.toBe(zoom);
  });
});
