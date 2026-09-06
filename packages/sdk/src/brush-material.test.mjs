// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { beforeEach, expect, test, vi } from 'vitest';
import defaultWgslSource from './stroke.wgsl?raw';
import { createBrushMaterial } from './brush-material.ts';

const runtime = vi.hoisted(() => ({
  decodeLayerFile: null,
  nextLayer: 0,
}));

vi.mock('#n1paper-core', () => ({
  default: vi.fn(async () => ({
    UTF8ToString: () => '0.11.0',
    _sd_get_version: () => 1,
  })),
}));

vi.mock('./webgpu-renderer.ts', () => ({
  WebGPURenderer: class {
    async init() { this.device = {}; this.context = {}; }
    beginFrame() {}
    compositeLayers() {}
    endFrame() {}
    resize() {}
    destroy() {}
  },
}));

vi.mock('./layer.ts', () => ({
  Layer: class {
    constructor(_renderer, _device, _context, _wasmModule, isPaperStrokeActive) {
      this.viewer = { left: 0, top: 0, zoom: 1, viewToWorld: () => {} };
      this.lastViewer = { copyFrom: () => {} };
      this.file = null;
      this.destroyed = false;
      this.index = runtime.nextLayer++;
      this.brushMaterial = createBrushMaterial({
        assertAlive: () => {
          if (this.destroyed) throw new Error('Layer has been destroyed');
        },
        isStrokeActive: () => Boolean(isPaperStrokeActive?.()),
      });
    }

    getBrushMaterial() { return this.brushMaterial; }

    importLayerFile(file) {
      this.file = file;
      Object.assign(this.viewer, runtime.decodeLayerFile(file).view);
    }

    exportLayerFile() { return this.file; }

    strokeStart() {}
    strokeDrawing() {}
    strokeEnd() { return false; }
    strokeCancel() { return false; }
    getNeedsRedraw() { return false; }
    render() {}
    resize() {}
    setNeedsRedraw() {}
    setOpacity(value) { this.opacity = value; }
    destroy() { this.destroyed = true; }
  },
}));

import { N1Paper } from './n1paper.ts';
import { decodeContainer, decodeJsonPayload } from './paper-file/container.ts';
import { decodeLayerFile, encodeLayerFile } from './paper-file/layer-file.ts';
import { decodePaperFile, encodePaperFile } from './paper-file/paper-file.ts';

beforeEach(() => {
  runtime.decodeLayerFile = decodeLayerFile;
  runtime.nextLayer = 0;
});

function layerFile(left = 0, top = 0, zoom = 1) {
  return encodeLayerFile({
    view: { left, top, zoom },
    timeline: { pos: 0, end: 0 },
    pointsData: new Uint8Array(),
    strokesData: new Uint8Array(),
  });
}

function createPaper() {
  const paper = new N1Paper({ canvas: {}, wasmUrl: '/n1paper-core.wasm' });
  paper.renderer = { device: {}, context: {}, destroy() {} };
  paper.wasmModule = {};
  paper._layerManager.createInitial();
  paper._createPaperLayers();
  for (const layer of paper._layerManager.layers) layer.file = layerFile();
  paper.activeBrush = { type: 'brush' };
  paper.requestRender = vi.fn();
  return paper;
}

function importablePaperFile(...ids) {
  return encodePaperFile({
    layers: ids.map((id, index) => ({ id, file: layerFile(index + 1, index + 2) })),
  });
}

test('新建和新增 Layer 都拥有完整且独立的默认 BrushMaterial', () => {
  const paper = createPaper();
  const [first, second] = paper.layers.items;
  const firstMaterial = first.getBrushMaterial();
  const secondMaterial = second.getBrushMaterial();

  expect(firstMaterial.getType()).toBe('wgsl');
  expect(firstMaterial.getVersion()).toBe(1);
  expect(firstMaterial.getShaderSource()).toBe(defaultWgslSource);
  expect(secondMaterial.getShaderSource()).toBe(defaultWgslSource);
  expect(defaultWgslSource).toContain('@vertex');
  expect(defaultWgslSource).toContain('@fragment');

  firstMaterial.setShaderSource('not valid WGSL, but accepted as runtime text');

  expect(firstMaterial.getShaderSource()).toBe('not valid WGSL, but accepted as runtime text');
  expect(secondMaterial.getShaderSource()).toBe(defaultWgslSource);

  const added = paper.layers.add();
  expect(added.getBrushMaterial().getShaderSource()).toBe(defaultWgslSource);
});

