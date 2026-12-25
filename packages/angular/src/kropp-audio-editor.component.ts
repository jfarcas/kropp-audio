import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  EventEmitter,
  Input,
  type NgZone,
  type OnDestroy,
  type OnInit,
  Output,
} from '@angular/core';
import type { ExportOptions, KroppAudioEngineOptions, Region, Track } from '@kropp-audio/core';
import { KroppAudioEngine } from '@kropp-audio/core';
import type { RendererOptions } from '@kropp-audio/renderer-canvas';
import { Canvas2DRenderer } from '@kropp-audio/renderer-canvas';

@Component({
  selector: 'kropp-audio-editor',
  standalone: true,
  template: `<div class="kropp-audio-container" #container></div>`,
  styles: [
    `:host { display: block; width: 100%; } .kropp-audio-container { width: 100%; height: 100%; }`,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KroppAudioEditorComponent implements OnInit, OnDestroy {
  @Input() engineOptions?: KroppAudioEngineOptions;
  @Input() rendererOptions?: RendererOptions;

  @Output() trackAdded = new EventEmitter<Track>();
  @Output() trackRemoved = new EventEmitter<Track>();
  @Output() selectionChanged = new EventEmitter<Region | null>();
  @Output() playbackStarted = new EventEmitter<void>();
  @Output() playbackStopped = new EventEmitter<void>();
  @Output() playbackTime = new EventEmitter<number>();
  @Output() editCut = new EventEmitter<void>();
  @Output() editTrim = new EventEmitter<void>();
  @Output() editUndo = new EventEmitter<void>();
  @Output() editRedo = new EventEmitter<void>();
  @Output() exportComplete = new EventEmitter<Blob>();
  @Output() ready = new EventEmitter<KroppAudioEngine>();

  public engine!: KroppAudioEngine;
  private renderer: Canvas2DRenderer | null = null;
  private unsubscribers: (() => void)[] = [];

  constructor(
    private el: ElementRef,
    private zone: NgZone,
  ) {}

  ngOnInit(): void {
    this.engine = new KroppAudioEngine(this.engineOptions);

    const container = this.el.nativeElement.querySelector('.kropp-audio-container');

    this.zone.runOutsideAngular(() => {
      this.renderer = new Canvas2DRenderer(this.engine, container, this.rendererOptions);
      this.unsubscribers.push(
        this.engine.on('track:added', ({ track }) =>
          this.zone.run(() => this.trackAdded.emit(track)),
        ),
        this.engine.on('track:removed', ({ track }) =>
          this.zone.run(() => this.trackRemoved.emit(track)),
        ),
        this.engine.on('selection:changed', ({ region }) =>
          this.zone.run(() => this.selectionChanged.emit(region)),
        ),
        this.engine.on('playback:started', () => this.zone.run(() => this.playbackStarted.emit())),
        this.engine.on('playback:stopped', () => this.zone.run(() => this.playbackStopped.emit())),
        this.engine.on('playback:time', ({ timeMs }) =>
          this.zone.run(() => this.playbackTime.emit(timeMs)),
        ),
        this.engine.on('edit:cut', () => this.zone.run(() => this.editCut.emit())),
        this.engine.on('edit:trim', () => this.zone.run(() => this.editTrim.emit())),
        this.engine.on('edit:undo', () => this.zone.run(() => this.editUndo.emit())),
        this.engine.on('edit:redo', () => this.zone.run(() => this.editRedo.emit())),
        this.engine.on('export:complete', ({ blob }) =>
          this.zone.run(() => this.exportComplete.emit(blob)),
        ),
      );
    });

    this.ready.emit(this.engine);
  }

  ngOnDestroy(): void {
    for (const unsub of this.unsubscribers) unsub();
    this.renderer?.destroy();
    this.engine.destroy();
  }

  async addTrackFromFile(file: File) {
    return this.engine.addTrackFromFile(file);
  }
  async play() {
    return this.engine.play();
  }
  pause() {
    this.engine.pause();
  }
  stop() {
    this.engine.stop();
  }
  undo() {
    return this.engine.undo();
  }
  redo() {
    return this.engine.redo();
  }
  async exportWAV(options?: ExportOptions) {
    return this.engine.exportWAV(options);
  }
}
