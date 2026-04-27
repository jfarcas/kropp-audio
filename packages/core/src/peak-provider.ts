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
