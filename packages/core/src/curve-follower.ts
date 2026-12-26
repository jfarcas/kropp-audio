import { type Curve, getCurveValue, isConstant } from './curve';
import { getDurationMs } from './played-ranges';
import type { TimeRange } from './types';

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
  /** The parts of the clip that sound, one right after another. `startMs` is in one of them. */
  ranges: readonly TimeRange[];
  /** The ranges repeat after the end of the last one. */
  loop: boolean;
}

/** A range of the clip in the first pass of a loop, or in the only one. */
interface Piece {
  /** Time of the context at which the range starts to sound. */
  time: number;
  /** Time at which the clip would have started, to sound in the range as it does. */
  clipStart: number;
}

/** Makes a parameter of a node follow a curve while the clip sounds. */
export class CurveFollower {
  private param: AudioParam;
  private curve: Curve;
  private loop: boolean;
  private pieces: Piece[];
  private passSeconds: number;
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
    this.sampleRate = sampleRate;
    this.loop = clock.loop;
    this.pieces = this.getPieces(clock);
    this.passSeconds = getDurationMs(clock.ranges) / 1000;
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

  private getPieces({ startTime, startMs, ranges }: ClipClock): Piece[] {
    const first = Math.max(0, ranges.filter((range) => range.startMs <= startMs).length - 1);
    const clipStart = this.toSample(startTime) - this.toSample(startMs / 1000);
    const playedMs = getDurationMs(ranges.slice(0, first));
    let time = clipStart + this.toSample(ranges[first].startMs / 1000) - playedMs / 1000;
    return ranges.map((range) => {
      const piece = { time, clipStart: time - this.toSample(range.startMs / 1000) };
      time += (range.endMs - range.startMs) / 1000;
      return piece;
    });
  }

  /** The time of the start of the clip for the range that sounds at a time, and when it ends. */
  private getPassAt(time: number): { startTime: number; endTime: number } {
    const pieces = this.pieces;
    const passSeconds = this.passSeconds;
    const getPassStart = (pass: number) => pieces[0].time + pass * passSeconds;
    let pass = 0;
    if (this.loop) {
      pass = Math.max(0, Math.floor((time - pieces[0].time) / passSeconds));
      // Its events can be a bit before it.
      if (time >= this.toEventTime(getPassStart(pass + 1))) pass++;
    }

    const passTime = pass * passSeconds;
    let index = pieces.length - 1;
    while (index > 0 && time < this.toEventTime(pieces[index].time + passTime)) index--;

    const startTime = pieces[index].clipStart + passTime;
    if (index < pieces.length - 1) {
      return { startTime, endTime: this.toEventTime(pieces[index + 1].time + passTime) };
    }
    const endTime = this.loop ? this.toEventTime(getPassStart(pass + 1)) : Number.POSITIVE_INFINITY;
    return { startTime, endTime };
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
