// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { beforeEach, expect, test, vi } from 'vitest';
import defaultWgslSource from './rollerball-pen.wgsl?raw';
import { SHADER_API_VERSION, scanShaderParameters } from './shader-abi.ts';
import { createBrushMaterial } from './brush-material.ts';

/** Metadata declared by the built-in default stroke shader. */
const DEFAULT_METADATA = Object.freeze({
  acceptStrokes: true,
  name: 'Ink Pen',
  name_zh_hans: '水性笔',
  description: "Draws this layer's strokes and adjusts their opacity smoothly when switching layers.",
  description_zh_hans: '绘制本层笔画，并在图层切换时平滑调整不透明度。',
});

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
      onMaterialChange, _onBrushChange, assertCanModify,
    ) {
      this.viewer = {
        left: 0, top: 0, zoom: 1, viewToWorld: () => {},
        copyFrom(other) { this.left = other.left; this.top = other.top; this.zoom = other.zoom; },
      };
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
        for (const [name, value] of Object.entries(decoded.brushMaterial.parameterValues ?? {})) {
          this.brushMaterial.setParameter(name, value);
        }
      }
      return { shaderVersionWarning: null, shaderParameterWarnings: [] };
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
          parameterValues: this.brushMaterial.getParameterValues(),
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
    _resetPersist() {}
    _advancePersist() {}
    _handlePersistFailure() {}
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
      version: 4,
      shaderApiVersion: SHADER_API_VERSION,
      shaderSource: defaultWgslSource,
      parameterValues: {},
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
  expect(firstMaterial.getVersion()).toBe(4);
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

test('编译失败 fallback 不公开默认 shader 参数或隐式颜色控制', async () => {
  const material = createBrushMaterial({
    assertAlive: vi.fn(),
    isStrokeActive: () => false,
    prepareShaderSource: async (source) => ({
      candidate: null,
      diagnostics: [{ line: 1, column: 1, message: 'compile failed' }],
      parameters: { n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false, n1_persist_pixel: null, n1_persist_memory: null },
      warnings: [],
    }),
  });
  await material.setShaderSource('/* @n1paper meta\\nn1_param_ink color #123456FF\\n*/\\nbroken');
  expect(material.isUsingFallbackPipeline()).toBe(true);
  expect(material.getParameterDefinitions()).toEqual([]);
  expect(material.getParameterValues()).toEqual({});
});

test('Shader 元数据缺省接受本层笔画，声明只改变元数据且不产生参数控件', async () => {
  const paper = createPaper();
  const material = paper.layers.active.getBrushMaterial();
  expect(material.getShaderMetadata()).toEqual(DEFAULT_METADATA);
  expect(Object.isFrozen(material.getShaderMetadata())).toBe(true);
  expect(material.getParameterDefinitions()).toMatchObject([
    { name: 'n1_param_color', type: 'color', description: expect.stringMatching(/\S/), description_zh_hans: expect.stringMatching(/\S/) },
    { name: 'n1_param_inactive_opacity', type: 'f32', defaultValue: Math.fround(0.4), min: 0, max: 1, control: 'number', label: 'Inactive Layer Opacity', label_zh_hans: '非激活层不透明度', description: expect.stringMatching(/\S/), description_zh_hans: expect.stringMatching(/\S/) },
  ]);
  expect(material.getParameterValues()).toEqual({ n1_param_color: '#000000FF', n1_param_inactive_opacity: Math.fround(0.4) });

  const declared = '/* @n1paper meta\nn1_layer_accept_strokes bool false\n*/\nruntime only shader';
  await material.setShaderSource(declared);
  expect(material.getShaderSource()).toBe(declared);
  expect(material.getShaderMetadata()).toEqual({ acceptStrokes: false });
  expect(Object.isFrozen(material.getShaderMetadata())).toBe(true);
  expect(material.getParameterDefinitions()).toEqual([]);
  expect(material.getParameterValues()).toEqual({});
  expect(material.isUsingFallbackPipeline()).toBe(false);
  expect(paper.layers.active.getBrushMaterial().getShaderMetadata()).toEqual({ acceptStrokes: false });

  // Re-applying the same source is not a state change.
  const events = [];
  paper.addEventListener('contentchange', (event) => events.push(event));
  await material.setShaderSource(declared);
  expect(events).toEqual([]);
  expect(material.getShaderMetadata()).toEqual({ acceptStrokes: false });

  await material.setShaderSource('/* @n1paper meta\nn1_layer_accept_strokes bool true\n*/\nruntime only shader');
  expect(material.getShaderMetadata()).toEqual({ acceptStrokes: true });
  expect(events).toEqual([{ type: 'contentchange', source: 'material' }]);
});

