import type { ExportOptions, KroppAudioEngineOptions, Region, Track } from '@kropp-audio/core';
import { KroppAudioEngine } from '@kropp-audio/core';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseKroppAudioOptions extends KroppAudioEngineOptions {
  onTrackAdded?: (track: Track) => void;
  onSelectionChanged?: (region: Region | null) => void;
  onPlaybackTime?: (timeMs: number) => void;
  onPlaybackStarted?: () => void;
  onPlaybackStopped?: () => void;
}

export function useKroppAudio(options?: UseKroppAudioOptions) {
  const engineRef = useRef<KroppAudioEngine | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    const {
      onTrackAdded,
      onSelectionChanged,
      onPlaybackTime,
      onPlaybackStarted,
      onPlaybackStopped,
      ...engineOpts
    } = options ?? {};
    const engine = new KroppAudioEngine(
      Object.keys(engineOpts).length > 0 ? engineOpts : undefined,
    );
    engineRef.current = engine;

    const unsubs = [
      engine.on('track:added', ({ track }) => onTrackAdded?.(track)),
      engine.on('selection:changed', ({ region }) => onSelectionChanged?.(region)),
      engine.on('playback:time', ({ timeMs }) => onPlaybackTime?.(timeMs)),
      engine.on('playback:started', () => {
        setIsPlaying(true);
        onPlaybackStarted?.();
      }),
      engine.on('playback:stopped', () => {
        setIsPlaying(false);
        onPlaybackStopped?.();
      }),
    ];

    setIsReady(true);

    return () => {
      for (const unsub of unsubs) unsub();
      engine.destroy();
      engineRef.current = null;
      setIsReady(false);
    };
  }, [options]);

  const addTrackFromFile = useCallback(async (file: File) => {
    return engineRef.current?.addTrackFromFile(file);
  }, []);

  const play = useCallback(async () => engineRef.current?.play(), []);
  const pause = useCallback(() => engineRef.current?.pause(), []);
  const stop = useCallback(() => engineRef.current?.stop(), []);
  const undo = useCallback(() => engineRef.current?.undo(), []);
  const redo = useCallback(() => engineRef.current?.redo(), []);
  const exportWAV = useCallback(
    async (opts?: ExportOptions) => engineRef.current?.exportWAV(opts),
    [],
  );

  return {
    engine: engineRef.current,
    isReady,
    isPlaying,
    addTrackFromFile,
    play,
    pause,
    stop,
    undo,
    redo,
    exportWAV,
  };
}