test('BrushMaterial 逐字保存源码并拒绝空白源码', () => {
  const paper = createPaper();
  const material = paper.layers.active.getBrushMaterial();
  const source = '\n  // deliberately uncompiled\nfn shade() -> f32 { return 0.25; }\n\t';

  material.setShaderSource(source);
  expect(material.getShaderSource()).toBe(source);
  expect(material.getType()).toBe('wgsl');
  expect(material.getVersion()).toBe(1);

  for (const blank of ['', ' ', '\n', '\t\r\n']) {
    expect(() => material.setShaderSource(blank)).toThrow();
  }
  expect(material.getShaderSource()).toBe(source);
});

test('active stroke 期间拒绝修改 BrushMaterial，且 runtime 修改不触发 contentchange', () => {
  const paper = createPaper();
  const material = paper.layers.active.getBrushMaterial();
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));

  material.setShaderSource('runtime-only shader');
  expect(events).toEqual([]);

  paper.beginStroke({ x: 0, y: 0 });
  expect(() => material.setShaderSource('rejected during stroke')).toThrow(/stroke is active/i);
  expect(material.getShaderSource()).toBe('runtime-only shader');
  paper.cancelStroke();

  material.setShaderSource('runtime-only shader after stroke');
  expect(events).toEqual([]);
});

test('删除、成功导入和销毁后使旧 PaperLayer 与 BrushMaterial handle 失效', () => {
  const paper = createPaper();
  const [removed, survivor] = paper.layers.items;
  const removedMaterial = removed.getBrushMaterial();
  const survivorMaterial = survivor.getBrushMaterial();
  removedMaterial.setShaderSource('removed layer shader');

  paper.layers.remove(removed);
  expect(() => removed.id).toThrow(/no longer valid/i);
  expect(() => removed.getBrushMaterial()).toThrow(/no longer valid/i);
  expect(() => removedMaterial.getShaderSource()).toThrow();
  expect(survivorMaterial.getShaderSource()).toBe(defaultWgslSource);

  survivorMaterial.setShaderSource('before import');
  paper.importPaperFile(importablePaperFile('layer-0', 'layer-1'));
  expect(() => survivor.id).toThrow(/no longer valid/i);
  expect(() => survivor.getBrushMaterial()).toThrow(/no longer valid/i);
  expect(() => survivorMaterial.getShaderSource()).toThrow();
  expect(paper.layers.items[1].getBrushMaterial().getShaderSource()).toBe(defaultWgslSource);

  const current = paper.layers.active;
  const currentMaterial = current.getBrushMaterial();
  paper.destroy();
  expect(() => current.id).toThrow(/no longer valid/i);
  expect(() => current.getBrushMaterial()).toThrow(/no longer valid/i);
  expect(() => currentMaterial.getType()).toThrow();
});

test('export/import 不持久化 runtime BrushMaterial，且导出不清除当前 runtime 状态', () => {
  const sourcePaper = createPaper();
  const sourceMaterial = sourcePaper.layers.active.getBrushMaterial();
  const shader = 'runtime shader must not enter PAPER';
  sourceMaterial.setShaderSource(shader);
  const events = [];
  sourcePaper.addEventListener('contentchange', (event) => events.push(event));

  const exported = sourcePaper.exportPaperFile();
  const descriptor = decodeJsonPayload(decodeContainer(exported).payloads[0]);
  expect(JSON.stringify(descriptor)).not.toContain(shader);
  expect(sourceMaterial.getShaderSource()).toBe(shader);
  expect(events).toEqual([]);

  const targetPaper = createPaper();
  targetPaper.importPaperFile(exported);
  expect(decodePaperFile(exported).layers).toHaveLength(2);
  expect(targetPaper.layers.items.every((layer) => (
    layer.getBrushMaterial().getShaderSource() === defaultWgslSource
  ))).toBe(true);
});
