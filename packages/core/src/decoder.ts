export interface DecodedAudio {
  audioBuffer: AudioBuffer;
  format: string;
  fileName?: string;
  fileSizeBytes?: number;
}

/** The browser cannot decode the audio: it does not support its format, or the file is damaged. */
export class UnsupportedFormatError extends Error {
  readonly name = 'UnsupportedFormatError';
  /** Formats that load in most browsers. Each browser can support others. */
  readonly supportedFormats = Decoder.getSupportedFormats();
  readonly fileName?: string;

  constructor(
    /** Format according to the file name, or `unknown`. */
    readonly format: string,
    options?: { cause?: unknown; fileName?: string },
  ) {
    const audio = options?.fileName ?? 'this audio';
    super(`The browser cannot decode ${audio} (format: ${format})`, options);
    this.fileName = options?.fileName;
  }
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

  private async decode(
    buffer: ArrayBuffer,
    format: string,
    fileName?: string,
  ): Promise<AudioBuffer> {
    const ctx = this.getAudioContext();
    try {
      return await ctx.decodeAudioData(buffer);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'EncodingError') {
        throw new UnsupportedFormatError(format, { cause: error, fileName });
      }
      throw error;
    }
  }

  async decodeFile(file: File, onProgress?: (percent: number) => void): Promise<DecodedAudio> {
    const format = Decoder.detectFormat(file);
    onProgress?.(0);
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await this.decode(arrayBuffer, format, file.name);
    onProgress?.(100);
    return {
      audioBuffer,
      format,
      fileName: file.name,
      fileSizeBytes: file.size,
    };
  }

  async decodeUrl(url: string, onProgress?: (percent: number) => void): Promise<DecodedAudio> {
    const [path] = url.split(/[?#]/);
    const format = Decoder.detectFormat({ name: path });
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch audio: ${response.status} ${response.statusText}`);
    }

    const contentLength = Number(response.headers.get('content-length') ?? '0');
    const reader = response.body?.getReader();
    if (!reader) {
      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await this.decode(arrayBuffer, format);
      return { audioBuffer, format };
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

    const audioBuffer = await this.decode(combined.buffer, format);
    onProgress?.(100);

    return { audioBuffer, format };
  }

  async decodeArrayBuffer(buffer: ArrayBuffer): Promise<DecodedAudio> {
    const format = 'unknown';
    const audioBuffer = await this.decode(buffer, format);
    return { audioBuffer, format };
  }

  static detectFormat(file: Pick<File, 'name'>): string {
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
