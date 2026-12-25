import type { KroppAudioEngine } from '@kropp-audio/core';
import { messages } from './messages';

const VISUALLY_HIDDEN =
  'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;';

/** Describes the canvas to screen readers, and tells them what has been done. */
export class ScreenReader {
  private engine: KroppAudioEngine;
  private canvas: HTMLCanvasElement;
  private status: HTMLElement;
  private unsubscribers: (() => void)[];

  constructor(engine: KroppAudioEngine, canvas: HTMLCanvasElement, container: HTMLElement) {
    this.engine = engine;
    this.canvas = canvas;
    // With this role, screen readers pass the keys to the editor instead of using them.
    canvas.setAttribute('role', 'application');

    this.status = document.createElement('div');
    this.status.setAttribute('role', 'status');
    this.status.style.cssText = VISUALLY_HIDDEN;
    container.append(this.status);

    const nameOf = (trackId: string) => engine.getTrack(trackId)?.name ?? '';
    this.unsubscribers = [
      engine.on('track:added', ({ track }) => this.announce(messages.trackAdded(track.name))),
      engine.on('track:removed', ({ track }) => this.announce(messages.trackRemoved(track.name))),
      engine.on('edit:cut', ({ trackId, regions }) =>
        this.announce(messages.cut(nameOf(trackId), regions.length)),
      ),
      engine.on('edit:trim', ({ trackId, regions }) =>
        this.announce(messages.trimmed(nameOf(trackId), regions.length)),
      ),
      engine.on('edit:split', ({ trackId, timeMs }) =>
        this.announce(messages.split(nameOf(trackId), timeMs)),
      ),
      engine.on('edit:undo', () => this.announce(messages.undone)),
      engine.on('edit:redo', () => this.announce(messages.redone)),
      engine.on('export:complete', () => this.announce(messages.exported)),
      engine.on('export:error', ({ error }) => this.announce(messages.exportFailed(error.message))),
    ];
  }

  announce(message: string): void {
    // The same text again is not read, so it alternates with an invisible difference.
    this.status.textContent = this.status.textContent === message ? `${message}\u00a0` : message;
  }

  updateDescription(): void {
    const tracks = this.engine.getAllTracks();
    const description = messages.editor(tracks, this.engine.getTimeline().durationMs);
    if (this.canvas.getAttribute('aria-label') !== description) {
      this.canvas.setAttribute('aria-label', description);
    }
  }

  destroy(): void {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.status.remove();
  }
}
