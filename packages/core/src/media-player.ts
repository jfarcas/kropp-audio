import { changeSmoothly, isAudible } from './audio-graph';
import type { Clip } from './clip';
import { getCurveValue } from './curve';
import { ElementClock } from './element-clock';
import type { MediaAudio } from './media-audio';
import type { Track } from './track';
import { getTrackSound } from './track-sound';
import type { TimeRange } from './types';

/** How long before the end of a stretch its silence is scheduled. */
const CLOSE_AHEAD_SECONDS = 0.5;
/**
 * In Firefox, the element can be up to a block of audio ahead of the position it gives. Without this
 * margin, the start of the removed audio would be heard.
 */
const POSITION_ERROR_SECONDS = 0.012;
/** With a later estimate, up to this difference, the position was read late. */
const MAX_READING_DELAY_SECONDS = 0.05;
/** The sound goes and comes gradually around a jump. An instant change would click. */
const GATE_SECONDS = 0.005;
/** The element is not moved for less than this. */
const MIN_JUMP_MS = 1;

interface MediaPlayerOptions {
  /** What is played, in time of the clip and in order. The last one can go on after the clip. */
  ranges: readonly TimeRange[];
  loop: boolean;
  /** The audio cannot start or does not arrive. The player has already stopped. */
  onError: (error: Error) => void;
}

/** Audio that is played without jumps, in time of the clip. */
interface Stretch extends TimeRange {
  /** Where it starts in the audio of the element. */
  sourceStartMs: number;
}

/**
 * Plays what the clip of a track keeps of its audio, with its media element. At each cut, the
 * element jumps over the removed audio. The element decides the position, because it waits when the
 * audio has not arrived yet.
 */
export class MediaPlayer {
  /** The level of the track. */
  private readonly gain: GainNode;
  /** Silences the audio that the element plays after a cut, until it jumps. */
  private readonly gate: GainNode;
  /** Time of the audio context at which the gate is closed for the next jump. */
  private gateClosedAt: number | null = null;
  private readonly clock = new ElementClock();
  private level: number;
  private clip: Clip | null = null;
  private stretches: Stretch[] = [];
  private stretch: Stretch | null = null;
  private isStopped = false;
  private _isFinished = false;

  constructor(
    readonly track: Track,
    private readonly audio: MediaAudio,
    destination: AudioNode,
    private readonly options: MediaPlayerOptions,
  ) {
    const { element } = audio;
    // After a failure, an element does not play again until it is loaded again.
    if (element.error) element.load();
    element.addEventListener('error', this.handleError);
    element.addEventListener('seeked', this.handleSeeked);

    this.gate = new GainNode(destination.context, { gain: 0 });
    this.followClip();
    this.level = this.getLevel();
    this.gain = new GainNode(destination.context, { gain: this.level });
    this.gate.connect(this.gain).connect(destination);
    audio.connect(this.gate);
  }

  private handleError = () =>
    this.fail(new Error('The audio does not arrive', { cause: this.audio.element.error }));

  private handleSeeked = () => {
    // Another seek can have started since.
    if (this.audio.element.seeking) return;
    const { currentTime } = this.gate.context;
    this.gate.gain.setValueAtTime(0, currentTime);
    this.gate.gain.linearRampToValueAtTime(1, currentTime + GATE_SECONDS);
  };

  private fail(error: Error): void {
    // Stopping also makes `play` fail when it had not finished starting.
    if (this.isStopped) return;
    this.stop();
    this.options.onError(error);
  }

  /** In time of the clip. */
  get positionMs(): number {
    if (!this.stretch) return this.options.ranges[0].startMs;
    const { startMs, endMs, sourceStartMs } = this.stretch;
    const timeMs = startMs + this.audio.element.currentTime * 1000 - sourceStartMs;
    return Math.max(startMs, Math.min(timeMs, endMs));
  }

  /** A loop only finishes when an edit leaves it without audio. */
  get isFinished(): boolean {
    return this._isFinished;
  }

  /** Has to be called often while it plays, to follow the track, to jump and to repeat. */
  update(): void {
    if (this.track.getClip() !== this.clip) this.followClip();
    this.followElement();

    const level = this.getLevel();
    if (level === this.level) return;
    this.level = level;
    changeSmoothly(this.gain, this.gain.gain, level);
  }

