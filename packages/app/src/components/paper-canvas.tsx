// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useRef } from 'react';

import { CanvasInput } from '../input/canvas-input';

interface PaperCanvasProps {
  onCanvasReady(canvas: HTMLCanvasElement): void;
  paper?: { resize(): void } & ConstructorParameters<typeof CanvasInput>[0]['paper'];
  getEraserBrush(): unknown;
}

export function PaperCanvas({ onCanvasReady, paper, getEraserBrush }: PaperCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (canvasRef.current) onCanvasReady(canvasRef.current);
  }, [onCanvasReady]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !paper) return;

    const input = new CanvasInput({ canvas, paper, getEraserBrush });
    const resizeObserver = new ResizeObserver(() => paper.resize());
    resizeObserver.observe(canvas);

    return () => {
      resizeObserver.disconnect();
      input.destroy();
    };
  }, [paper]);

  return <canvas ref={canvasRef} id="webgpu-canvas" tabIndex={0}></canvas>;
}
