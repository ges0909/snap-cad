import type { GeometryEntityData, Point2D } from '../storage/DocumentSchema';
import type { Vector2 } from '../math/Vector2';
import { distance, equals } from '../math/Vector2';
import { anglesCoincide } from '../storage/serialization';

export type DrawingTool = 'line' | 'polyline' | 'rectangle' | 'circle' | 'arc';
export interface ExactInput {
  length?: number;
  distance?: number;
  angle?: number;
  width?: number;
  height?: number;
  radius?: number;
  diameter?: number;
}
const toPoint = (value: Vector2): Point2D => ({ x: value.x, y: value.y });
// Largest arc sweep: a full circle (2π) would make endAngle coincide with
// startAngle and render an invisible entity, so clamp just below it.
const MAX_ARC_SWEEP = 2 * Math.PI - 1e-6;

export class DrawingToolMachine {
  private activeTool: DrawingTool = 'line';
  private points: Vector2[] = [];
  private cursor: Vector2 = { x: 0, y: 0 };
  private activePolylineId: string | null = null;
  private counterClockwise = true;

  get tool(): DrawingTool {
    return this.activeTool;
  }
  get isActive(): boolean {
    return this.points.length > 0;
  }
  get pointCount(): number {
    return this.points.length;
  }
  get activeAnchor(): Vector2 | undefined {
    const anchor =
      this.activeTool === 'polyline' ? this.points.at(-1) : this.points[0];
    return anchor ? { ...anchor } : undefined;
  }
  get inputFields(): readonly string[] {
    if (!this.isActive) return [];
    if (this.activeTool === 'line' || this.activeTool === 'polyline')
      return ['length', 'angle'];
    if (this.activeTool === 'rectangle') return ['width', 'height'];
    if (this.activeTool === 'circle') return ['radius', 'diameter'];
    return ['radius', 'angle'];
  }

  setTool(tool: DrawingTool): void {
    this.activeTool = tool;
    this.cancel();
  }
  setArcDirection(counterClockwise: boolean): void {
    this.counterClockwise = counterClockwise;
  }
  updateCursor(point: Vector2): void {
    this.cursor = { ...point };
  }
  replaceFirstPoint(point: Vector2): void {
    if (this.points.length === 1) this.points[0] = { ...point };
  }
  cancel(): void {
    this.points = [];
    this.activePolylineId = null;
  }

  getPoints(): Vector2[] {
    return this.points.map((point) => ({ ...point }));
  }

  // Removes the last vertex of a chain; returns false when no segment exists to remove.
  removeLastSegment(): boolean {
    if (this.activeTool !== 'polyline' || this.points.length < 2) return false;
    this.points.pop();
    return true;
  }

  click(
    point: Vector2,
    layerId: string,
    id: string,
  ): GeometryEntityData | null {
    this.cursor = { ...point };
    if (this.activeTool === 'polyline') this.activePolylineId ??= id;
    const previous = this.points.at(-1);
    // A repeated click at the same point would create a degenerate entity.
    if (previous && equals(previous, point)) return null;
    this.points.push({ ...point });
    if (this.activeTool === 'polyline' && this.points.length >= 2) {
      this.activePolylineId ??= id;
      return {
        id: this.activePolylineId,
        layerId,
        type: 'polyline',
        vertices: this.points.map(toPoint),
        closed: false,
      };
    }
    const required = this.activeTool === 'arc' ? 3 : 2;
    if (this.points.length < required) return null;
    if (this.activeTool === 'line') {
      const start = this.points[this.points.length - 2]!;
      const end = this.points[this.points.length - 1]!;
      this.cancel();
      return {
        id,
        layerId,
        type: 'line',
        start: toPoint(start),
        end: toPoint(end),
      };
    }
    const entity = this.build(this.points, this.activeTool, layerId, id);
    this.cancel();
    return entity;
  }

