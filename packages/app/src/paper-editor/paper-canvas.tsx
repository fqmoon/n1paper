// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import type { ToolType } from 'n1paper';

import { CanvasInput } from '../input/canvas-input';
import { diagnosticsRecorder } from '../diagnostics/app-diagnostics';
import { DEFAULT_POSITION_WINDOW_MS } from '../input/position-hindsight-filter';
import { DEFAULT_SPEED_WINDOW_MS } from '../input/viewport-speed-estimator';
import type { DrawingBlockedListener } from '../input/drawing-feedback';

export interface PaperCanvasController {
  endActiveStroke(): void;
}

interface PaperCanvasProps {
  onCanvasReady(canvas: HTMLCanvasElement): void;
  paper?: { resize(width?: number, height?: number): void } & ConstructorParameters<typeof CanvasInput>[0]['paper'];
  /** 相对于 canvas CSS 尺寸的渲染像素倍率，不是相对于屏幕物理像素。 */
  resolutionScale: number;
  activeTool: ToolType;
  eraserWidth: number;
  /** App preference: a held pen tip may convert the current Draw stroke into Erase. */
  holdToEraseEnabled: boolean;
  /** App preference: a finger draws; when off, a single finger pans the view instead. */
  fingerDrawingEnabled: boolean;
  speedWindowMs?: number;
  positionWindowMs?: number;
  onDrawingBlocked?: DrawingBlockedListener;
}

export const PaperCanvas = forwardRef<PaperCanvasController, PaperCanvasProps>(function PaperCanvas({ onCanvasReady, paper, resolutionScale, activeTool, eraserWidth, holdToEraseEnabled, fingerDrawingEnabled, speedWindowMs = DEFAULT_SPEED_WINDOW_MS, positionWindowMs = DEFAULT_POSITION_WINDOW_MS, onDrawingBlocked }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<CanvasInput | null>(null);
  const activeToolRef = useRef(activeTool);
  const eraserWidthRef = useRef(eraserWidth);
  const holdToEraseEnabledRef = useRef(holdToEraseEnabled);
  const positionWindowMsRef = useRef(positionWindowMs);
  const speedWindowMsRef = useRef(speedWindowMs);
  const drawingBlockedRef = useRef(onDrawingBlocked);
  const fingerDrawingEnabledRef = useRef(fingerDrawingEnabled);

  useLayoutEffect(() => {
    activeToolRef.current = activeTool;
    eraserWidthRef.current = eraserWidth;
    holdToEraseEnabledRef.current = holdToEraseEnabled;
    fingerDrawingEnabledRef.current = fingerDrawingEnabled;
    speedWindowMsRef.current = speedWindowMs;
    positionWindowMsRef.current = positionWindowMs;
    drawingBlockedRef.current = onDrawingBlocked;
  }, [activeTool, eraserWidth, holdToEraseEnabled, fingerDrawingEnabled, speedWindowMs, positionWindowMs, onDrawingBlocked]);

  useImperativeHandle(ref, () => ({
    endActiveStroke: () => inputRef.current?.endActiveStroke(),
  }), []);

  useEffect(() => {
    if (canvasRef.current) onCanvasReady(canvasRef.current);
  }, [onCanvasReady]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !paper) return;

    const input = new CanvasInput({
      canvas, paper,
      getActiveTool: () => activeToolRef.current,
      getEraserWidth: () => eraserWidthRef.current / 1000,
      holdToEraseEnabled: () => holdToEraseEnabledRef.current,
      fingerDrawingEnabled: () => fingerDrawingEnabledRef.current,
      getSpeedWindowMs: () => speedWindowMsRef.current,
      getPositionWindowMs: () => positionWindowMsRef.current,
      onDrawingBlocked: (feedback) => drawingBlockedRef.current?.(feedback),
      diagnostics: diagnosticsRecorder,
    });
    inputRef.current = input;
    return () => {
      if (inputRef.current === input) inputRef.current = null;
      input.destroy();
    };
  }, [paper]);

  useEffect(() => {
    // Tool intent travels with the pointer snapshot, so a tool switch or width
    // change re-sends the snapshot the host already holds.
    inputRef.current?.republishPointer();
  }, [activeTool, eraserWidth]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !paper) return;
    const resize = () => {      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width > 0 && height > 0) {
        paper.resize(Math.max(1, Math.round(width * resolutionScale)), Math.max(1, Math.round(height * resolutionScale)));
        // A stationary pointer must follow CSS / render-target size changes too.
        inputRef.current?.refreshPointer();
      }
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    resize();
    return () => resizeObserver.disconnect();
  }, [paper, resolutionScale]);

  return <canvas ref={canvasRef} id="webgpu-canvas" tabIndex={0}></canvas>;
});
