import { type Curve, constantCurve, constantPiece } from './curve';
import { type Interval, mergeIntervals } from './merge-intervals';
import type { TimeRange } from './types';
import type { ApplyEdit } from './undo-stack';

export interface AutomationPoint {
  readonly id: string;
  timeMs: number;
  value: number;
}

export type InterpolationType = 'linear' | 'smooth' | 'step';

/**
 * The part of a smooth transition, from 0 to 1, that is left between two points after cutting the
 * audio between them.
 */
interface TransitionPart {
  next: AutomationPoint;
  from: number;
  to: number;
}

interface AutomationState {
  points: { point: AutomationPoint; timeMs: number; value: number }[];
  transitionParts: Map<AutomationPoint, TransitionPart>;
  interpolation: InterpolationType;
}

/** A value that changes between points, in the time of the clip. */
export class Automation {
  /** Sorted by time. Two points at the same time are a jump from the first value to the second. */
  private points: AutomationPoint[] = [];
  /** By the first of the two points. Not used if the next point is not the same any more. */
  private transitionParts: Map<AutomationPoint, TransitionPart> = new Map();
  private interpolation: InterpolationType = 'linear';
  private applyEdit: ApplyEdit;
  private onChange?: () => void;

  /** Without `applyEdit`, the changes are not added to any history. */
  constructor(applyEdit: ApplyEdit = (_description, execute) => execute(), onChange?: () => void) {
    this.applyEdit = applyEdit;
    this.onChange = onChange;
  }

  /** Dragging the point just after adding it is part of the same step of the history. */
  addPoint(timeMs: number, value: number): AutomationPoint {
    const point = createPoint(timeMs, value);
    this.insertPoints([point], getUpdateKey(point.id, { timeMs, value }));
    return point;
  }

  /** Adds all of them in one step of the history, and returns them in the same order. */
  addPoints(points: readonly Omit<AutomationPoint, 'id'>[]): AutomationPoint[] {
    const added = points.map(({ timeMs, value }) => createPoint(timeMs, value));
    if (added.length > 0) this.insertPoints(added);
    return added;
  }

  private insertPoints(points: AutomationPoint[], mergeKey?: string): void {
    this.edit(
      'add-automation-point',
      () => {
        this.points.push(...points);
        this.sortPoints();
      },
      mergeKey,
    );
  }

  removePoint(pointId: string): void {
    if (!this.findPoint(pointId)) return;
    this.edit('remove-automation-point', () => {
      this.points = this.points.filter(({ id }) => id !== pointId);
    });
  }

  updatePoint(pointId: string, updates: { timeMs?: number; value?: number }): void {
    const point = this.findPoint(pointId);
    if (!point) return;
    const { timeMs = point.timeMs, value = point.value } = updates;
    if (timeMs === point.timeMs && value === point.value) return;

    this.edit(
      'update-automation-point',
      () => {
        Object.assign(point, { timeMs, value });
        this.sortPoints();
      },
      getUpdateKey(pointId, updates),
    );
  }

  getPoints(): AutomationPoint[] {
    return [...this.points];
  }

  getValueAtTime(timeMs: number): number {
    const points = this.points;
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
    return this.interpolate(before, after, timeMs);
  }

  setInterpolation(type: InterpolationType): void {
    if (type === this.interpolation) return;
    this.edit('change-interpolation', () => {
      this.interpolation = type;
    });
  }

  clear(): void {
    if (this.points.length === 0) return;
    this.edit('clear-automation', () => {
      this.points = [];
    });
  }

  /** The current values, which later changes do not affect. Null without points. */
  toCurve(): Curve | null {
    const first = this.points.at(0);
    const last = this.points.at(-1);
    if (!first || !last) return null;

    const snapshot = new Automation();
    snapshot.copyFrom(this);
    const { points } = snapshot;
    const pieces = points.slice(1).flatMap((after, i) => {
      const before = points[i];
      const startMs = before.timeMs;
      if (after.timeMs === startMs) return [];
      if (snapshot.isFlat(before, after)) return [constantPiece(startMs, before.value)];
      const shape = snapshot.interpolation === 'linear' ? ('linear' as const) : ('curved' as const);
      const valueAt = (timeMs: number) => snapshot.interpolate(before, after, timeMs);
      return [{ startMs, shape, valueAt }];
    });
    return [...constantCurve(first.value), ...pieces, constantPiece(last.timeMs, last.value)];
  }

  /** Replaces everything with a copy of another automation. Does not notify. */
  copyFrom(source: Automation): void {
    const copies = new Map(
      source.points.map((point) => [point, createPoint(point.timeMs, point.value)]),
    );
    this.points = [...copies.values()];
    this.interpolation = source.interpolation;
    this.transitionParts = new Map();
    for (const [point, part] of source.transitionParts) {
      const copy = copies.get(point);
      const next = copies.get(part.next);
      if (copy && next) this.transitionParts.set(copy, { ...part, next });
    }
  }

  /**
   * Keeps the values on the same audio when those ranges of the clip are removed. Returns a
   * function that restores the points as they were.
   */
  removeTime(ranges: readonly TimeRange[]): () => void {
    if (this.points.length === 0) return () => {};

    const previous = this.getState();
    const removed = mergeIntervals(ranges.map((r) => [r.startMs, r.endMs]));
    // From the last one, so the times of the ones before it do not change.
    for (const interval of removed.reverse()) this.removeInterval(interval);
    this.onChange?.();

    return () => {
      this.setState(previous);
      this.onChange?.();
    };
  }

