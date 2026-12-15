// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { N1Paper, isCompatibleShaderApiVersion, type PaperEventListener } from 'n1paper';
import { t } from '@/i18n/i18n';
import type { ShaderTemplate } from './types';
import { populatePreviewStrokes } from './preview-strokes';

export type PreviewPaper = Pick<N1Paper, 'layers' | 'resize' | 'animation' | 'beginStroke' | 'addStrokePoint' | 'endStroke' | 'requestRender' | 'captureImage' | 'addEventListener' | 'removeEventListener' | 'destroy'>;
export interface PreviewSize {
  /** Render-target pixels: Canvas backing size and Paper resize input. */
  readonly width: number;
  readonly height: number;
  /** CSS px: the display area the preview canvas is laid out in. */
  readonly cssWidth: number;
  readonly cssHeight: number;
}

export type PreviewPaperFactory = (canvas: HTMLCanvasElement) => Promise<PreviewPaper>;

export interface TemplatePreview {
  readonly uuid: string;
  readonly shaderSource: string;
  readonly shaderApiVersion: number;
  status: 'pending' | 'loading' | 'ready' | 'error';
  /** Session-only animation time; never stored in the template collection. */
  timeUs: number;
  fallback?: boolean;
  bitmap?: ImageBitmap;
  warning?: string;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Owns all GPU and bitmap resources for exactly one library opening. */
export class TemplatePreviewController {
  private readonly entries = new Map<string, TemplatePreview>();
  private readonly canvas = document.createElement('canvas');
  private readonly cardHosts = new Map<string, HTMLElement>();
  private hovered: string | null = null;
  private menuTarget: string | null = null;
  private live: TemplatePreview | null = null;
  private suspended = document.hidden;
  private readonly host = document.createElement('div');
  private readonly abort = new AbortController();
  private paper: PreviewPaper | null = null;
  private lastOutput: { shaderSource: string; timeUs: number } | null = null;
  private running = false;
  private disposed = false;
  private failure: string | null = null;

  constructor(createPaper: PreviewPaperFactory, size: PreviewSize, private readonly changed: () => void) {
    const canvas = this.canvas;
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    this.host.setAttribute('aria-hidden', 'true');
    // The hidden host mirrors the card's CSS layout; only the Canvas backing
    // and Paper use render pixels, so both sizes must stay separate.
    this.host.style.cssText = `position:fixed;left:-10000px;top:0;width:${size.cssWidth}px;height:${size.cssHeight}px;visibility:hidden;pointer-events:none`;
    this.host.append(canvas);
    document.body.append(this.host);
    window.addEventListener('blur', this.blur);
    window.addEventListener('focus', this.focus);
    document.addEventListener('visibilitychange', this.visibility);
    void Promise.resolve().then(() => createPaper(canvas)).then((paper) => {
      if (this.disposed) { paper.destroy(); return; }
      this.paper = paper;
      paper.addEventListener('devicelost', this.deviceLost);
      if (this.failure) return;
      paper.addEventListener('rendererror', this.renderError);
      paper.addEventListener('frame', this.frame);
      paper.animation.setFrameRate(Infinity);
      paper.animation.pause();
      paper.resize(size.width, size.height);
      populatePreviewStrokes(paper, size.width, size.height);
      void this.pump();
    }).catch((error) => this.fail(error));
  }

  private readonly deviceLost: PaperEventListener = (event) => {
    if (event.type === 'devicelost') this.fail(new Error(event.message || t('template.preview.deviceLost')));
  };

  get(template: ShaderTemplate): TemplatePreview | undefined {
    const entry = this.entries.get(template.uuid);
    return entry?.shaderSource === template.shaderSource && entry.shaderApiVersion === template.shaderApiVersion ? entry : undefined;
  }

