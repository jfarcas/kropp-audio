export interface AutomationPoint {
  readonly id: string;
  timeMs: number;
  value: number;
}

export type InterpolationType = 'linear' | 'smooth' | 'step';

export class Automation {
  private points: Map<string, AutomationPoint> = new Map();
  private order: string[] = [];
  private interpolation: InterpolationType = 'linear';

  addPoint(timeMs: number, value: number): AutomationPoint {
    const id = `ap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const point: AutomationPoint = { id, timeMs, value };
    this.points.set(id, point);
    this.order.push(id);
    this.sortPoints();
    return point;
  }

  removePoint(pointId: string): void {
    this.points.delete(pointId);
    this.order = this.order.filter((id) => id !== pointId);
  }

  updatePoint(pointId: string, updates: { timeMs?: number; value?: number }): void {
    const point = this.points.get(pointId);
    if (!point) return;
    if (updates.timeMs !== undefined) point.timeMs = updates.timeMs;
    if (updates.value !== undefined) point.value = updates.value;
    if (updates.timeMs !== undefined) this.sortPoints();
  }

  getPoints(): AutomationPoint[] {
    return this.order
      .map((id) => this.points.get(id))
      .filter((p): p is AutomationPoint => p !== undefined);
  }

  getValueAtTime(timeMs: number): number {
    const points = this.getPoints();
    if (points.length === 0) return 1.0;
    if (points.length === 1) return points[0].value;
    if (timeMs <= points[0].timeMs) return points[0].value;
    if (timeMs >= points[points.length - 1].timeMs) return points[points.length - 1].value;

    let before = points[0];
    let after = points[points.length - 1];
    for (let i = 0; i < points.length - 1; i++) {
      if (points[i].timeMs <= timeMs && points[i + 1].timeMs >= timeMs) {
        before = points[i];
        after = points[i + 1];
        break;
      }
    }

    const t = (timeMs - before.timeMs) / (after.timeMs - before.timeMs);
    switch (this.interpolation) {
      case 'smooth':
        return before.value + (after.value - before.value) * (3 * t * t - 2 * t * t * t);
      case 'step':
        return before.value;
      default:
        return before.value + (after.value - before.value) * t;
    }
  }

  setInterpolation(type: InterpolationType): void {
    this.interpolation = type;
  }

  clear(): void {
    this.points.clear();
    this.order = [];
  }

  private sortPoints(): void {
    this.order.sort((a, b) => {
      const pa = this.points.get(a);
      const pb = this.points.get(b);
      return (pa?.timeMs ?? 0) - (pb?.timeMs ?? 0);
    });
  }
}