test('异步准备期间元数据保持已提交值，不可恢复失败不更新元数据', async () => {
  let releaseCandidate;
  const candidateReady = new Promise((resolve) => { releaseCandidate = resolve; });
  const material = createBrushMaterial({
    assertAlive: vi.fn(),
    isStrokeActive: () => false,
    prepareShaderSource: async (source) => {
      await candidateReady;
      return { candidate: source, diagnostics: [], ...scanShaderParameters(source) };
    },
  });
  expect(material.getShaderMetadata()).toEqual(DEFAULT_METADATA);

  const pending = material.setShaderSource('/* @n1paper meta\nn1_layer_accept_strokes bool false\n*/\npending shader');
  await Promise.resolve();
  expect(material.getShaderMetadata()).toEqual(DEFAULT_METADATA);
  releaseCandidate();
  await pending;
  expect(material.getShaderMetadata()).toEqual({ acceptStrokes: false });

  const failing = createBrushMaterial({
    assertAlive: vi.fn(),
    isStrokeActive: () => false,
    prepareShaderSource: async () => { throw new Error('pipeline failed'); },
  });
  await expect(failing.setShaderSource('/* @n1paper meta\nn1_layer_accept_strokes bool false\n*/\nrejected shader'))
    .rejects.toThrow('pipeline failed');
  expect(failing.getShaderSource()).toBe(defaultWgslSource);
  expect(failing.getShaderMetadata()).toEqual(DEFAULT_METADATA);
});

test('可恢复编译失败保留源码元数据，声明块自身有诊断时回落到默认值', async () => {
  const fallback = createBrushMaterial({
    assertAlive: vi.fn(),
    isStrokeActive: () => false,
    prepareShaderSource: async () => ({
      candidate: null,
      diagnostics: [{ line: 4, column: 1, message: 'compile failed' }],
      parameters: { n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false, n1_persist_pixel: null, n1_persist_memory: null },
      warnings: [],
    }),
  });
  const source = '/* @n1paper meta\nn1_layer_accept_strokes bool false\n*/\nbroken body';
  await fallback.setShaderSource(source);
  expect(fallback.getShaderSource()).toBe(source);
  expect(fallback.isUsingFallbackPipeline()).toBe(true);
  expect(fallback.getShaderMetadata()).toEqual({ acceptStrokes: false });
  expect(fallback.getParameterDefinitions()).toEqual([]);
  expect(fallback.getParameterValues()).toEqual({});

  // A rejected declaration set keeps default metadata instead of a partial declaration.
  const scanned = createBrushMaterial({
    assertAlive: vi.fn(),
    isStrokeActive: () => false,
    prepareShaderSource: async (shaderSource) => {
      const scan = scanShaderParameters(shaderSource);
      return { candidate: null, diagnostics: scan.diagnostics, parameters: scan.parameters, warnings: scan.warnings };
    },
  });
  const brokenSource = '/* @n1paper meta\nn1_layer_accept_strokes bool false\nn1_param_x f32 1\n*/\nbroken body';
  expect(scanShaderParameters(brokenSource).diagnostics).toHaveLength(1);
  await scanned.setShaderSource(brokenSource);
  expect(scanned.getShaderSource()).toBe(brokenSource);
  expect(scanned.getShaderMetadata()).toEqual({ acceptStrokes: true });
});

