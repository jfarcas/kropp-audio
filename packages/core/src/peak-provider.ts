import type { Clip } from './clip';

export interface PeakData {
  peaks: Float32Array[];
  samplesPerPeak: number;
  durationMs: number;
  sampleRate: number;
  channels: number;
}

export class PeakProvider {
  private cache: Map<string, PeakData> = new Map();
  private maxCacheSize: number;
  private sourcePeaks = new WeakMap<AudioBuffer, PeakData>();
  private clipPeaks = new WeakMap<Clip, PeakData>();

  constructor(maxCacheSize = 100) {
    this.maxCacheSize = maxCacheSize;
  }

  computePeaks(audioBuffer: AudioBuffer, samplesPerPeak?: number): PeakData {
    const spp = samplesPerPeak ?? Math.max(1, Math.floor(audioBuffer.sampleRate / (44100 / 128)));
    const channels = audioBuffer.numberOfChannels;
    const numPeaks = Math.ceil(audioBuffer.length / spp);
    const peaks: Float32Array[] = [];

    for (let ch = 0; ch < channels; ch++) {
      const channelData = audioBuffer.getChannelData(ch);
      const channelPeaks = new Float32Array(numPeaks);

      for (let i = 0; i < numPeaks; i++) {
        const start = i * spp;
        const end = Math.min(start + spp, channelData.length);
        let max = 0;
        for (let j = start; j < end; j++) {
          const abs = Math.abs(channelData[j]);
          if (abs > max) max = abs;
        }
        channelPeaks[i] = max;
      }

      peaks.push(channelPeaks);
    }

    return {
      peaks,
      samplesPerPeak: spp,
      durationMs: (audioBuffer.length / audioBuffer.sampleRate) * 1000,
      sampleRate: audioBuffer.sampleRate,
      channels,
    };
  }

  /**
   * Peaks of the audio a clip keeps. The source audio is read only the first time, so the peak
   * next to a cut can include up to one peak of the removed audio.
   */
  getClipPeaks(clip: Clip): PeakData {
    let peakData = this.clipPeaks.get(clip);
    if (!peakData) {
      peakData = this.joinSegmentPeaks(clip, this.getSourcePeaks(clip.sourceBuffer));
      this.clipPeaks.set(clip, peakData);
    }
    return peakData;
  }

  private getSourcePeaks(sourceBuffer: AudioBuffer): PeakData {
    let peakData = this.sourcePeaks.get(sourceBuffer);
    if (!peakData) {
      peakData = this.computePeaks(sourceBuffer);
      this.sourcePeaks.set(sourceBuffer, peakData);
    }
    return peakData;
  }

  private joinSegmentPeaks(clip: Clip, source: PeakData): PeakData {
    const { samplesPerPeak } = source;
    const numPeaks = Math.ceil(clip.numberOfSamples / samplesPerPeak);

    const peaks = source.peaks.map((sourcePeaks) => {
      const joined = new Float32Array(numPeaks);
      let position = 0;
      for (const { startSample, endSample } of clip.segments) {
        const toSource = startSample - position;
        const segmentEnd = position + endSample - startSample;
        while (position < segmentEnd) {
          const index = Math.floor(position / samplesPerPeak);
          const end = Math.min((index + 1) * samplesPerPeak, segmentEnd);
          const firstPeak = Math.floor((position + toSource) / samplesPerPeak);
          const endPeak = Math.ceil((end + toSource) / samplesPerPeak);
          for (let i = firstPeak; i < endPeak; i++) {
            joined[index] = Math.max(joined[index], sourcePeaks[i]);
          }
          position = end;
        }
      }
      return joined;
    });

    return { ...source, peaks, durationMs: clip.durationMs };
  }

  getPeaksForRange(
    peakData: PeakData,
    startMs: number,
    endMs: number,
    widthPx: number,
  ): Float32Array[] {
    const msPerPeak = (peakData.samplesPerPeak / peakData.sampleRate) * 1000;
    const totalPeaks = peakData.peaks[0].length;
    const totalDurationMs = totalPeaks * msPerPeak;

    const startPeak = Math.max(0, Math.floor((startMs / totalDurationMs) * totalPeaks));
    const endPeak = Math.min(totalPeaks, Math.ceil((endMs / totalDurationMs) * totalPeaks));
    const rangeLength = endPeak - startPeak;

    const peaksPerPixel = rangeLength > 0 ? rangeLength / widthPx : 1;

    const result: Float32Array[] = [];
    for (let ch = 0; ch < peakData.channels; ch++) {
      const source = peakData.peaks[ch];
      const output = new Float32Array(widthPx);

      for (let px = 0; px < widthPx; px++) {
        const from = startPeak + Math.floor(px * peaksPerPixel);
        const to = Math.min(startPeak + Math.floor((px + 1) * peaksPerPixel), totalPeaks);
        let max = 0;
        for (let i = from; i < to; i++) {
          if (source[i] > max) max = source[i];
        }
        output[px] = max;
      }

      result.push(output);
    }

    return result;
  }

  getCached(key: string): PeakData | undefined {
    return this.cache.get(key);
  }

  setCached(key: string, data: PeakData): void {
    if (this.cache.size >= this.maxCacheSize) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }
    this.cache.set(key, data);
  }

  clearCache(): void {
    this.cache.clear();
    this.sourcePeaks = new WeakMap();
    this.clipPeaks = new WeakMap();
  }

  setPreComputedPeaks(key: string, peaks: Float32Array[], audioBuffer: AudioBuffer): void {
    this.setCached(key, {
      peaks,
      samplesPerPeak: Math.floor(audioBuffer.length / peaks[0].length),
      durationMs: (audioBuffer.length / audioBuffer.sampleRate) * 1000,
      sampleRate: audioBuffer.sampleRate,
      channels: audioBuffer.numberOfChannels,
    });
  }
}
