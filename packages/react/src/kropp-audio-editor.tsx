import type { KroppAudioEngine } from '@kropp-audio/core';
import type { RendererOptions } from '@kropp-audio/renderer-canvas';
import { Canvas2DRenderer } from '@kropp-audio/renderer-canvas';
import { useEffect, useRef } from 'react';

interface KroppAudioEditorProps {
  engine: KroppAudioEngine | null;
  rendererOptions?: RendererOptions;
  className?: string;
  style?: React.CSSProperties;
}

export function KroppAudioEditor({
  engine,
  rendererOptions,
  className,
  style,
}: KroppAudioEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<Canvas2DRenderer | null>(null);

  useEffect(() => {
    if (!containerRef.current || !engine) return;

    const renderer = new Canvas2DRenderer(engine, containerRef.current, rendererOptions);
    rendererRef.current = renderer;

    return () => {
      renderer.destroy();
      rendererRef.current = null;
    };
  }, [engine, rendererOptions]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ width: '100%', height: '100%', minHeight: '200px', ...style }}
    />
  );
}