  private removeInterval([startMs, endMs]: Interval): void {
    const start = Math.max(0, startMs);
    if (endMs <= start) return;

    // With several points at one edge, the audio that is kept only reaches the nearest one.
    const countUntil = (isAfter: (timeMs: number) => boolean) => {
      const index = this.points.findIndex(({ timeMs }) => isAfter(timeMs));
      return index === -1 ? this.points.length : index;
    };
    const pointsBefore = countUntil((timeMs) => timeMs >= start);
    const pointsUntilEnd = countUntil((timeMs) => timeMs > endMs);
    const isPointAtStart = this.points[pointsBefore]?.timeMs === start;
    const isPointAtEnd = this.points[pointsUntilEnd - 1]?.timeMs === endMs;
    const before = this.points.slice(0, pointsBefore + (isPointAtStart ? 1 : 0));
    const after = this.points.slice(pointsUntilEnd - (isPointAtEnd ? 1 : 0));

    const isValueKept =
      before.length + after.length === this.points.length &&
      this.isFlat(before.at(-1), after.at(0));
    if (!isValueKept) {
      const isAudioAfter = Number.isFinite(endMs);
      if (isAudioAfter && !isPointAtEnd) after.unshift(this.createCurveStart(endMs));
      if (start === 0) before.length = 0;
      else if (!isPointAtStart) before.push(this.createCurveEnd(start));
    }

    for (const point of after) point.timeMs = Math.max(start, point.timeMs - (endMs - start));
    this.points = [...before, ...after];
  }

  /** Creates the point that ends the curve before a time, without changing its shape. */
  private createCurveEnd(timeMs: number): AutomationPoint {
    const point = createPoint(timeMs, this.getValueAtTime(timeMs));
    const segment = this.findSegment(timeMs);
    if (segment) {
      const { before, from, middle } = segment;
      this.transitionParts.set(before, { next: point, from, to: middle });
    }
    return point;
  }

  /** Creates the point that starts the curve after a time, without changing its shape. */
  private createCurveStart(timeMs: number): AutomationPoint {
    const point = createPoint(timeMs, this.getValueAtTime(timeMs));
    const segment = this.findSegment(timeMs);
    if (segment) {
      const { next, middle, to } = segment;
      this.transitionParts.set(point, { next, from: middle, to });
    }
    return point;
  }

  /** The points around a time, and the part of the transition between them that it divides. */
  private findSegment(timeMs: number) {
    const nextIndex = this.points.findIndex((point) => point.timeMs > timeMs);
    const before = this.points[nextIndex - 1];
    if (!before) return null;

    const next = this.points[nextIndex];
    const { from, to } = this.getTransitionPart(before, next);
    const progress = (timeMs - before.timeMs) / (next.timeMs - before.timeMs);
    return { before, next, from, middle: from + (to - from) * progress, to };
  }

  private getTransitionPart(before: AutomationPoint, after: AutomationPoint) {
    const part = this.transitionParts.get(before);
    return part?.next === after ? part : { from: 0, to: 1 };
  }

  /** Without one of the points, the value is the one of the other. */
  private isFlat(before?: AutomationPoint, after?: AutomationPoint): boolean {
    if (!before || !after) return true;
    return this.interpolation === 'step' || before.value === after.value;
  }

  private interpolate(before: AutomationPoint, after: AutomationPoint, timeMs: number): number {
    const t = (timeMs - before.timeMs) / (after.timeMs - before.timeMs);
    const change = after.value - before.value;
    switch (this.interpolation) {
      case 'smooth': {
        const { from, to } = this.getTransitionPart(before, after);
        const start = smoothStep(from);
        const progress = smoothStep(from + (to - from) * t) - start;
        return before.value + (change * progress) / (smoothStep(to) - start);
      }
      case 'step':
        return before.value;
      default:
        return before.value + change * t;
    }
  }

  private findPoint(pointId: string): AutomationPoint | undefined {
    return this.points.find(({ id }) => id === pointId);
  }

  private sortPoints(): void {
    this.points.sort((a, b) => a.timeMs - b.timeMs);
  }

  /** Applies a change and records it. Undoing and redoing it restores the points of each moment. */
  private edit(description: string, change: () => void, mergeKey?: string): void {
    const previous = this.getState();
    let changed: AutomationState | null = null;
    this.applyEdit(
      description,
      () => {
        if (changed) this.setState(changed);
        else change();
        changed ??= this.getState();
        this.onChange?.();
      },
      () => {
        this.setState(previous);
        this.onChange?.();
      },
      mergeKey,
    );
  }

  private getState(): AutomationState {
    return {
      points: this.points.map((point) => ({ point, timeMs: point.timeMs, value: point.value })),
      transitionParts: new Map(this.transitionParts),
      interpolation: this.interpolation,
    };
  }

  private setState({ points, transitionParts, interpolation }: AutomationState): void {
    this.points = points.map(({ point, timeMs, value }) => Object.assign(point, { timeMs, value }));
    this.transitionParts = new Map(transitionParts);
    this.interpolation = interpolation;
  }
}

function createPoint(timeMs: number, value: number): AutomationPoint {
  return { id: `ap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, timeMs, value };
}

/** Consecutive updates of the same properties of a point are a single step. */
function getUpdateKey(pointId: string, updates: { timeMs?: number; value?: number }): string {
  return `${pointId}:${Object.keys(updates).join()}`;
}

function smoothStep(t: number): number {
  return 3 * t * t - 2 * t * t * t;
}