  /** Continues at the same time of the clip after an edit, which can have other audio there. */
  private followClip(): void {
    const timeMs = this.positionMs;
    this.clip = this.track.getClip();
    this.stretches = this.clip ? getStretches(this.clip, this.options.ranges) : [];
    this.playFrom(timeMs);
  }

  private followElement(): void {
    const { element } = this.audio;
    if (this._isFinished || !this.stretch) return;
    // The audio can be a little shorter than its peaks say.
    if (element.ended) {
      this.playFrom(Number.POSITIVE_INFINITY);
      return;
    }

    const { startMs, endMs, sourceStartMs } = this.stretch;
    const { currentTime } = this.gate.context;
    const elementSeconds = this.clock.read(element.currentTime, currentTime);
    const remainingSeconds = (sourceStartMs + endMs - startMs) / 1000 - elementSeconds;
    if (remainingSeconds <= 0) this.playFrom(endMs);
    else if (remainingSeconds < CLOSE_AHEAD_SECONDS) {
      this.closeGate(currentTime + remainingSeconds - POSITION_ERROR_SECONDS);
    }
  }

  private playFrom(timeMs: number): void {
    const { ranges, loop } = this.options;
    const target = this.findAudio(timeMs) ?? (loop ? this.findAudio(ranges[0].startMs) : null);
    this._isFinished = target === null;
    if (!target) return;

    this.stretch = target.stretch;
    const { element } = this.audio;
    const isThere = Math.abs(element.currentTime * 1000 - target.sourceMs) < MIN_JUMP_MS;
    if (isThere && !element.paused) {
      this.keepGateOpen();
      return;
    }
    this.gate.gain.cancelScheduledValues(0);
    this.gate.gain.setValueAtTime(0, this.gate.context.currentTime);
    this.gateClosedAt = null;
    element.currentTime = target.sourceMs / 1000;
    this.clock.reset(element.currentTime);
    element.play().catch((error) => this.fail(error));
  }

  /** The first audio that is played from a time of the clip. */
  private findAudio(timeMs: number): { stretch: Stretch; sourceMs: number } | null {
    const stretch = this.stretches.find(({ endMs }) => endMs > timeMs);
    if (!stretch) return null;
    const sourceMs = stretch.sourceStartMs + Math.max(0, timeMs - stretch.startMs);
    return { stretch, sourceMs };
  }

  /**
   * Has to be called until the jump, because the first estimate can be wrong. The position of the
   * element can be read late while the page is busy, and the element can stop to wait for its audio.
   */
  private closeGate(contextTime: number): void {
    const previousTime = this.gateClosedAt ?? Number.POSITIVE_INFINITY;
    const laterSeconds = contextTime - previousTime;
    if (laterSeconds >= 0 && laterSeconds < MAX_READING_DELAY_SECONDS) return;
    this.gateClosedAt = contextTime;
    const { gain, context } = this.gate;
    const startTime = Math.max(context.currentTime, contextTime - GATE_SECONDS);
    gain.cancelScheduledValues(Math.min(startTime, previousTime - GATE_SECONDS));
    gain.setValueAtTime(1, startTime);
    gain.linearRampToValueAtTime(0, contextTime);
  }

  /** For when an edit takes away the jump that was about to happen. */
  private keepGateOpen(): void {
    if (this.gateClosedAt === null) return;
    this.gateClosedAt = null;
    this.gate.gain.cancelScheduledValues(0);
    this.gate.gain.setValueAtTime(1, this.gate.context.currentTime);
  }

  /** The one of the track at the current position, with its fades. */
  private getLevel(): number {
    if (!this.clip) return 0;
    const { level } = getTrackSound(this.track, this.clip, isAudible(this.track, [this.track]));
    return getCurveValue(level, this.positionMs);
  }

  stop(): void {
    const { element } = this.audio;
    this.isStopped = true;
    element.removeEventListener('error', this.handleError);
    element.removeEventListener('seeked', this.handleSeeked);
    element.pause();
    this.audio.disconnect();
    this.gate.disconnect();
    this.gain.disconnect();
  }
}

function getStretches(clip: Clip, ranges: readonly TimeRange[]): Stretch[] {
  return ranges.flatMap((range) => {
    let { startMs } = range;
    return clip
      .keepRanges([range])
      .getOriginalRanges()
      .map((source) => {
        const endMs = startMs + source.endMs - source.startMs;
        const stretch = { startMs, endMs, sourceStartMs: source.startMs };
        startMs = endMs;
        return stretch;
      });
  });
}
