// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

import { CanvasInput } from '../input/canvas-input';

export interface PaperCanvasController {
  endActiveStroke(): void;
}

interface PaperCanvasProps {
  onCanvasReady(canvas: HTMLCanvasElement): void;
  paper?: { resize(): void } & ConstructorParameters<typeof CanvasInput>[0]['paper'];
  getEraserBrush(): { baseWidth: number };
}

export const PaperCanvas = forwardRef<PaperCanvasController, PaperCanvasProps>(function PaperCanvas({ onCanvasReady, paper, getEraserBrush }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<CanvasInput | null>(null);

  useImperativeHandle(ref, () => ({
    endActiveStroke: () => inputRef.current?.endActiveStroke(),
  }), []);

  useEffect(() => {
    if (canvasRef.current) onCanvasReady(canvasRef.current);
  }, [onCanvasReady]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !paper) return;

    const input = new CanvasInput({ canvas, paper, getEraserBrush });
    inputRef.current = input;
    const resizeObserver = new ResizeObserver(() => paper.resize());
    resizeObserver.observe(canvas);

    return () => {
      resizeObserver.disconnect();
      if (inputRef.current === input) inputRef.current = null;
      input.destroy();    };
  }, [paper]);

  return <canvas ref={canvasRef} id="webgpu-canvas" tabIndex={0}></canvas>;
});