test('可恢复编译失败仍保留源码声明的名称与说明', async () => {
  const fallback = createBrushMaterial({
    assertAlive: vi.fn(),
    isStrokeActive: () => false,
    prepareShaderSource: async () => ({
      candidate: null,
      diagnostics: [{ line: 5, column: 1, message: 'compile failed' }],
      parameters: { n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false, n1_persist_pixel: null, n1_persist_memory: null },
      warnings: [],
    }),
  });
  const source = '/* @n1paper meta\nn1_layer_accept_strokes bool false\ntitle name="墨水晕染" description="让笔迹边缘柔化"\n*/\nbroken body';
  await fallback.setShaderSource(source);
  expect(fallback.getShaderSource()).toBe(source);
  expect(fallback.isUsingFallbackPipeline()).toBe(true);
  expect(fallback.getShaderMetadata()).toEqual({ acceptStrokes: false, name: '墨水晕染', description: '让笔迹边缘柔化' });
  expect(Object.isFrozen(fallback.getShaderMetadata())).toBe(true);
  expect(fallback.getParameterDefinitions()).toEqual([]);
  expect(fallback.getParameterValues()).toEqual({});

  // A rejected declaration set still drops the declared name and description with the rest.
  const scanned = createBrushMaterial({
    assertAlive: vi.fn(),
    isStrokeActive: () => false,
    prepareShaderSource: async (shaderSource) => {
      const scan = scanShaderParameters(shaderSource);
      return { candidate: null, diagnostics: scan.diagnostics, parameters: scan.parameters, warnings: scan.warnings };
    },
  });
  const brokenSource = '/* @n1paper meta\ntitle name="墨水晕染" description="让笔迹边缘柔化"\nn1_param_x f32 1\n*/\nbroken body';
  expect(scanShaderParameters(brokenSource).diagnostics).toHaveLength(1);
  await scanned.setShaderSource(brokenSource);
  expect(scanned.getShaderSource()).toBe(brokenSource);
  expect(scanned.getShaderMetadata()).toEqual({ acceptStrokes: true });
});

test('元数据随源码导出与导入，文件不新增独立字段', async () => {
  const sourcePaper = createPaper();
  const declared = '/* @n1paper meta\nn1_layer_accept_strokes bool false\n*/\nruntime shader persisted in PAPER';
  await sourcePaper.layers.active.getBrushMaterial().setShaderSource(declared);

  const exported = sourcePaper.exportPaperFile();
  const paperContainer = decodeContainer(exported);
  const layerDescriptor = decodeJsonPayload(decodeContainer(paperContainer.payloads[1]).payloads[0]);
  expect(layerDescriptor.brushMaterial.shaderSource).toBe(declared);
  expect(layerDescriptor.brushMaterial).not.toHaveProperty('metadata');
  expect(layerDescriptor.brushMaterial).not.toHaveProperty('acceptStrokes');

  const targetPaper = createPaper();
  await targetPaper.importPaperFile(exported);
  expect(targetPaper.layers.items[0].getBrushMaterial().getShaderSource()).toBe(declared);
  expect(targetPaper.layers.items[0].getBrushMaterial().getShaderMetadata()).toEqual({ acceptStrokes: false });
  expect(targetPaper.layers.items[1].getBrushMaterial().getShaderMetadata()).toEqual(DEFAULT_METADATA);
});