  sync(templates: readonly ShaderTemplate[]): void {
    if (this.disposed) return;
    const current = new Set(templates.map((template) => template.uuid));
    if (this.hovered && !current.has(this.hovered)) this.hovered = null;
    if (this.menuTarget && !current.has(this.menuTarget)) this.menuTarget = null;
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
        timeUs: 0,
        status: this.failure ? 'error' : 'pending',
        warning: this.failure ?? undefined,
      });
    }
    this.stopIfLeaving();
    this.changed();
    void this.pump();
  }

  /** React owns the host; this controller alone moves the external GPU canvas. */
  setHost(uuid: string, host: HTMLElement | null): void {
    if (this.disposed) return;
    if (host) this.cardHosts.set(uuid, host);
    else {
      const previous = this.cardHosts.get(uuid);
      if (this.canvas.parentElement === previous) this.host.append(this.canvas);
      this.cardHosts.delete(uuid);
      this.leave(uuid);
      if (this.menuTarget === uuid) this.setMenuTarget(null);
    }
    void this.pump();
  }

  hover(uuid: string | null): void {
    if (this.disposed) return;
    this.hovered = uuid;
    this.stopIfLeaving();
    void this.pump();
  }

  leave(uuid: string): void {
    if (this.hovered !== uuid) return;
    this.hovered = null;
    this.stopIfLeaving();
    void this.pump();
  }

  setMenuTarget(uuid: string | null): void {
    if (this.disposed) return;
    this.menuTarget = uuid;
    this.stopIfLeaving();
    void this.pump();
  }

  private desired(): TemplatePreview | undefined {
    const uuid = this.menuTarget ?? this.hovered;
    if (this.suspended || !uuid || !this.cardHosts.get(uuid)?.isConnected) return;
    const entry = this.entries.get(uuid);
    return entry?.status !== 'error' && !entry?.fallback ? entry : undefined;
  }

  private stopIfLeaving(): void {
    if (this.live && this.live !== this.desired()) this.paper?.animation.pause();
  }

  private readonly blur = () => { this.suspended = true; this.stopIfLeaving(); void this.pump(); };
  private readonly focus = () => { this.suspended = document.hidden; void this.pump(); };
  private readonly visibility = () => {
    this.suspended = document.hidden || !document.hasFocus();
    this.stopIfLeaving();
    void this.pump();
  };

  private readonly frame: PaperEventListener = (event) => {
    if (event.type === 'frame' && this.live) {
      this.lastOutput = { shaderSource: this.live.shaderSource, timeUs: event.animationTimeUs };
    }
  };

  private readonly renderError: PaperEventListener = (event) => {
    if (event.type !== 'rendererror') return;
    this.lastOutput = null;
    if (!this.live) return;
    const entry = this.live;
    this.live = null;
    this.paper?.animation.pause();
    this.host.append(this.canvas);
    this.entryFailed(entry, event.error);
    this.changed();
    void this.pump();
  };

  private entryFailed(entry: TemplatePreview, error: unknown): void {
    if (this.disposed || this.failure || this.entries.get(entry.uuid) !== entry) return;
    entry.status = 'error';
    entry.warning = t('template.preview.failure', describeError(error));
  }

  private async pause(paper: PreviewPaper): Promise<void> {
    const entry = this.live!;
    this.live = null;
    try {
      paper.animation.pause();
      if (!this.lastOutput) throw new Error('没有有效的暂停帧');
      entry.timeUs = paper.animation.getTime();
      // Submit readback before any shader switch; do not render an extra frame.
      const bitmap = await paper.captureImage();
      if (this.disposed || this.failure || this.entries.get(entry.uuid) !== entry) bitmap.close();
      else { entry.bitmap?.close(); entry.bitmap = bitmap; }
    } catch (error) { this.entryFailed(entry, error); }
    finally {
      this.host.append(this.canvas);
      if (!this.disposed) this.changed();
    }
  }

  /** Listen before requesting the dirty frame; submit readback in its callback. */
  private nextFrame(paper: PreviewPaper, source: string, capture: boolean): Promise<ImageBitmap | undefined> {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        paper.removeEventListener('frame', frame);
        paper.removeEventListener('rendererror', error);
        this.abort.signal.removeEventListener('abort', cancel);
      };
      const frame: PaperEventListener = (event) => {
        if (event.type !== 'frame') return;
        cleanup();
        this.lastOutput = { shaderSource: source, timeUs: event.animationTimeUs };
        try { resolve(capture ? paper.captureImage() : undefined); } catch (caught) { reject(caught); }
      };
      const error: PaperEventListener = (event) => {
        if (event.type !== 'rendererror') return;
        cleanup();
        this.lastOutput = null;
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

  private async output(paper: PreviewPaper, entry: TemplatePreview, capture: boolean): Promise<ImageBitmap | undefined> {
    const material = paper.layers.active!.getBrushMaterial();
    await material.setShaderSource(entry.shaderSource);
    if (this.disposed || this.failure) return;
    if (this.lastOutput?.shaderSource === entry.shaderSource && this.lastOutput.timeUs === entry.timeUs) {
      return capture ? paper.captureImage() : undefined;
    }
    this.lastOutput = null;
    paper.animation.setTime(entry.timeUs);
    return this.nextFrame(paper, entry.shaderSource, capture);
  }

  private async pump(): Promise<void> {
    if (this.running || !this.paper || this.disposed || this.failure) return;
    this.running = true;
    const paper = this.paper;
    try {
      for (;;) {
        if (this.disposed || this.failure) return;
        const target = this.desired();
        if (this.live) {
          if (this.live === target) return;
          await this.pause(paper);
          continue;
        }
        if (this.suspended) return;
        const entry = target ?? [...this.entries.values()].find((value) => value.status === 'pending');
        if (!entry) return;
        const capture = entry.status !== 'ready';
        if (capture) { entry.status = 'loading'; this.changed(); }
        try {
          const bitmap = await this.output(paper, entry, capture);
          if (this.disposed || this.failure || this.entries.get(entry.uuid) !== entry) {
            bitmap?.close();
            continue;
          }
          const material = paper.layers.active!.getBrushMaterial();
          const warnings: string[] = [];
          if (!isCompatibleShaderApiVersion(entry.shaderApiVersion)) {
            warnings.push(t('template.preview.apiMismatch', entry.shaderApiVersion, material.getShaderApiVersion()));
          }
          entry.fallback = material.isUsingFallbackPipeline();
          if (entry.fallback) {
            const diagnostics = material.getShaderCompilationDiagnostics().map((diagnostic) => diagnostic.message).join('\n');
            warnings.push(t('template.preview.compileFailed', diagnostics));
          }
          if (bitmap) { entry.bitmap?.close(); entry.bitmap = bitmap; }
          entry.warning = warnings.join('\n') || undefined;
          entry.status = 'ready';
          // Recheck after compilation/readback: an outdated target must never play.
          if (entry === this.desired()) {
            this.cardHosts.get(entry.uuid)!.append(this.canvas);
            this.live = entry;
            paper.animation.resume();
          }
        } catch (error) { this.entryFailed(entry, error); }
        if (!this.disposed) this.changed();
      }
    } finally { this.running = false; }
  }

  private fail(error: unknown): void {
    if (this.disposed || this.failure) return;
    this.failure = t('template.preview.unavailableDetail', describeError(error));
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
    window.removeEventListener('blur', this.blur);
    window.removeEventListener('focus', this.focus);
    document.removeEventListener('visibilitychange', this.visibility);
    this.live = null;
    this.lastOutput = null;
    this.cardHosts.clear();
    this.host.append(this.canvas);
    const paper = this.paper;
    this.paper = null;
    try {
      try {
        paper?.removeEventListener('devicelost', this.deviceLost);
        paper?.removeEventListener('rendererror', this.renderError);
        paper?.removeEventListener('frame', this.frame);
      }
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
  return (canvas) => N1Paper.create({ canvas, wasmUrl });
}
