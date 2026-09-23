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
    constructor(_renderer, _device, _context, _wasmModule, isPaperStrokeActive, onMaterialChange) {
      this.viewer = { left: 0, top: 0, zoom: 1, viewToWorld: () => {} };
      this.lastViewer = { copyFrom: () => {} };
      this.file = null;
      this.destroyed = false;
      this.index = runtime.nextLayer++;
      this.brush = { type: 'brush', baseWidth: 0.01, color: 0xFFFFFFFF };
      this.brushMaterial = createBrushMaterial({
        assertAlive: () => {
          if (this.destroyed) throw new Error('Layer has been destroyed');
        },
        isStrokeActive: () => Boolean(isPaperStrokeActive?.()),
        onMaterialChange,
      });
    }

    getBrushMaterial() { return this.brushMaterial; }
    getBrush() { return this.brush; }
    setBrush(brush) { this.brush = brush; }

    async importLayerFile(file) {
      this.file = file;
      const decoded = runtime.decodeLayerFile(file);
      Object.assign(this.viewer, decoded.view);
      if (decoded.brushMaterial) {
        await this.brushMaterial.updateDefinition({
          shaderSource: decoded.brushMaterial.shaderSource,
        });
      }
    }

    exportLayerFile() {
      const decoded = runtime.decodeLayerFile(this.file);
      return encodeLayerFile({
        ...decoded,
        brush: {
          name: this.brush.name ?? 'Default Brush',
          type: this.brush.type ?? 'brush',
          version: 1,
          baseWidth: this.brush.baseWidth ?? 0.01,
          color: this.brush.color ?? 0xFFFFFFFF,
        },
        brushMaterial: {
          type: this.brushMaterial.getType(),
          version: this.brushMaterial.getVersion(),
          shaderApiVersion: this.brushMaterial.getShaderApiVersion(),
          shaderSource: this.brushMaterial.getShaderSource(),
        },
      });
    }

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
    brushMaterial: {
      type: 'wgsl',
      version: 3,
      shaderApiVersion: 4,
      shaderSource: defaultWgslSource,
    },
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

test('候选更新 hook 可同步或异步完成，失败时保持已提交源码', async () => {
  let releaseCandidate;
  const candidateReady = new Promise((resolve) => { releaseCandidate = resolve; });
  const owner = {
    assertAlive: vi.fn(),
    isStrokeActive: () => false,
    updateShaderSource: vi.fn(() => candidateReady),
  };
  const material = createBrushMaterial(owner);

  const pending = material.setShaderSource('async candidate');
  expect(material.getShaderSource()).toBe(defaultWgslSource);
  releaseCandidate();
  await pending;
  expect(material.getShaderSource()).toBe('async candidate');

  owner.updateShaderSource.mockImplementation(() => {
    throw new Error('candidate compilation failed');
  });
  await expect(material.setShaderSource('invalid candidate'))
    .rejects.toThrow('candidate compilation failed');
  expect(material.getShaderSource()).toBe('async candidate');

  owner.updateShaderSource.mockImplementation(() => undefined);
  await material.setShaderSource('sync candidate');
  expect(material.getShaderSource()).toBe('sync candidate');
});

test('新建和新增 Layer 都拥有完整且独立的默认 BrushMaterial', async () => {
  const paper = createPaper();
  const [first, second] = paper.layers.items;
  const firstMaterial = first.getBrushMaterial();
  const secondMaterial = second.getBrushMaterial();

  expect(firstMaterial.getType()).toBe('wgsl');
  expect(firstMaterial.getVersion()).toBe(3);
  expect(firstMaterial.getShaderApiVersion()).toBe(4);
  expect(firstMaterial.getShaderSource()).toBe(defaultWgslSource);
  expect(secondMaterial.getShaderSource()).toBe(defaultWgslSource);
  expect(defaultWgslSource).toContain('@vertex');
  expect(defaultWgslSource).toContain('@fragment');
  expect(defaultWgslSource).toContain('point.position');
  expect(defaultWgslSource).not.toContain('point.position.xy');
  const functionBody = (name) => {
    const start = defaultWgslSource.indexOf(`fn ${name}(`);
    const end = defaultWgslSource.indexOf('\n}', start);
    return defaultWgslSource.slice(start, end + 2);
  };
  const pointSample = functionBody('point_sample');
  const segmentSample = functionBody('segment_sample');
  expect(pointSample).toContain('distance - point.referenceRadius');
  expect(segmentSample).toContain('let center = mix(first.position, second.position, k);');
  expect(segmentSample).toContain('let radius = mix(first.referenceRadius, second.referenceRadius, k);');
  expect(segmentSample).toContain('distance - radius');
  for (const input of ['pressure', 'viewportSpeed', 'tilt', 'orientation']) {
    expect(defaultWgslSource).not.toContain(`.${input}`);
  }
  expect(defaultWgslSource).not.toContain('fn pressure_width_factor');
  expect(defaultWgslSource).not.toContain('fn normalize_viewport_speed');
  expect(defaultWgslSource).not.toContain('fn elliptical_radius');

  await firstMaterial.setShaderSource('not valid WGSL, but accepted as runtime text');

  expect(firstMaterial.getShaderSource()).toBe('not valid WGSL, but accepted as runtime text');
  expect(secondMaterial.getShaderSource()).toBe(defaultWgslSource);

  const added = paper.layers.add();
  expect(added.getBrushMaterial().getShaderSource()).toBe(defaultWgslSource);
});

