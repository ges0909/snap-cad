import RBush from 'rbush';
import type { Bounds } from '../entities/geometry';

export interface SpatialItem<T> extends Bounds {
  value: T;
}

/** R-Tree wrapper used for viewport and hit-test candidate queries. */
export class SpatialIndex<T> {
  private readonly tree = new RBush<SpatialItem<T>>();
  private readonly byValue = new Map<T, SpatialItem<T>>();

  load(items: readonly SpatialItem<T>[]): void {
    this.tree.clear();
    this.byValue.clear();
    const copies = items.map((item) => ({ ...item }));
    for (const item of copies) this.byValue.set(item.value, item);
    this.tree.load(copies);
  }

  insert(item: SpatialItem<T>): void {
    this.remove(item.value);
    const copy = { ...item };
    this.byValue.set(copy.value, copy);
    this.tree.insert(copy);
  }

  remove(value: T): void {
    const item = this.byValue.get(value);
    if (!item) return;
    this.tree.remove(item);
    this.byValue.delete(value);
  }

  clear(): void {
    this.tree.clear();
    this.byValue.clear();
  }
  all(): T[] {
    return this.tree.all().map((item) => item.value);
  }
  search(area: Bounds): T[] {
    return this.tree.search(area).map((item) => item.value);
  }
}
