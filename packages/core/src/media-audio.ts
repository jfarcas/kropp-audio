import type { PeakData } from './peak-provider';

/** Audio that is played while it downloads, without decoding all of it. */
export interface MediaAudioSource {
  /** Seeking needs a server that accepts range requests. On another origin, it also needs CORS. */
  url: string;
  /** They also give the duration, because the one of the browser can be an estimate. */
  peaks: PeakData;
}

/** The audio of a clip. */
export type ClipSource = AudioBuffer | MediaAudio;

/** The operation needs the samples of the audio, or something else that only decoded audio has. */
export class NotDecodedError extends Error {
  readonly name = 'NotDecodedError';

  constructor(operation: string) {
    super(`Not available for audio that is not decoded: ${operation}`);
  }
}

export function getDecodedAudio(source: ClipSource): AudioBuffer {
  if (source instanceof MediaAudio) throw new NotDecodedError('reading its samples');
  return source;
}

/** Audio that is not decoded: a media element plays it, and its peaks tell how to draw it. */
export class MediaAudio {
  readonly sampleRate: number;
  /** The ones that are drawn. The audio can have more. */
  readonly numberOfChannels: number;
  /** In samples of each channel. */
  readonly length: number;
  private node: MediaElementAudioSourceNode | null = null;

  constructor(
    readonly element: HTMLAudioElement,
    readonly peaks: PeakData,
  ) {
    const { durationMs, sampleRate, samplesPerPeak } = peaks;
    const isValid =
      [durationMs, sampleRate, samplesPerPeak].every((v) => Number.isFinite(v) && v > 0) &&
      peaks.peaks.length > 0 &&
      peaks.peaks.every((channel) => channel.length > 0);
    if (!isValid) throw new Error('Invalid peaks: they need a duration and at least one channel');

    this.sampleRate = sampleRate;
    this.numberOfChannels = peaks.peaks.length;
    this.length = Math.round((durationMs / 1000) * sampleRate);
  }

  /** Waits until the browser knows that it can play the audio. */
  static async load({ url, peaks }: MediaAudioSource): Promise<MediaAudio> {
    const element = new Audio();
    const audio = new MediaAudio(element, peaks);
    // Without it, the audio of another origin sounds as silence in the audio graph.
    element.crossOrigin = 'anonymous';
    element.preload = 'metadata';
    await new Promise<void>((resolve, reject) => {
      element.onloadedmetadata = () => resolve();
      element.onerror = () =>
        reject(
          new Error(
            'The browser cannot load the audio. Check its URL and its format, and that the server allows CORS if it is on another origin',
            { cause: element.error },
          ),
        );
      element.src = url;
    });
    element.onloadedmetadata = null;
    element.onerror = null;
    return audio;
  }

  connect(destination: AudioNode): void {
    // An element only admits one node.
    this.node ??= new MediaElementAudioSourceNode(destination.context as AudioContext, {
      mediaElement: this.element,
    });
    this.node.connect(destination);
  }

  disconnect(): void {
    this.node?.disconnect();
  }

  /** Stops the download. The audio cannot be played again. */
  release(): void {
    this.element.pause();
    this.element.removeAttribute('src');
    this.element.load();
  }
}
