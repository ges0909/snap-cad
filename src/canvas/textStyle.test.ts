import { describe, expect, it } from 'vitest';
import { getCanvasTextStyle } from './textStyle';

function canvasWithVariables(
  variables: Record<string, string>,
): HTMLCanvasElement {
  return {
    ownerDocument: {
      defaultView: {
        getComputedStyle: () => ({
          getPropertyValue: (name: string) => variables[name] ?? '',
        }),
      },
    },
  } as unknown as HTMLCanvasElement;
}

describe('getCanvasTextStyle', () => {
  it('uses the computed UI font size and family', () => {
    const canvas = canvasWithVariables({
      '--sl-font-sm': '13px',
      '--sl-font-ui': 'Inter, sans-serif',
    });
    expect(getCanvasTextStyle(canvas, '--sl-font-sm', 12)).toEqual({
      font: '13px Inter, sans-serif',
      scale: 13 / 12,
    });
  });

  it('falls back to the standard canvas font without computed styles', () => {
    const canvas = {} as HTMLCanvasElement;
    expect(getCanvasTextStyle(canvas, '--sl-font-xs', 11)).toEqual({
      font: '11px Inter, ui-sans-serif, system-ui, sans-serif',
      scale: 1,
    });
  });
});
