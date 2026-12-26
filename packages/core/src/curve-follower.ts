import { type Curve, getCurveValue, isConstant } from './curve';

/** How far ahead the curves are scheduled. A loop has no end, so they cannot be complete. */
export const SCHEDULED_SECONDS = 10;

/** A change starts a bit later, because the audio thread is ahead of the time of the context. */
const CHANGE_MARGIN_SECONDS = 0.02;
/** An instant change would click. */
const CHANGE_SECONDS = 0.02;

/** The straight lines that draw a curved piece. They stay within 0.004 % of the fades. */
const CURVED_STEPS = 128;

/** What part of a clip sounds at each time of the context. */
export interface ClipClock {
  /** Time of the context at which `startMs` sounds. */
  startTime: number;
  startMs: number;
  /** The part of the clip that repeats after reaching its end. */
  loop?: { startMs: number; endMs: number };
}

/** Makes a parameter of a node follow a curve while the clip sounds. */
export class CurveFollower {
  private param: AudioParam;
  private curve: Curve;
  private clock: ClipClock;
  private changesAtOnce: boolean;
  private sampleSeconds: number;
  /** The pieces change between two samples, so a jump is heard in the right one. */
  private margin: number;
  private scheduledUntil: number;
  private lastValue: number;
  /** The distance to the previous curve, which disappears gradually. */
  private change = { startTime: Number.NEGATIVE_INFINITY, difference: 0 };

  constructor(
    param: AudioParam,
    curve: Curve,
    clock: ClipClock,
    { sampleRate, changesAtOnce = false }: { sampleRate: number; changesAtOnce?: boolean },
  ) {
    this.changesAtOnce = changesAtOnce;
    this.param = param;
    this.curve = curve;
    this.clock = clock;
    this.sampleSeconds = 1 / sampleRate;
    this.margin = this.sampleSeconds / 2;
    this.scheduledUntil = clock.startTime;
    this.lastValue = this.getValueAt(clock.startTime);
    param.setValueAtTime(this.lastValue, clock.startTime);
  }

  scheduleUntil(time: number): void {
    while (this.scheduledUntil < time) {
      const from = this.scheduledUntil;
      const changeEnd = this.change.startTime + CHANGE_SECONDS;
      if (isConstant(this.curve) && from >= changeEnd) {
        this.scheduledUntil = time;
        return;
      }
      const pass = this.getPassAt(from);
      const to = Math.min(time, pass.endTime, from < changeEnd ? changeEnd : time);
      this.schedulePass(pass.startTime, from, to);
      this.scheduledUntil = to;
    }
  }

  /** Schedules more of the curve when there is little left. */
  keepScheduled(now: number): void {
    if (this.scheduledUntil < now + SCHEDULED_SECONDS / 2) {
      this.scheduleUntil(now + SCHEDULED_SECONDS);
    }
  }

  /** Changes to another curve, without clicks unless `changesAtOnce`. */
  follow(curve: Curve, now: number): void {
    if (isConstant(curve) && isConstant(this.curve)) {
      if (getCurveValue(curve, 0) === getCurveValue(this.curve, 0)) return;
    }

    const time = now + CHANGE_MARGIN_SECONDS;
    const value = this.getValueAt(time);
    this.curve = curve;
    this.change = { startTime: time, difference: 0 };
    if (!this.changesAtOnce) this.change.difference = value - this.getValueAt(time);

    this.param.cancelScheduledValues(time);
    this.rampTo(value, time);
    this.scheduledUntil = time;
    this.scheduleUntil(time + SCHEDULED_SECONDS);
  }

  private getValueAt(time: number): number {
    const { startTime } = this.getPassAt(time);
    return getCurveValue(this.curve, (time - startTime) * 1000) + this.getDifferenceAt(time);
  }

  private getDifferenceAt(time: number): number {
    const progress = (time - this.change.startTime) / CHANGE_SECONDS;
    return this.change.difference * Math.max(0, 1 - progress);
  }

  /** The time of the start of the clip in the pass of the loop that sounds at a time. */
  private getPassAt(time: number): { startTime: number; endTime: number } {
    const { startTime, startMs, loop } = this.clock;
    const clipStart = startTime - startMs / 1000;
    if (!loop) return { startTime: clipStart, endTime: Number.POSITIVE_INFINITY };

    const loopSeconds = (loop.endMs - loop.startMs) / 1000;
    const loopStart = clipStart + loop.startMs / 1000;
    // A bit more than the margin, or rounding could give the pass that has just ended.
    const passes = Math.floor((time + this.margin * 1.01 - loopStart) / loopSeconds);
    const elapsed = Math.max(0, passes) * loopSeconds;
    return {
      startTime: clipStart + elapsed,
      endTime: loopStart + elapsed + loopSeconds - this.margin,
    };
  }

  /** Schedules the pieces between two times of a pass, whose clip starts at `clipStart`. */
  private schedulePass(clipStart: number, from: number, to: number): void {
    const toClipMs = (time: number) => (time - clipStart) * 1000;

    this.curve.forEach(({ startMs, shape, valueAt }, i) => {
      const pieceStart = clipStart + startMs / 1000 - this.margin;
      const nextStartMs = this.curve[i + 1]?.startMs ?? Number.POSITIVE_INFINITY;
      const pieceEnd = clipStart + nextStartMs / 1000 - this.margin;
      const start = Math.max(from, pieceStart);
      const end = Math.min(to, pieceEnd);
      if (end <= start) return;

      const valueAtTime = (time: number) => valueAt(toClipMs(time)) + this.getDifferenceAt(time);
      this.jumpTo(valueAtTime(start), start);
      if (shape === 'curved') {
        const stepMs = Math.max((nextStartMs - startMs) / CURVED_STEPS, this.sampleSeconds * 1000);
        const firstStep = Math.floor((toClipMs(start) - startMs) / stepMs) + 1;
        for (let step = Math.max(1, firstStep); ; step++) {
          const time = clipStart + (startMs + step * stepMs) / 1000;
          if (time >= end) break;
          this.rampTo(valueAtTime(time), time);
        }
      }
      this.rampTo(valueAtTime(end), end);
    });
  }

  private jumpTo(value: number, time: number): void {
    if (Math.abs(value - this.lastValue) < 1e-7) return;
    this.param.setValueAtTime(value, time);
    this.lastValue = value;
  }

  private rampTo(value: number, time: number): void {
    this.param.linearRampToValueAtTime(value, time);
    this.lastValue = value;
  }
}