test('自定义参数验证类型、范围与规范化，并在定义提交时重置为声明默认值', async () => {
  const changes = [];
  const material = createBrushMaterial({
    assertAlive: vi.fn(),
    isStrokeActive: () => false,
    onParameterValuesChange: (values) => changes.push(values),
  });
  const declaration = '/* @n1paper meta\nn1_param_gain f32 0.25 min=0 max=1\nn1_param_count i32 -2 min=-100 max=100\nn1_param_enabled bool false\nn1_param_tint color #abcdef80\n*/\nshader';
  await material.setShaderSource(declaration);
  expect(material.getParameterDefinitions().map(({ name, type }) => ({ name, type }))).toEqual([
    { name: 'n1_param_gain', type: 'f32' },
    { name: 'n1_param_count', type: 'i32' },
    { name: 'n1_param_enabled', type: 'bool' },
    { name: 'n1_param_tint', type: 'color' },
  ]);
  expect(material.getParameterValues()).toEqual({
    n1_param_gain: 0.25,
    n1_param_count: -2,
    n1_param_enabled: false,
    n1_param_tint: '#ABCDEF80',
  });
  expect(Object.isFrozen(material.getParameterValues())).toBe(true);
  for (const [name, value] of [
    ['n1_param_gain', 1.01], ['n1_param_gain', Infinity], ['n1_param_gain', Number.MIN_VALUE],
    ['n1_param_count', 1.5], ['n1_param_count', 2147483648],
    ['n1_param_enabled', 1], ['n1_param_tint', '#abcdef'], ['missing', 1],
  ]) expect(() => material.setParameter(name, value)).toThrow();
  expect(material.getParameterValues()).toEqual({
    n1_param_gain: 0.25, n1_param_count: -2, n1_param_enabled: false, n1_param_tint: '#ABCDEF80',
  });
  material.setParameter('n1_param_gain', 0.5);
  material.setParameter('n1_param_count', 12);
  material.setParameter('n1_param_enabled', true);
  material.setParameter('n1_param_tint', '#123456ab');
  expect(material.getParameterValues()).toEqual({
    n1_param_gain: 0.5, n1_param_count: 12, n1_param_enabled: true, n1_param_tint: '#123456AB',
  });
  expect(changes.at(-1)).toBe(material.getParameterValues());
  await material.setShaderSource('next shader');
  expect(material.getParameterValues()).toEqual({});
});

test('BrushMaterial 逐字保存包括空白在内的任意字符串源码', async () => {
  const paper = createPaper();
  const material = paper.layers.active.getBrushMaterial();
  const source = '\n  // deliberately uncompiled\nfn shade() -> f32 { return 0.25; }\n\t';

  await material.setShaderSource(source);
  expect(material.getShaderSource()).toBe(source);
  expect(material.getType()).toBe('wgsl');
  expect(material.getVersion()).toBe(4);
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
  expect(() => survivorMaterial.getShaderMetadata()).toThrow();
  expect(paper.layers.items[1].getBrushMaterial().getShaderSource()).toBe(defaultWgslSource);

  const current = paper.layers.active;
  const currentMaterial = current.getBrushMaterial();
  paper.destroy();
  expect(() => current.id).toThrow(/no longer valid/i);
  expect(() => current.getBrushMaterial()).toThrow(/no longer valid/i);
  expect(() => currentMaterial.getType()).toThrow();
  expect(() => currentMaterial.getShaderMetadata()).toThrow();
});

test('export/import 持久化 BrushMaterial，且导出不清除当前 runtime 状态', async () => {
  const sourcePaper = createPaper();
  const sourceMaterial = sourcePaper.layers.active.getBrushMaterial();
  const shader = '/* @n1paper meta\nn1_param_ink color #000000FF\n*/\nruntime shader persisted in PAPER';
  await sourceMaterial.setShaderSource(shader);
  sourceMaterial.setParameter('n1_param_ink', '#12345678');
  const events = [];
  sourcePaper.addEventListener('contentchange', (event) => events.push(event));

  const exported = sourcePaper.exportPaperFile();
  const paperContainer = decodeContainer(exported);
  const layerDescriptor = decodeJsonPayload(decodeContainer(paperContainer.payloads[1]).payloads[0]);
  expect(layerDescriptor.brushMaterial.shaderSource).toBe(shader);
  expect(layerDescriptor.brushMaterial.version).toBe(4);
  expect(layerDescriptor.brushMaterial.parameterValues).toEqual({ n1_param_ink: '#12345678' });
  expect(sourceMaterial.getShaderSource()).toBe(shader);
  expect(events).toEqual([]);

  const targetPaper = createPaper();
  await targetPaper.importPaperFile(exported);
  expect(decodePaperFile(exported).layers).toHaveLength(2);
  expect(targetPaper.layers.items[0].getBrushMaterial().getShaderSource()).toBe(shader);
  expect(targetPaper.layers.items[0].getBrushMaterial().getParameterValues()).toEqual({ n1_param_ink: '#12345678' });
  expect(targetPaper.layers.items[1].getBrushMaterial().getShaderSource()).toBe(defaultWgslSource);
  expect(targetPaper.layers.items[1].getBrushMaterial().getParameterValues()).not.toHaveProperty('n1_param_ink');
});
