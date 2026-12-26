import { changeSmoothly, isAudible } from './audio-graph';
import { getCurveValue } from './curve';
import type { MediaAudio } from './media-audio';
import type { Track } from './track';
import { getTrackSound } from './track-sound';
import type { TimeRange } from './types';

interface MediaPlayerOptions {
  /** In time of the audio. */
  range: TimeRange;
  loop: boolean;
  /** The audio cannot start or does not arrive. The player has already stopped. */
  onError: (error: Error) => void;
}

/**
 * Plays the audio of a track with its media element. The element decides the position, because it
 * waits when the audio has not arrived yet.
 */
export class MediaPlayer {
  private readonly gain: GainNode;
  private level: number;
  private isStopped = false;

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

    this.startAt(options.range.startMs);
    this.level = this.getLevel();
    this.gain = new GainNode(destination.context, { gain: this.level });
    this.gain.connect(destination);
    audio.connect(this.gain);
  }

  private handleError = () =>
    this.fail(new Error('The audio does not arrive', { cause: this.audio.element.error }));

  private startAt(timeMs: number): void {
    const { element } = this.audio;
    element.currentTime = timeMs / 1000;
    element.play().catch((error) => this.fail(error));
  }

  private fail(error: Error): void {
    // Stopping also makes `play` fail when it had not finished starting.
    if (this.isStopped) return;
    this.stop();
    this.options.onError(error);
  }

  get positionMs(): number {
    return this.audio.element.currentTime * 1000;
  }

  private get hasReachedEnd(): boolean {
    // The audio can be a little shorter than its peaks say.
    return this.audio.element.ended || this.positionMs >= this.options.range.endMs;
  }

  /** A loop never finishes. */
  get isFinished(): boolean {
    return !this.options.loop && this.hasReachedEnd;
  }

  /** Has to be called often while it plays, to follow the track and to repeat. */
  update(): void {
    if (this.options.loop && this.hasReachedEnd) this.startAt(this.options.range.startMs);

    const level = this.getLevel();
    if (level === this.level) return;
    this.level = level;
    changeSmoothly(this.gain, this.gain.gain, level);
  }

  /** The one of the track at the current position, with its fades. */
  private getLevel(): number {
    const clip = this.track.getClip();
    if (!clip) return 0;
    const { level } = getTrackSound(this.track, clip, isAudible(this.track, [this.track]));
    return getCurveValue(level, this.positionMs);
  }

  stop(): void {
    this.isStopped = true;
    this.audio.element.removeEventListener('error', this.handleError);
    this.audio.element.pause();
    this.audio.disconnect();
    this.gain.disconnect();
  }
}
