// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { beforeEach, expect, test, vi } from 'vitest';
import defaultWgslSource from './stroke.wgsl?raw';
import { SHADER_API_VERSION, scanShaderParameters } from './shader-abi.ts';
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
    getBaseTexture() { return {}; }
    endFrame() {}
    resize() {}
    destroy() {}
  },
}));

vi.mock('./layer.ts', () => ({
  Layer: class {
    constructor(
      _renderer, _device, _context, _wasmModule, isPaperStrokeActive,
      onMaterialChange, _onBrushChange, _onLayerColorChange, assertCanModify,
    ) {
      this.viewer = { left: 0, top: 0, zoom: 1, viewToWorld: () => {} };
      this.assertCanModify = assertCanModify;
      this.file = null;
      this.destroyed = false;
      this.index = runtime.nextLayer++;
      this.brush = { baseWidth: 0.01 };
      this.brushMaterial = createBrushMaterial({
        assertAlive: () => {
          if (this.destroyed) throw new Error('Layer has been destroyed');
        },
        assertCanModify: () => this.assertCanModify?.(),
        isStrokeActive: () => Boolean(isPaperStrokeActive?.()),
        onMaterialChange: () => {
          onMaterialChange?.();
        },
      });
    }

    getBrushMaterial() { return this.brushMaterial; }
    getBrush() { return this.brush; }
    setBrush(brush) {
      this.assertCanModify?.();
      this.brush = brush;
    }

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
          version: 2,
          baseWidth: this.brush.baseWidth ?? 0.01,
        },
        brushMaterial: {
          type: this.brushMaterial.getType(),
          version: this.brushMaterial.getVersion(),
          shaderApiVersion: this.brushMaterial.getShaderApiVersion(),
          shaderSource: this.brushMaterial.getShaderSource(),
        },
      });
    }

    strokeStart(_x, _y, _radius) {}
    strokeDrawing(_x, _y, _radius) {}
    strokeEnd() { return false; }
    strokeCancel() { return false; }
    eraseStrokes(_x, _y, _radius) { return false; }
    eraseEnd() { return false; }
    eraseCancel() { return false; }
    _getShaderParameters() { return this.brushMaterial._getShaderParameters(); }
    _renderFullRebuild() { return true; }
    resize() {}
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
      shaderApiVersion: SHADER_API_VERSION,
      shaderSource: defaultWgslSource,
    },
  });
}