test('BrushMaterial 逐字保存包括空白在内的任意字符串源码', async () => {
  const paper = createPaper();
  const material = paper.layers.active.getBrushMaterial();
  const source = '\n  // deliberately uncompiled\nfn shade() -> f32 { return 0.25; }\n\t';

  await material.setShaderSource(source);
  expect(material.getShaderSource()).toBe(source);
  expect(material.getType()).toBe('wgsl');
  expect(material.getVersion()).toBe(3);
  expect(material.getShaderApiVersion()).toBe(4);

  for (const blank of ['', ' ', '\n', '\t\r\n']) {
    await material.setShaderSource(blank);
    expect(material.getShaderSource()).toBe(blank);
  }
  await expect(material.setShaderSource(null)).rejects.toThrow('shader source must be a string');
});

test('active stroke 期间拒绝修改 BrushMaterial，且成功修改产生 material contentchange', async () => {
  const paper = createPaper();
  const material = paper.layers.active.getBrushMaterial();
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));

  await material.setShaderSource('runtime-only shader');
  expect(events).toEqual([{ type: 'contentchange', source: 'material' }]);

  paper.beginStroke({ x: 0, y: 0, timestampUs: 1, viewportSpeed: 0 });
  await expect(material.setShaderSource('rejected during stroke'))
    .rejects.toThrow(/stroke is active/i);
  expect(material.getShaderSource()).toBe('runtime-only shader');
  paper.cancelStroke();

  await material.setShaderSource('runtime-only shader after stroke');
  expect(events).toEqual([
    { type: 'contentchange', source: 'material' },
    { type: 'contentchange', source: 'material' },
  ]);
});

test('删除、成功导入和销毁后使旧 PaperLayer 与 BrushMaterial handle 失效', async () => {
  const paper = createPaper();
  const [removed, survivor] = paper.layers.items;
  const removedMaterial = removed.getBrushMaterial();
  const survivorMaterial = survivor.getBrushMaterial();
  await removedMaterial.setShaderSource('removed layer shader');

  paper.layers.remove(removed);
  expect(() => removed.id).toThrow(/no longer valid/i);
  expect(() => removed.getBrushMaterial()).toThrow(/no longer valid/i);
  expect(() => removedMaterial.getShaderSource()).toThrow();
  expect(survivorMaterial.getShaderSource()).toBe(defaultWgslSource);

  await survivorMaterial.setShaderSource('before import');
  await paper.importPaperFile(importablePaperFile('layer-0', 'layer-1'));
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

test('export/import 持久化 BrushMaterial，且导出不清除当前 runtime 状态', async () => {
  const sourcePaper = createPaper();
  const sourceMaterial = sourcePaper.layers.active.getBrushMaterial();
  const shader = 'runtime shader persisted in PAPER';
  await sourceMaterial.setShaderSource(shader);
  const events = [];
  sourcePaper.addEventListener('contentchange', (event) => events.push(event));

  const exported = sourcePaper.exportPaperFile();
  const paperContainer = decodeContainer(exported);
  const layerDescriptor = decodeJsonPayload(decodeContainer(paperContainer.payloads[1]).payloads[0]);
  expect(JSON.stringify(layerDescriptor)).toContain(shader);
  expect(sourceMaterial.getShaderSource()).toBe(shader);
  expect(events).toEqual([]);

  const targetPaper = createPaper();
  await targetPaper.importPaperFile(exported);
  expect(decodePaperFile(exported).layers).toHaveLength(2);
  expect(targetPaper.layers.items[0].getBrushMaterial().getShaderSource()).toBe(shader);
  expect(targetPaper.layers.items[1].getBrushMaterial().getShaderSource()).toBe(defaultWgslSource);
});
