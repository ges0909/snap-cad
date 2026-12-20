import type { ArcEntityData, CircleEntityData, LineEntityData, RectangleEntityData } from '../storage/DocumentSchema';
import { add, fromAngle, midpoint, rotate, type Vector2 } from '../math/Vector2';
import { entityBounds, point, rectangleCorners, type Bounds } from './geometry';

export class Line {
  constructor(readonly data: LineEntityData) {}
  get start(): Vector2 { return point(this.data.start); }
  get end(): Vector2 { return point(this.data.end); }
  get midpoint(): Vector2 { return midpoint(this.start, this.end); }
  get bounds(): Bounds { return entityBounds(this.data); }
}

export class Circle {
  constructor(readonly data: CircleEntityData) {}
  get center(): Vector2 { return point(this.data.center); }
  get radius(): number { return this.data.radius; }
  get bounds(): Bounds { return entityBounds(this.data); }
  pointAt(radians: number): Vector2 { return add(this.center, fromAngle(radians, this.radius)); }
}

export class Arc {
  constructor(readonly data: ArcEntityData) {}
  get center(): Vector2 { return point(this.data.center); }
  get start(): Vector2 { return this.pointAt(this.data.startAngle); }
  get end(): Vector2 { return this.pointAt(this.data.endAngle); }
  get midpoint(): Vector2 {
    const tau = Math.PI * 2;
    const sweep = this.data.counterClockwise === false
      ? -(((this.data.startAngle - this.data.endAngle) % tau + tau) % tau)
      : (((this.data.endAngle - this.data.startAngle) % tau + tau) % tau);
    return this.pointAt(this.data.startAngle + sweep / 2);
  }
  get bounds(): Bounds { return entityBounds(this.data); }
  pointAt(radians: number): Vector2 { return add(this.center, fromAngle(radians, this.data.radius)); }
}

export class Rectangle {
  constructor(readonly data: RectangleEntityData) {}
  get corners(): Vector2[] { return rectangleCorners(this.data.origin, this.data.width, this.data.height, this.data.rotation); }
  get bounds(): Bounds { return entityBounds(this.data); }
  get edges(): [Vector2, Vector2][] {
    const corners = this.corners;
    return corners.map((corner, i) => [corner, corners[(i + 1) % corners.length]!]);
  }
}
