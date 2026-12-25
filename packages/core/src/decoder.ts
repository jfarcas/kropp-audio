export interface DecodedAudio {
  audioBuffer: AudioBuffer;
  format: string;
  fileName?: string;
  fileSizeBytes?: number;
}

export class Decoder {
  private audioContext: AudioContext | null = null;

  /** Without `getSharedContext`, the decoder creates its own context and closes it on `destroy`. */
  constructor(private getSharedContext?: () => AudioContext) {}

  private getAudioContext(): AudioContext {
    if (this.getSharedContext) return this.getSharedContext();
    if (!this.audioContext) {
      this.audioContext = new AudioContext();
    }
    return this.audioContext;
  }

  private async decode(buffer: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = this.getAudioContext();
    return ctx.decodeAudioData(buffer);
  }

  async decodeFile(file: File, onProgress?: (percent: number) => void): Promise<DecodedAudio> {
    const format = Decoder.detectFormat(file);
    onProgress?.(0);
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await this.decode(arrayBuffer);
    onProgress?.(100);
    return {
      audioBuffer,
      format,
      fileName: file.name,
      fileSizeBytes: file.size,
    };
  }

  async decodeUrl(url: string, onProgress?: (percent: number) => void): Promise<DecodedAudio> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch audio: ${response.status} ${response.statusText}`);
    }

    const contentLength = Number(response.headers.get('content-length') ?? '0');
    const reader = response.body?.getReader();
    if (!reader) {
      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await this.decode(arrayBuffer);
      return { audioBuffer, format: 'unknown' };
    }

    const chunks: Uint8Array[] = [];
    let receivedLength = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      receivedLength += value.length;
      if (contentLength > 0) {
        onProgress?.(Math.round((receivedLength / contentLength) * 90));
      }
    }

    const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const combined = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.length;
    }

    const audioBuffer = await this.decode(combined.buffer);
    onProgress?.(100);

    const urlPath = new URL(url).pathname;
    const ext = urlPath.split('.').pop()?.toLowerCase() ?? 'unknown';

    return { audioBuffer, format: ext };
  }

  async decodeArrayBuffer(buffer: ArrayBuffer): Promise<DecodedAudio> {
    const audioBuffer = await this.decode(buffer);
    return { audioBuffer, format: 'unknown' };
  }

  static detectFormat(file: File): string {
    const name = file.name.toLowerCase();
    if (name.endsWith('.wav')) return 'wav';
    if (name.endsWith('.mp3')) return 'mp3';
    if (name.endsWith('.ogg')) return 'ogg';
    if (name.endsWith('.flac')) return 'flac';
    if (name.endsWith('.aac') || name.endsWith('.m4a')) return 'aac';
    if (name.endsWith('.webm')) return 'webm';
    return 'unknown';
  }

  static isSupportedFormat(file: File): boolean {
    const format = Decoder.detectFormat(file);
    return Decoder.getSupportedFormats().includes(format);
  }

  static getSupportedFormats(): string[] {
    return ['wav', 'mp3', 'ogg'];
  }

  destroy(): void {
    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }
  }
}
