// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { N1Paper, type PaperEventListener } from 'n1paper';
import type { ShaderTemplate } from './types';
import { populatePreviewStrokes } from './preview-strokes';

export type PreviewPaper = Pick<N1Paper, 'layers' | 'resize' | 'setAnimationFrameRate' | 'beginStroke' | 'addStrokePoint' | 'endStroke' | 'requestRender' | 'captureImage' | 'addEventListener' | 'removeEventListener' | 'destroy'>;
export interface PreviewSize { readonly width: number; readonly height: number; }

export type PreviewPaperFactory = (canvas: HTMLCanvasElement) => Promise<PreviewPaper>;

export interface TemplatePreview {
  readonly uuid: string;
  readonly shaderSource: string;
  readonly shaderApiVersion: number;
  status: 'pending' | 'loading' | 'ready' | 'error';
  bitmap?: ImageBitmap;
  warning?: string;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Owns all GPU and bitmap resources for exactly one library opening. */
export class TemplatePreviewController {
  private readonly entries = new Map<string, TemplatePreview>();
  private readonly host = document.createElement('div');
  private readonly abort = new AbortController();
  private paper: PreviewPaper | null = null;
  private renderedSource: string | null = null;
  private running = false;
  private disposed = false;
  private failure: string | null = null;

  constructor(createPaper: PreviewPaperFactory, size: PreviewSize, private readonly changed: () => void) {
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;
    this.host.setAttribute('aria-hidden', 'true');
    this.host.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none';
    this.host.append(canvas);
    document.body.append(this.host);
    void Promise.resolve().then(() => createPaper(canvas)).then((paper) => {
      if (this.disposed) { paper.destroy(); return; }
      this.paper = paper;
      paper.addEventListener('devicelost', this.deviceLost);
      if (this.failure) return;
      paper.setAnimationFrameRate(0);
      paper.resize(size.width, size.height);
      populatePreviewStrokes(paper, size.width, size.height);
      void this.pump();
    }).catch((error) => this.fail(error));
  }

  private readonly deviceLost: PaperEventListener = (event) => {
    if (event.type === 'devicelost') this.fail(new Error(event.message || '预览设备已丢失'));
  };

  get(template: ShaderTemplate): TemplatePreview | undefined {
    const entry = this.entries.get(template.uuid);
    return entry?.shaderSource === template.shaderSource && entry.shaderApiVersion === template.shaderApiVersion ? entry : undefined;
  }

  sync(templates: readonly ShaderTemplate[]): void {
    if (this.disposed) return;
    const current = new Set(templates.map((template) => template.uuid));
    for (const [uuid, entry] of this.entries) {
      if (!current.has(uuid)) { entry.bitmap?.close(); this.entries.delete(uuid); }
    }
    for (const template of templates) {
      if (this.get(template)) continue;
      this.entries.get(template.uuid)?.bitmap?.close();
      this.entries.set(template.uuid, {
        uuid: template.uuid,
        shaderSource: template.shaderSource,
        shaderApiVersion: template.shaderApiVersion,
        status: this.failure ? 'error' : 'pending',
        warning: this.failure ?? undefined,
      });
    }
    this.changed();
    void this.pump();
  }

  /** Listen before requesting the dirty frame; capture synchronously in its callback. */
  private captureNextFrame(paper: PreviewPaper, source: string): Promise<ImageBitmap> {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        paper.removeEventListener('frame', frame);
        paper.removeEventListener('rendererror', error);
        this.abort.signal.removeEventListener('abort', cancel);
      };
      const frame: PaperEventListener = () => {
        cleanup();
        this.renderedSource = source;
        // Submit readback now, before another shader can replace this output.
        try { resolve(paper.captureImage()); } catch (caught) { reject(caught); }
      };
      const error: PaperEventListener = (event) => {
        if (event.type !== 'rendererror') return;
        cleanup();
        this.renderedSource = null;
        reject(event.error);
      };
      const cancel = () => { cleanup(); reject(new Error('预览会话已结束')); };
      paper.addEventListener('frame', frame);
      paper.addEventListener('rendererror', error);
      this.abort.signal.addEventListener('abort', cancel, { once: true });
      if (this.abort.signal.aborted) { cancel(); return; }
      try { paper.requestRender(); } catch (caught) { cleanup(); reject(caught); }
    });
  }

  private async pump(): Promise<void> {
    if (this.running || !this.paper || this.disposed || this.failure) return;
    this.running = true;
    const paper = this.paper;
    try {
      for (;;) {
        if (this.disposed || this.failure) return;
        const entry = [...this.entries.values()].find((value) => value.status === 'pending');
        if (!entry) return;
        entry.status = 'loading';
        this.changed();
        try {
          const material = paper.layers.active!.getBrushMaterial();
          const reuse = this.renderedSource === entry.shaderSource;
          await material.setShaderSource(entry.shaderSource);
          if (this.disposed || this.failure) return;
          if (!reuse) this.renderedSource = null;
          // Complete the output even if this entry was replaced while compiling:
          // it becomes a reusable source for the next pending entry.
          const bitmap = await (reuse ? paper.captureImage() : this.captureNextFrame(paper, entry.shaderSource));
          if (this.disposed || this.failure || this.entries.get(entry.uuid) !== entry) {
            bitmap.close();
            continue;
          }
          const warnings: string[] = [];
          if (entry.shaderApiVersion !== material.getShaderApiVersion()) {
            warnings.push(`模板 Shader API ${entry.shaderApiVersion} 与当前 API ${material.getShaderApiVersion()} 不一致。`);
          }
          if (material.isUsingFallbackPipeline()) {
            const diagnostics = material.getShaderCompilationDiagnostics().map((diagnostic) => diagnostic.message).join('\n');
            warnings.push(`预览 Shader 编译失败，使用默认渲染。${diagnostics ? `\n${diagnostics}` : ''}`);
          }
          entry.bitmap = bitmap;
          entry.warning = warnings.join('\n') || undefined;
          entry.status = 'ready';
        } catch (error) {
          if (!this.disposed && !this.failure && this.entries.get(entry.uuid) === entry) {
            entry.status = 'error';
            entry.warning = `预览失败：${describeError(error)}`;
          }
        }
        if (!this.disposed) this.changed();
      }
    } finally { this.running = false; }
  }

  private fail(error: unknown): void {
    if (this.disposed || this.failure) return;
    this.failure = `预览不可用：${describeError(error)}`;
    this.releasePaper();
    for (const entry of this.entries.values()) {
      entry.bitmap?.close();
      entry.bitmap = undefined;
      entry.status = 'error';
      entry.warning = this.failure;
    }
    this.changed();
  }

  private releasePaper(): void {
    this.abort.abort();
    const paper = this.paper;
    this.paper = null;
    try {
      try { paper?.removeEventListener('devicelost', this.deviceLost); }
      finally { paper?.destroy(); }
    } catch (error) {
      console.error('Failed to release preview Paper', error);
    } finally { this.host.remove(); }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.releasePaper();
    for (const entry of this.entries.values()) entry.bitmap?.close();
    this.entries.clear();
  }
}

export function previewPaperFactory(wasmUrl: string): PreviewPaperFactory {
  return (canvas) => N1Paper.create({ canvas, wasmUrl, layers: [{ color: 0x24354bff }] });
}
