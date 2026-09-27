// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

import { CanvasInput } from '../input/canvas-input';

export interface PaperCanvasController {
  endActiveStroke(): void;
}

interface PaperCanvasProps {
  onCanvasReady(canvas: HTMLCanvasElement): void;
  paper?: { resize(width?: number, height?: number): void } & ConstructorParameters<typeof CanvasInput>[0]['paper'];
  /** 相对于 canvas CSS 尺寸的渲染像素倍率，不是相对于屏幕物理像素。 */
  resolutionScale: number;
  getEraserBrush(): { baseWidth: number };
}

export const PaperCanvas = forwardRef<PaperCanvasController, PaperCanvasProps>(function PaperCanvas({ onCanvasReady, paper, resolutionScale, getEraserBrush }, ref) {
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
    return () => {
      if (inputRef.current === input) inputRef.current = null;
      input.destroy();
    };
  }, [paper]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !paper) return;
    const resize = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width > 0 && height > 0) {
        paper.resize(Math.max(1, Math.round(width * resolutionScale)), Math.max(1, Math.round(height * resolutionScale)));
      }
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    resize();
    return () => resizeObserver.disconnect();
  }, [paper, resolutionScale]);

  return <canvas ref={canvasRef} id="webgpu-canvas" tabIndex={0}></canvas>;
});
