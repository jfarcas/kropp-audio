import { type Curve, getCurveValue, isConstant } from './curve';

/** The browser processes the audio in blocks of this size. */
export const BLOCK_SAMPLES = 128;

/** How far ahead the curves are scheduled. A loop has no end, so they cannot be complete. */
export const SCHEDULED_SECONDS = 10;

/** A change starts a bit later, because the audio thread is ahead of the time of the context. */
const CHANGE_MARGIN_SECONDS = 0.02;
/** An instant change would click. */
const CHANGE_SECONDS = 0.02;

/**
 * The changes are scheduled this part of a sample before the one where they are heard. They arrive
 * in time for it, and a browser that rounds the times to whole samples does not move them.
 */
const EARLY_SAMPLES = 0.01;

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
  private sampleRate: number;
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
    this.sampleRate = sampleRate;
    this.scheduledUntil = this.toEventTime(clock.startTime);
    this.lastValue = this.getValueAt(this.scheduledUntil);
    param.setValueAtTime(this.lastValue, this.scheduledUntil);
  }

  scheduleUntil(untilTime: number): void {
    const time = this.toEventTime(untilTime);
    while (this.scheduledUntil < time) {
      const from = this.scheduledUntil;
      const changeEnd = this.toEventTime(this.change.startTime + CHANGE_SECONDS);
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

    const time = this.toEventTime(this.getChangeTime(now + CHANGE_MARGIN_SECONDS));
    const value = this.getValueAt(time);
    this.curve = curve;
    this.change = { startTime: time, difference: 0 };
    if (!this.changesAtOnce) this.change.difference = value - this.getValueAt(time);

    this.param.cancelScheduledValues(time);
    this.rampTo(value, time);
    this.scheduledUntil = time;
    this.scheduleUntil(time + SCHEDULED_SECONDS);
  }

  /** What changes at once has to do it at the start of a block, when all the nodes can change. */
  private getChangeTime(earliest: number): number {
    if (!this.changesAtOnce) return earliest;
    const blockSeconds = BLOCK_SAMPLES / this.sampleRate;
    return Math.ceil(earliest / blockSeconds) * blockSeconds;
  }

  private toEventTime(time: number): number {
    return Math.max(0, Math.round(time * this.sampleRate) - EARLY_SAMPLES) / this.sampleRate;
  }

  private toSample(seconds: number): number {
    return Math.round(seconds * this.sampleRate) / this.sampleRate;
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
    const clipStart = this.toSample(startTime) - this.toSample(startMs / 1000);
    if (!loop) return { startTime: clipStart, endTime: Number.POSITIVE_INFINITY };

    const loopSeconds = (loop.endMs - loop.startMs) / 1000;
    const loopStart = clipStart + this.toSample(loop.startMs / 1000);
    const getPassStart = (pass: number) => loopStart + pass * loopSeconds;
    let pass = Math.max(0, Math.floor((time - loopStart) / loopSeconds));
    // Its events can be a bit before it.
    if (time >= this.toEventTime(getPassStart(pass + 1))) pass++;
    return {
      startTime: clipStart + pass * loopSeconds,
      endTime: this.toEventTime(getPassStart(pass + 1)),
    };
  }

  /** Schedules the pieces between two times of a pass, whose clip starts at `clipStart`. */
  private schedulePass(clipStart: number, from: number, to: number): void {
    const toClipMs = (time: number) => (time - clipStart) * 1000;

    this.curve.forEach(({ startMs, shape, valueAt }, i) => {
      const pieceStart = this.toEventTime(clipStart + startMs / 1000);
      const nextStartMs = this.curve[i + 1]?.startMs ?? Number.POSITIVE_INFINITY;
      const pieceEnd = this.toEventTime(clipStart + nextStartMs / 1000);
      const start = Math.max(from, pieceStart);
      const end = Math.min(to, pieceEnd);
      if (end <= start) return;

      const valueAtTime = (time: number) => valueAt(toClipMs(time)) + this.getDifferenceAt(time);
      this.jumpTo(valueAtTime(start), start);
      if (shape === 'curved') {
        const stepMs = Math.max((nextStartMs - startMs) / CURVED_STEPS, 1000 / this.sampleRate);
        const firstStep = Math.floor((toClipMs(start) - startMs) / stepMs) + 1;
        for (let step = Math.max(1, firstStep); ; step++) {
          const time = this.toEventTime(clipStart + (startMs + step * stepMs) / 1000);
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
