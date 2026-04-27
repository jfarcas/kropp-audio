import { Injectable, type OnDestroy } from '@angular/core';
import type { KroppAudioEngineOptions } from '@kropp-audio/core';
import { KroppAudioEngine } from '@kropp-audio/core';

@Injectable({ providedIn: 'root' })
export class KroppAudioService implements OnDestroy {
  private engine: KroppAudioEngine | null = null;

  init(options?: KroppAudioEngineOptions): KroppAudioEngine {
    this.engine = new KroppAudioEngine(options);
    return this.engine;
  }

  getEngine(): KroppAudioEngine | null {
    return this.engine;
  }

  ngOnDestroy(): void {
    this.engine?.destroy();
  }
}