  commitExact(
    input: ExactInput & { x?: number; y?: number },
    layerId: string,
    id: string,
  ): GeometryEntityData | null {
    if (!this.isActive) {
      if (
        typeof input.x === 'number' &&
        Number.isFinite(input.x) &&
        typeof input.y === 'number' &&
        Number.isFinite(input.y)
      ) {
        this.points = [{ x: input.x, y: input.y }];
      }
      return null;
    }
    const anchor =
      this.activeTool === 'polyline' ? this.points.at(-1)! : this.points[0]!;
    let result: GeometryEntityData | null = null;
    if (this.activeTool === 'line' || this.activeTool === 'polyline') {
      const current = {
        x: this.cursor.x - anchor.x,
        y: this.cursor.y - anchor.y,
      };
      const currentLength = Math.hypot(current.x, current.y);
      const radians =
        input.angle !== undefined
          ? (input.angle * Math.PI) / 180
          : Math.atan2(current.y, current.x);
      const length = input.length ?? currentLength;
      if (length > 0 && Number.isFinite(length) && Number.isFinite(radians)) {
        const end = {
          x: anchor.x + Math.cos(radians) * length,
          y: anchor.y + Math.sin(radians) * length,
        };
        if (this.activeTool === 'polyline') {
          this.activePolylineId ??= id;
          const vertices = [...this.points.map(toPoint), end];
          result = {
            id: this.activePolylineId,
            layerId,
            type: 'polyline',
            vertices,
            closed: false,
          };
          this.points.push(end);
        } else {
          result = { id, layerId, type: 'line', start: toPoint(anchor), end };
          this.points.push(end);
        }
      }
    } else if (this.activeTool === 'rectangle') {
      const dx = this.cursor.x - anchor.x,
        dy = this.cursor.y - anchor.y;
      const width = input.width ?? Math.abs(dx),
        height = input.height ?? Math.abs(dy);
      if (
        width > 0 &&
        height > 0 &&
        Number.isFinite(width) &&
        Number.isFinite(height)
      ) {
        const signedWidth = Math.sign(dx || 1) * width,
          signedHeight = Math.sign(dy || 1) * height;
        result = {
          id,
          layerId,
          type: 'rectangle',
          origin: {
            x: Math.min(anchor.x, anchor.x + signedWidth),
            y: Math.min(anchor.y, anchor.y + signedHeight),
          },
          width,
          height,
        };
      }
    } else if (this.activeTool === 'circle') {
      const radius =
        input.radius ??
        (input.diameter !== undefined
          ? input.diameter / 2
          : distance(anchor, this.cursor));
      if (radius > 0 && Number.isFinite(radius))
        result = {
          id,
          layerId,
          type: 'circle',
          center: toPoint(anchor),
          radius,
        };
    } else if (this.activeTool === 'arc') {
      const radius = input.radius ?? distance(anchor, this.cursor);
      const startAngle = Math.atan2(
        this.cursor.y - anchor.y,
        this.cursor.x - anchor.x,
      );
      const requested = input.angle ?? 90;
      const sweep = Math.min(
        (Math.abs(requested) * Math.PI) / 180,
        MAX_ARC_SWEEP,
      );
      // A negative angle flips the direction instead of sweeping the complementary arc.
      const counterClockwise =
        requested < 0 ? !this.counterClockwise : this.counterClockwise;
      if (
        radius > 0 &&
        Number.isFinite(radius) &&
        Number.isFinite(sweep) &&
        sweep > 0
      ) {
        result = {
          id,
          layerId,
          type: 'arc',
          center: toPoint(anchor),
          radius,
          startAngle,
          endAngle: startAngle + (counterClockwise ? sweep : -sweep),
          counterClockwise,
        };
      }
    }
    if (
      result &&
      (this.activeTool === 'line' ||
        this.activeTool === 'rectangle' ||
        this.activeTool === 'circle' ||
        this.activeTool === 'arc')
    )
      this.cancel();
    return result;
  }

  preview(layerId: string, id = 'preview'): GeometryEntityData | null {
    if (!this.isActive) return null;
    if (this.activeTool === 'arc' && this.points.length === 1) {
      const radius = distance(this.points[0]!, this.cursor);
      return radius > 0
        ? {
            id,
            layerId,
            type: 'circle',
            center: toPoint(this.points[0]!),
            radius,
          }
        : null;
    }
    if (this.activeTool === 'line') {
      const start = this.points.at(-1)!;
      if (distance(start, this.cursor) === 0) return null;
      return {
        id,
        layerId,
        type: 'line',
        start: toPoint(start),
        end: toPoint(this.cursor),
      };
    }
    const points = [...this.points, this.cursor];
    return this.build(points, this.activeTool, layerId, id);
  }

  private build(
    points: readonly Vector2[],
    tool: DrawingTool,
    layerId: string,
    id: string,
  ): GeometryEntityData | null {
    const start = points[0]!;
    const end = points.at(-1)!;
    if (tool === 'polyline') {
      if (points.length < 2) return null;
      return {
        id,
        layerId,
        type: 'polyline',
        vertices: points.map(toPoint),
        closed: false,
      };
    }
    if (tool === 'rectangle') {
      const width = Math.abs(end.x - start.x),
        height = Math.abs(end.y - start.y);
      if (width === 0 || height === 0) return null;
      return {
        id,
        layerId,
        type: 'rectangle',
        origin: { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
        width,
        height,
      };
    }
    if (tool === 'circle') {
      const radius = distance(start, end);
      return radius > 0
        ? { id, layerId, type: 'circle', center: toPoint(start), radius }
        : null;
    }
    if (points.length < 3) return null;
    const arcStart = points[1]!;
    const radius = distance(start, arcStart);
    if (radius <= 0) return null;
    const startAngle = Math.atan2(
      arcStart.y - start.y,
      arcStart.x - start.x,
    );
    const endAngle = Math.atan2(end.y - start.y, end.x - start.x);
    // A zero-sweep arc renders nothing and is rejected by document validation.
    if (anglesCoincide(startAngle, endAngle)) return null;
    return {
      id,
      layerId,
      type: 'arc',
      center: toPoint(start),
      radius,
      startAngle,
      endAngle,
      counterClockwise: this.counterClockwise,
    };
  }
}
