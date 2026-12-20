import { describe, expect, it } from 'vitest';
import { createDefaultLayer, LayerManager } from './LayerManager';

describe('LayerManager', () => {
  it('starts with the default layer and copies returned values', () => {
    const manager = new LayerManager();
    expect(manager.activeLayer.name).toBe('Layer 0');
    const copy = manager.activeLayer;
    copy.name = 'mutated';
    expect(manager.activeLayer.name).toBe('Layer 0');
  });

  it('updates and switches active layers', () => {
    const manager = new LayerManager();
    manager.add({ ...createDefaultLayer('other'), name: 'Other' });
    manager.update('other', { visible: false });
    manager.setActive('other');
    expect(manager.activeLayer.visible).toBe(false);
    expect(manager.activeLayerId).toBe('other');
  });

  it('prevents removing the last layer and selects a remaining layer on removal', () => {
    const manager = new LayerManager();
    expect(() => manager.remove('layer-0')).toThrow();
    manager.add(createDefaultLayer('other'));
    manager.setActive('other');
    manager.remove('other');
    expect(manager.activeLayerId).toBe('layer-0');
  });
});