function createPaper() {
  const paper = new N1Paper({ canvas: { width: 64, height: 64 }, wasmUrl: '/n1paper-core.wasm' });
  paper.renderer = { canvas: paper.canvas, device: {}, context: {}, destroy() {} };
  paper.wasmModule = {};
  paper._layerManager.createInitial();
  paper._createPaperLayers();
  for (const layer of paper._layerManager.layers) layer.file = layerFile();
  paper.activeBrush = { baseWidth: 0.01 };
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

test('BrushMaterial 修改权限在入队阶段拒绝时异步返回 rejection，恢复后队列可继续', async () => {
  let allowed = false;
  const prepareShaderSource = vi.fn(async (source) => ({
    candidate: source,
    diagnostics: [],
    ...scanShaderParameters(source),
  }));
  const material = createBrushMaterial({
    assertAlive: vi.fn(),
    assertCanModify: () => {
      if (!allowed) throw new Error('Layer is being replaced');
    },
    isStrokeActive: () => false,
    prepareShaderSource,
  });

  let pending;
  expect(() => { pending = material.setShaderSource('rejected at enqueue'); }).not.toThrow();
  await expect(pending).rejects.toThrow('Layer is being replaced');
  expect(prepareShaderSource).not.toHaveBeenCalled();
  expect(material.getShaderSource()).toBe(defaultWgslSource);

  allowed = true;
  await material.setShaderSource('recovered after enqueue rejection');
  expect(material.getShaderSource()).toBe('recovered after enqueue rejection');
});

test('BrushMaterial 排队等待时权限失效会拒绝该项，后续更新仍可继续', async () => {
  let releaseFirstCandidate;
  let signalFirstCandidateStarted;
  const firstCandidateStarted = new Promise((resolve) => { signalFirstCandidateStarted = resolve; });
  const firstCandidate = new Promise((resolve) => { releaseFirstCandidate = resolve; });
  const prepareShaderSource = vi.fn(async (source) => {
    if (source === 'first queued candidate') {
      signalFirstCandidateStarted();
      await firstCandidate;
    }
    return { candidate: source, diagnostics: [], ...scanShaderParameters(source) };
  });
  let allowed = true;
  const material = createBrushMaterial({
    assertAlive: vi.fn(),
    assertCanModify: () => {
      if (!allowed) throw new Error('Permission expired while queued');
    },
    isStrokeActive: () => false,
    prepareShaderSource,
    onMaterialChange: () => { allowed = false; },
  });

  const first = material.setShaderSource('first queued candidate');
  await firstCandidateStarted;
  const queued = material.setShaderSource('waited candidate');
  releaseFirstCandidate();

  await first;
  await expect(queued).rejects.toThrow('Permission expired while queued');
  expect(material.getShaderSource()).toBe('first queued candidate');
  expect(prepareShaderSource.mock.calls.map(([source]) => source)).toEqual(['first queued candidate']);

  allowed = true;
  await material.setShaderSource('recovered after queued rejection');
  expect(material.getShaderSource()).toBe('recovered after queued rejection');
});

test('BrushMaterial 编译完成但提交前权限失效时保持原状态，恢复后可更新', async () => {
  let allowed = true;
  let releaseCandidate;
  let signalCandidateStarted;
  const candidateStarted = new Promise((resolve) => { signalCandidateStarted = resolve; });
  const candidate = new Promise((resolve) => { releaseCandidate = resolve; });
  const commitShaderSource = vi.fn();
  const material = createBrushMaterial({
    assertAlive: vi.fn(),
    assertCanModify: () => {
      if (!allowed) throw new Error('Permission expired before commit');
    },
    isStrokeActive: () => false,
    prepareShaderSource: async (source) => {
      if (source === 'candidate pending permission') {
        signalCandidateStarted();
        await candidate;
      }
      return { candidate: source, diagnostics: [], ...scanShaderParameters(source) };
    },
    commitShaderSource,
  });

  const pending = material.setShaderSource('candidate pending permission');
  await candidateStarted;
  allowed = false;
  releaseCandidate();
  await expect(pending).rejects.toThrow('Permission expired before commit');
  expect(material.getShaderSource()).toBe(defaultWgslSource);
  expect(commitShaderSource).not.toHaveBeenCalled();

  allowed = true;
  await material.setShaderSource('recovered before commit');
  expect(material.getShaderSource()).toBe('recovered before commit');
  expect(commitShaderSource).toHaveBeenCalledOnce();
});

test('新建和新增 Layer 都拥有完整且独立的默认 BrushMaterial', async () => {
  const paper = createPaper();
  const [first, second] = paper.layers.items;
  const firstMaterial = first.getBrushMaterial();
  const secondMaterial = second.getBrushMaterial();

  expect(firstMaterial.getType()).toBe('wgsl');
  expect(firstMaterial.getVersion()).toBe(3);
  expect(firstMaterial.getShaderApiVersion()).toBe(SHADER_API_VERSION);
  expect(firstMaterial.getShaderSource()).toBe(defaultWgslSource);
  expect(secondMaterial.getShaderSource()).toBe(defaultWgslSource);
  expect(defaultWgslSource).not.toContain('@vertex');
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
  expect(pointSample).toContain('distance - point.radius');
  expect(segmentSample).toContain('return uneven_capsule_sample(world_position, first, second);');
  for (const input of ['tilt', 'orientation']) {
    expect(defaultWgslSource).not.toContain(`.${input}`);
  }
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
  expect(material.getShaderApiVersion()).toBe(SHADER_API_VERSION);

  for (const blank of ['', ' ', '\n', '\t\r\n']) {
    await material.setShaderSource(blank);
    expect(material.getShaderSource()).toBe(blank);
  }
  await expect(material.setShaderSource(null)).rejects.toThrow('shader source must be a string');
});

test.each(['draw', 'erase'])('active %s 期间拒绝修改 BrushMaterial，且成功修改产生 material contentchange', async (type) => {
  const paper = createPaper();
  const material = paper.layers.active.getBrushMaterial();
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));

  await material.setShaderSource('runtime-only shader');
  expect(events).toEqual([{ type: 'contentchange', source: 'material' }]);

  paper.beginStroke({ x: 0, y: 0, radius: 0.005 }, type);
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
