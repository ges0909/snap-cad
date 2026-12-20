import type { LayerData } from '../storage/DocumentSchema';

export function createDefaultLayer(id = 'layer-0'): LayerData {
  return { id, name: 'Layer 0', color: '#e2e8f0', lineWidth: 1, lineStyle: 'solid', visible: true, locked: false };
}

export class LayerManager {
  private readonly layers = new Map<string, LayerData>();
  private activeId: string;

  constructor(layers: readonly LayerData[] = [createDefaultLayer()], activeLayerId?: string) {
    for (const layer of layers) this.layers.set(layer.id, { ...layer });
    if (this.layers.size === 0) this.layers.set('layer-0', createDefaultLayer());
    this.activeId = activeLayerId && this.layers.has(activeLayerId) ? activeLayerId : this.layers.keys().next().value!;
  }

  get activeLayerId(): string { return this.activeId; }
  get activeLayer(): LayerData { return this.get(this.activeId)!; }
  getAll(): LayerData[] { return [...this.layers.values()].map(layer => ({ ...layer })); }
  get(id: string): LayerData | undefined {
    const layer = this.layers.get(id);
    return layer ? { ...layer } : undefined;
  }

  add(layer: LayerData): void {
    if (!layer.id || this.layers.has(layer.id)) throw new Error(`Layer id already exists: ${layer.id}`);
    this.layers.set(layer.id, { ...layer });
  }

  update(id: string, changes: Partial<Omit<LayerData, 'id'>>): void {
    const current = this.layers.get(id);
    if (!current) throw new Error(`Unknown layer: ${id}`);
    this.layers.set(id, { ...current, ...changes, id });
  }

  setActive(id: string): void {
    if (!this.layers.has(id)) throw new Error(`Unknown layer: ${id}`);
    this.activeId = id;
  }

  remove(id: string): void {
    if (!this.layers.has(id)) return;
    if (this.layers.size === 1) throw new Error('Cannot remove the last layer');
    this.layers.delete(id);
    if (this.activeId === id) this.activeId = this.layers.keys().next().value!;
  }
}
