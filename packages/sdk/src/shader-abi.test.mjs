// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import shaderApiDocumentation from '../docs/shader-api.md?raw';
import shaderApiDocumentationZh from '../docs/shader-api.zh.md?raw';
import { composeShaderModule, scanShaderAbiUsage, scanShaderParameters, selectLocalizedText, shaderPipelineKey, SHADER_API_VERSION, COMPATIBLE_SHADER_API_VERSION, isCompatibleShaderApiVersion, persistBufferByteLength, persistBufferElementCount } from './shader-abi.ts';

const block = (body) => `/* @n1paper meta\n${body}\n*/`;
const scan = (body) => scanShaderParameters(block(body));

test('API v21 and built-in defaults use canonical f32 values', () => {
    expect(SHADER_API_VERSION).toBe(21);
    expect(COMPATIBLE_SHADER_API_VERSION).toBe(20);
    expect(shaderPipelineKey('source', SHADER_API_VERSION)).toBe('shader-api:21;runtime:21;source');
    const defaults = { n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false, n1_persist_pixel: null, n1_persist_memory: null };
    expect(scanShaderParameters('').parameters).toEqual(defaults);
    expect(scanShaderParameters('').metadata).toEqual({ acceptStrokes: true });
    for (const source of [
        block('n1_animation_continuous bool true\nn1_animation_layer_switch_time f32 0.3'),
        block('n1_animation_layer_switch_time f32 3e-1\nn1_animation_continuous bool true').replaceAll('\n', '\r\n'),
    ]) {
        const result = scanShaderParameters(source);
        expect(result.diagnostics).toEqual([]);
        expect(result.warnings).toEqual([]);
        expect(result.definitions).toEqual([]);
        expect(result.metadata).toEqual({ acceptStrokes: true });
        expect(result.parameters).toEqual({ ...defaults, n1_animation_continuous: true, n1_animation_layer_switch_time: Math.fround(0.3) });
        expect(Object.isFrozen(result.parameters)).toBe(true);
    }
    expect(scan('n1_animation_layer_switch_time f32 0').parameters.n1_animation_layer_switch_time).toBe(0);
});

test('n1_animation_pointer is a built-in bool dependency without controls or definitions', () => {
    const defaults = { n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false, n1_persist_pixel: null, n1_persist_memory: null };
    const enabled = scan('n1_animation_pointer bool true');
    expect(enabled.diagnostics).toEqual([]);
    expect(enabled.warnings).toEqual([]);
    expect(enabled.definitions).toEqual([]);
    expect(enabled.parameters).toEqual({ ...defaults, n1_animation_pointer: true });
    expect(Object.isFrozen(enabled.parameters)).toBe(true);

    const disabled = scan('n1_animation_pointer bool false');
    expect(disabled.diagnostics).toEqual([]);
    expect(disabled.parameters).toEqual(defaults);

    // Built-ins stay out of custom parameter definitions and values.
    const mixed = scan('n1_animation_pointer bool true\nn1_param_ptr f32 1 min=0 max=2');
    expect(mixed.diagnostics).toEqual([]);
    expect(mixed.definitions).toMatchObject([{ name: 'n1_param_ptr' }]);

    // The dependency declaration never generates an accessor of the same name.
    const composed = composeShaderModule(block('n1_animation_pointer bool true'), SHADER_API_VERSION).source;
    expect(composed).not.toContain('fn n1_animation_pointer()');
    expect(composed).toContain('fn n1_pointer() -> N1Pointer');
});

test('n1_layer_accept_strokes publishes metadata without definitions, values or accessors', () => {
    const defaults = { n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false, n1_persist_pixel: null, n1_persist_memory: null };
    expect(scan('n1_animation_pointer bool true').metadata).toEqual({ acceptStrokes: true });

    const omitted = scan('n1_layer_accept_strokes bool false');
    expect(omitted.diagnostics).toEqual([]);
    expect(omitted.warnings).toEqual([]);
    expect(omitted.metadata).toEqual({ acceptStrokes: false });
    expect(Object.isFrozen(omitted.metadata)).toBe(true);
    // Metadata stays out of the animation parameters, custom definitions and rendered controls.
    expect(omitted.parameters).toEqual(defaults);
    expect(omitted.definitions).toEqual([]);
    expect(scan('n1_layer_accept_strokes bool true').metadata).toEqual({ acceptStrokes: true });

    // A custom parameter still takes the first slot when the declaration comes first.
    const mixed = scan('n1_layer_accept_strokes bool false\nn1_param_x f32 1 min=0 max=1');
    expect(mixed.diagnostics).toEqual([]);
    expect(mixed.metadata).toEqual({ acceptStrokes: false });
    expect(mixed.definitions).toMatchObject([{ name: 'n1_param_x' }]);
    const composed = composeShaderModule(block('n1_layer_accept_strokes bool false\nn1_param_x f32 1 min=0 max=1'), SHADER_API_VERSION).source;
    expect(composed).not.toContain('fn n1_layer_accept_strokes()');
    expect(composed).toContain('fn n1_param_x() -> f32 { return bitcast<f32>(n1_internal_parameters.values[0].x); }');

    for (const declaration of [
        'n1_layer_accept_strokes', 'n1_layer_accept_strokes bool', 'n1_layer_accept_strokes 1',
        'n1_layer_accept_strokes bool 1', 'n1_layer_accept_strokes bool TRUE',
        'n1_layer_accept_strokes f32 false', 'n1_layer_accept_strokes int false',
        'n1_layer_accept_strokes bool false control=switch', 'n1_layer_accept_strokes bool false min=0 max=1',
    ]) expect(scan(declaration).diagnostics, declaration).toMatchObject([{ line: 2, column: 1 }]);

    // An unreliable declaration set keeps the documented default instead of a partial value.
    const duplicated = scan('n1_layer_accept_strokes bool false\nn1_layer_accept_strokes bool false');
    expect(duplicated.diagnostics).toMatchObject([{ line: 3 }]);
    expect(duplicated.metadata).toEqual({ acceptStrokes: true });
    const broken = scan('n1_layer_accept_strokes bool false\nn1_param_x f32 1');
    expect(broken.diagnostics).toHaveLength(1);
    expect(broken.metadata).toEqual({ acceptStrokes: true });
    expect(scanShaderParameters(block('n1_layer_accept_strokes bool false') + '\n' + block('')).metadata)
        .toEqual({ acceptStrokes: true });
});

test('title line declares effect name and description as display metadata', () => {
    const defaults = { n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false, n1_persist_pixel: null, n1_persist_memory: null };
    const declared = scan('title name="墨水晕染" description="让笔迹边缘柔化"');
    expect(declared.diagnostics).toEqual([]);
    expect(declared.warnings).toEqual([]);
    expect(declared.metadata).toEqual({ acceptStrokes: true, name: '墨水晕染', description: '让笔迹边缘柔化' });
    expect(Object.isFrozen(declared.metadata)).toBe(true);
    // The line never becomes a parameter, a definition or a generated accessor.
    expect(declared.parameters).toEqual(defaults);
    expect(declared.definitions).toEqual([]);
    const source = block('title name="墨水晕染" description="让笔迹边缘柔化"\nn1_param_x f32 1 min=0 max=1');
    const composed = composeShaderModule(source, SHADER_API_VERSION).source;
    expect(composed).toContain('fn n1_param_x()');
    expect(composed).not.toContain('fn 墨水晕染');

    // Attributes are order-independent and each one is optional.
    expect(scan('title description="让笔迹边缘柔化" name="墨水晕染"').metadata)
        .toEqual({ acceptStrokes: true, name: '墨水晕染', description: '让笔迹边缘柔化' });
    expect(scan('title name="墨水晕染"').metadata).toEqual({ acceptStrokes: true, name: '墨水晕染' });
    expect(scan('title description="让笔迹边缘柔化"').metadata).toEqual({ acceptStrokes: true, description: '让笔迹边缘柔化' });
    expect(scan('title name="墨水晕染"').metadata).not.toHaveProperty('description');
    expect(scan('title description="让笔迹边缘柔化"').metadata).not.toHaveProperty('name');

    // Values are trimmed; an empty value counts as undeclared.
    expect(scan('title name="  墨水晕染  " description="  柔化  "').metadata)
        .toEqual({ acceptStrokes: true, name: '墨水晕染', description: '柔化' });
    expect(scan('title name="   " description=""').metadata).toEqual({ acceptStrokes: true });
    expect(scan('title name="   "').metadata).not.toHaveProperty('name');

    // A bare title line is a valid no-op that still occupies the single title line.
    expect(scan('title').metadata).toEqual({ acceptStrokes: true });
    expect(scan('title // 空声明').metadata).toEqual({ acceptStrokes: true });
    expect(scan('  title  ').metadata).toEqual({ acceptStrokes: true });
    expect(scan('title name="墨水晕染" // 行内注释').metadata).toEqual({ acceptStrokes: true, name: '墨水晕染' });

    // The declaration combines with stroke metadata and keeps its own line.
    const mixed = scanShaderParameters(`// license\n/* @n1paper meta\n\n\tn1_layer_accept_strokes bool false\n\ttitle name="墨水晕染" description="让笔迹边缘柔化" // inline\n */`);
    expect(mixed.diagnostics).toEqual([]);
    expect(mixed.metadata).toEqual({ acceptStrokes: false, name: '墨水晕染', description: '让笔迹边缘柔化' });
    expect(mixed.definitions).toEqual([]);
});

test('malformed title lines report title-line diagnostics with a source line', () => {
    const cases = [
        ['title name=帮助', 'expected a double-quoted string'],
        ["title name='帮助'", 'expected a double-quoted string'],
        ['title description="未闭合', 'the double quote is not closed'],
        ['title name="甲""乙"', 'unexpected text after the closing quote'],
        ['title name="甲" description=帮助', 'expected a double-quoted string'],
        ['title name="甲" description=', 'expected a double-quoted string'],
        ['title name="甲" name="乙"', 'Duplicate title attribute'],
        ['title label="甲"', 'Invalid or unknown title attribute "label"'],
        ['title note="甲"', 'Invalid or unknown title attribute "note"'],
        ['title name="甲" control=number', 'Invalid or unknown title attribute "control"'],
        ['title name="甲" extra', 'Invalid title line'],
        ['title name="甲" description', 'Invalid title line'],
        ['title name="甲" n1_param_y f32 1', 'Invalid title line'],
        ['title=1', 'Invalid title line'],
        ['title="x"', 'Invalid title line'],
        ['title = 1', 'Invalid title line'],
    ];
    for (const [declaration, message] of cases) {
        const result = scan(declaration);
        expect(result.diagnostics, declaration).toHaveLength(1);
        expect(result.diagnostics[0], declaration).toMatchObject({ line: 2, column: 1 });
        expect(result.diagnostics[0].message, declaration).toContain(message);
        expect(result.metadata, declaration).toEqual({ acceptStrokes: true });
    }

    // Lexical failures on the title line are reported as title errors, not parameter-format errors.
    const unclosed = scan('title description="unclosed').diagnostics;
    expect(unclosed).toMatchObject([{ line: 2, message: expect.stringContaining('title attribute') }]);
    expect(unclosed[0].message).toContain('the double quote is not closed');

    // A title line never spans lines: the continuation is read as an ordinary parameter line.
    expect(scan('title name="甲"\ndescription="乙"').diagnostics).toMatchObject([{ line: 3 }]);
});

test('names that merely start with title stay on the parameter path', () => {
    // A legal custom parameter whose name contains title still parses as a parameter.
    const legal = scan('n1_param_title f32 1 min=0 max=1\nn1_param_metadata bool true');
    expect(legal.diagnostics).toEqual([]);
    expect(legal.definitions).toMatchObject([
        { name: 'n1_param_title', type: 'f32' },
        { name: 'n1_param_metadata', type: 'bool' },
    ]);

    // A line whose first token is not exactly `title` stays a parameter line, so it reports a
    // parameter-name error instead of a title-line error.
    for (const declaration of ['metadata f32 1 min=0 max=1', 'title_x f32 1 min=0 max=1', 'titles f32 1 min=0 max=1', 'titleX f32 1 min=0 max=1']) {
        const result = scan(declaration);
        expect(result.diagnostics, declaration).toHaveLength(1);
        expect(result.diagnostics[0].message, declaration).toContain('Unknown or conflicting shader parameter');
        expect(result.diagnostics[0].message, declaration).not.toContain('title line');
        expect(result.metadata, declaration).toEqual({ acceptStrokes: true });
    }

    // API v16 rejects the old attribute-style declaration on the ordinary parameter path.
    const oldDeclaration = scan(['meta', 'name="旧名称"', 'description="旧说明"'].join(' '));
    expect(oldDeclaration.diagnostics).toEqual([{
        line: 2,
        column: 1,
        message: 'Expected "name type default [key=value ...]" on one line.',
    }]);
    expect(oldDeclaration.metadata).toEqual({ acceptStrokes: true });

    // A well-shaped parameter declaration using the old keyword reports an unknown parameter.
    for (const declaration of ['meta bool true', 'meta f32 1 min=0 max=1']) {
        const result = scan(declaration);
        expect(result.diagnostics, declaration).toHaveLength(1);
        expect(result.diagnostics[0].message, declaration).toContain('Unknown or conflicting shader parameter');
        expect(result.diagnostics[0].message, declaration).not.toContain('title line');
        expect(result.metadata, declaration).toEqual({ acceptStrokes: true });
    }
});

test('name is only valid on the title line and stays unknown on a parameter line', () => {
    for (const declaration of [
        'n1_param_x f32 1 min=0 max=1 name="标签"',
        'n1_param_x bool true name="标签"',
        'n1_layer_accept_strokes bool false name="标签"',
    ]) {
        const result = scan(declaration);
        expect(result.diagnostics, declaration).toHaveLength(1);
        expect(result.diagnostics[0].message, declaration).toContain('unknown shader parameter attribute');
    }
    // description keeps its parameter-line meaning next to the effect-level title line.
    const result = scan('title name="墨水晕染" description="效果说明"\nn1_param_x f32 1 min=0 max=1 description="控件说明"');
    expect(result.diagnostics).toEqual([]);
    expect(result.metadata).toEqual({ acceptStrokes: true, name: '墨水晕染', description: '效果说明' });
    expect(result.definitions[0]).toMatchObject({ name: 'n1_param_x', description: '控件说明' });
});

test('more than one title line is a duplicate title line error', () => {
    for (const declaration of [
        'title\ntitle',
        'title name="   "\ntitle description="乙"',
        'title name="甲"\ntitle',
        'title\ntitle name="甲"',
        'title // 注释\ntitle name="甲"',
    ]) {
        const result = scan(declaration);
        expect(result.diagnostics, declaration).toMatchObject([{ line: 3, message: expect.stringContaining('Duplicate title line') }]);
        expect(result.metadata, declaration).toEqual({ acceptStrokes: true });
    }
});

test('any block diagnostic drops the declared name and description together', () => {
    const fallback = scan('title name="墨水晕染" description="让笔迹边缘柔化"\nn1_param_x f32 1');
    expect(fallback.diagnostics).toHaveLength(1);
    expect(fallback.metadata).toEqual({ acceptStrokes: true });
    expect(fallback.metadata).not.toHaveProperty('name');
    expect(fallback.metadata).not.toHaveProperty('description');

    const withStrokes = scan('n1_layer_accept_strokes bool false\ntitle name="墨水晕染"\nn1_param_x f32 1');
    expect(withStrokes.diagnostics).toHaveLength(1);
    expect(withStrokes.metadata).toEqual({ acceptStrokes: true });

    // The declared value survives when the block itself is well formed.
    const accepted = scan('n1_layer_accept_strokes bool false\ntitle name="墨水晕染"');
    expect(accepted.diagnostics).toEqual([]);
    expect(accepted.metadata).toEqual({ acceptStrokes: false, name: '墨水晕染' });
});

test('the declared compatibility range accepts v20 and v21', () => {
    expect(isCompatibleShaderApiVersion(SHADER_API_VERSION)).toBe(true);
    expect(isCompatibleShaderApiVersion(COMPATIBLE_SHADER_API_VERSION)).toBe(true);
    expect(isCompatibleShaderApiVersion(20)).toBe(true);
    expect(isCompatibleShaderApiVersion(19)).toBe(false);
    expect(isCompatibleShaderApiVersion(22)).toBe(false);
    // A v20 source still composes against the v21 runtime.
    expect(composeShaderModule('@fragment fn n1_fragment_main() -> @location(0) vec4f { return n1_pointer().position.xyxy; }', COMPATIBLE_SHADER_API_VERSION).source)
        .toContain('struct N1Pointer');
    expect(() => composeShaderModule('invalid body', SHADER_API_VERSION)).not.toThrow();
    for (const version of [0, 1, 2, 7, 10, 12, 13, 14, 15, 16, 17, 18, 19, 99, 13.5, 16.5, Number.NaN]) {
        expect(isCompatibleShaderApiVersion(version), `Shader API v${version}`).toBe(false);
        expect(() => composeShaderModule('invalid body', version)).toThrow(`Unsupported Shader API version: ${version}`);
    }

    const composed = composeShaderModule('@fragment fn n1_fragment_main() -> @location(0) vec4f { return n1_pointer().position.xyxy; }', SHADER_API_VERSION);
    expect(composed.source).toContain('struct N1Pointer');
    expect(composed.source).toContain('const N1_DEVICE_UNKNOWN: u32 = 0u;');
    expect(composed.source).toContain('const N1_DEVICE_MOUSE: u32 = 1u;');
    expect(composed.source).toContain('const N1_DEVICE_PEN: u32 = 2u;');
    expect(composed.source).toContain('const N1_DEVICE_TOUCH: u32 = 3u;');
    expect(composed.source).toContain('const N1_ACTION_NONE: u32 = 0u;');
    expect(composed.source).toContain('const N1_ACTION_HOVER: u32 = 1u;');
    expect(composed.source).toContain('const N1_ACTION_CONTACT: u32 = 2u;');
    expect(composed.source).toContain('const N1_ACTION_VIEW: u32 = 3u;');
    expect(composed.source).toContain('@group(1) @binding(3) var<uniform> n1_internal_input: N1InternalInputUniforms;');
    expect(composed.source).toContain('fn n1_pointer() -> N1Pointer');
    expect(composed.source).toContain('const N1_TOOL_NONE: u32 = 0u;');
    expect(composed.source).toContain('const N1_TOOL_BRUSH: u32 = 1u;');
    expect(composed.source).toContain('const N1_TOOL_ERASER: u32 = 2u;');
    // Tool intent is part of the pointer snapshot, without a type or accessor of its own.
    expect(composed.source).toContain('tool_type: u32,');
    expect(composed.source).toContain('tool_size: f32,');
    expect(composed.source).not.toContain('struct N1Tool');
    expect(composed.source).not.toContain('fn n1_tool(');
    expect(composed.source.indexOf('struct N1Pointer')).toBeLessThan(composed.source.indexOf('@fragment fn n1_fragment_main'));
});

test('v16 runtime exposes the CSS display size next to the render resolution', () => {
    const composed = composeShaderModule(
        '@fragment fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {\n'
        + '    return vec4f(n1_css_resolution() / n1_resolution(), 0.0, 1.0);\n}',
        SHADER_API_VERSION,
    );
    expect(composed.source).toContain('fn n1_css_resolution() -> vec2f { return n1_internal_scene.css_resolution; }');
    expect(composed.source).toContain('fn n1_resolution() -> vec2f { return n1_internal_scene.resolution; }');

    // Render and CSS resolutions are adjacent, followed by timing and playback fields.
    const sceneStart = composed.source.indexOf('struct N1InternalSceneUniforms {');
    const scene = composed.source.slice(sceneStart, composed.source.indexOf('\n};', sceneStart));
    expect([...scene.matchAll(/^ {4}([A-Za-z_]\w*):/gm)].map((match) => match[1]))
        .toEqual(['resolution', 'css_resolution', 'real_time', 'animation_time', 'animation_rate', '_padding']);
    expect(sceneStart).toBeLessThan(composed.source.indexOf('@fragment fn n1_fragment_main'));
});

test('built-ins reject old signatures, wrong types, attributes and unsafe seconds', () => {
    for (const declaration of [
        'n1_animation_continuous 1', 'n1_animation_continuous bool 1', 'n1_animation_continuous f32 true',
        'n1_animation_continuous bool true control=switch', 'n1_animation_layer_switch_time i32 1',
        'n1_animation_pointer 1', 'n1_animation_pointer bool 1', 'n1_animation_pointer f32 true',
        'n1_animation_pointer bool true control=switch', 'n1_animation_pointer bool true min=0 max=1',
        ...['-0.3', '-0', 'NaN', 'Infinity', '0x10', '1e40', '1e-50', '1e-999', 'true'].map(value => `n1_animation_layer_switch_time f32 ${value}`),
    ]) expect(scan(declaration).diagnostics, declaration).toMatchObject([{ line: 2, column: 1 }]);
});

test('four custom types produce immutable definitions with default controls', () => {
    const result = scan('n1_param_float f32 -0.3 min=-1 max=1\nn1_param_int i32 -2147483648 min=-2147483648 max=2147483647\nn1_param_bool bool false\nn1_param_color color #abcdef80');
    expect(result.diagnostics).toEqual([]);
    expect(result.definitions).toEqual([
        { name: 'n1_param_float', line: 2, type: 'f32', defaultValue: Math.fround(-0.3), control: 'number', min: -1, max: 1 },
        { name: 'n1_param_int', line: 3, type: 'i32', defaultValue: -2147483648, control: 'number', min: -2147483648, max: 2147483647 },
        { name: 'n1_param_bool', line: 4, type: 'bool', defaultValue: false, control: 'switch' },
        { name: 'n1_param_color', line: 5, type: 'color', defaultValue: '#ABCDEF80', control: 'color_picker' },
    ]);
    expect(Object.isFrozen(result.definitions)).toBe(true);
    expect(result.definitions.every(Object.isFrozen)).toBe(true);
});

test('control choices and attribute order preserve storage types', () => {
    for (const type of ['f32', 'i32']) {
        expect(scan(`n1_param_x ${type} 1 max=2 min=-1`).definitions[0]).toMatchObject({ type, defaultValue: 1, min: -1, max: 2, control: 'number' });
        expect(scan(`n1_param_x ${type} 1 max=2 control=number min=-1`).definitions[0]).toMatchObject({ type, defaultValue: 1, min: -1, max: 2, control: 'number' });
    }
    expect(scan('n1_param_x bool true control=switch').definitions[0]).toMatchObject({ defaultValue: true, control: 'switch' });
    expect(scan('n1_param_x color #12345600 control=color_picker').definitions[0]).toMatchObject({ defaultValue: '#12345600', control: 'color_picker' });
    expect(scan('n1_param_x f32 .25 control=number min=0 max=1').diagnostics).toEqual([]);
});

test('label is optional display text and stays out of generated WGSL', () => {
    const labeled = scan('n1_param_opacity f32 0.8 min=0 max=1 label="  不透明-度_A  "\nn1_param_ink color #000000FF label="墨水颜色"\nn1_param_soft bool true label=""');
    expect(labeled.diagnostics).toEqual([]);
    expect(labeled.definitions[0]).toMatchObject({ name: 'n1_param_opacity', label: '不透明-度_A' });
    expect(labeled.definitions[1]).toMatchObject({ name: 'n1_param_ink', label: '墨水颜色' });
    expect(labeled.definitions[2]).not.toHaveProperty('label');
    expect(scan('n1_param_opacity f32 0.8 label="边缘 柔和" min=0 max=1').definitions[0]).toMatchObject({ label: '边缘 柔和', min: 0, max: 1 });
    const source = block('n1_param_opacity f32 0.8 min=0 max=1 label="不透明-度_A"');
    const composed = composeShaderModule(source, SHADER_API_VERSION).source;
    expect(composed).toContain('fn n1_param_opacity()');
    expect(composed).not.toContain('fn 不透明-度_A');
    for (const declaration of [
        'n1_param_x f32 1 min=0 max=1 label="层 1"',
        'n1_param_x f32 1 min=0 max=1 label="透明度!"',
        'n1_param_x f32 1 min=0 max=1 label=\'ink\'',
        'n1_param_x f32 1 min=0 max=1 label="未闭合',
        'n1_param_x f32 1 min=0 max=1 label="墨水" extra',
        'n1_param_x f32 1 min=0 max=1 label="甲" label="乙"',
        'n1_animation_pointer bool true label="指针"',
    ]) expect(scan(declaration).diagnostics, declaration).toHaveLength(1);
    expect(scan('n1_param_x f32 1 min=0 max=1 label="   "').definitions[0]).not.toHaveProperty('label');
});

test('description is optional single-line help text independent of label', () => {
    const described = scan([
        'n1_param_opacity f32 0.8 min=0 max=1 label="不透明度" description="  控制笔迹的遮盖强度 (0-100%)  "',
        'n1_param_count i32 8 min=1 max=64 description="重复次数: 1 到 64"',
        'n1_param_soft bool true description="true 时边缘更柔和?"',
        'n1_param_ink color #000000FF description="墨水颜色, RGBA"',
    ].join('\n'));
    expect(described.diagnostics).toEqual([]);
    expect(described.definitions.map(({ label, description }) => [label, description])).toEqual([
        ['不透明度', '控制笔迹的遮盖强度 (0-100%)'],
        [undefined, '重复次数: 1 到 64'],
        [undefined, 'true 时边缘更柔和?'],
        [undefined, '墨水颜色, RGBA'],
    ]);
    expect(described.definitions[0]).toMatchObject({ name: 'n1_param_opacity', defaultValue: Math.fround(0.8), min: 0, max: 1 });

    // Attribute order is free and an inline comment may follow, like any other attribute.
    const ordered = scan('n1_param_x f32 0.5 description="中间值" min=0 max=1 label="名称" // 说明\nn1_param_y bool false control=switch description="开关"');
    expect(ordered.diagnostics).toEqual([]);
    expect(ordered.definitions[0]).toMatchObject({ label: '名称', description: '中间值', min: 0, max: 1 });
    expect(ordered.definitions[1]).toMatchObject({ description: '开关', control: 'switch' });
    expect(ordered.definitions[1]).not.toHaveProperty('label');

    // Text is taken verbatim between the quotes: spaces, punctuation and comment markers keep their meaning.
    expect(scan('n1_param_x f32 1 min=0 max=1 description="a = b // c"').definitions[0].description).toEqual('a = b // c');
});

test('empty or omitted description keeps definition identity, values and WGSL unchanged', () => {
    const bare = { name: 'n1_param_x', line: 2, type: 'f32', defaultValue: 1, control: 'number', min: 0, max: 1 };
    expect(scan('n1_param_x f32 1 min=0 max=1 description="   "').definitions[0]).toEqual(bare);
    expect(scan('n1_param_x f32 1 min=0 max=1 label="   " description=""').definitions[0]).toEqual(bare);
    expect(scan('n1_param_x f32 1 min=0 max=1').definitions[0]).toEqual(bare);

    const withText = block('n1_param_x f32 1 min=0 max=1 description="控制笔迹的遮盖强度"');
    const plain = block('n1_param_x f32 1 min=0 max=1');
    const described = composeShaderModule(withText, SHADER_API_VERSION).source;
    const accessor = 'fn n1_param_x() -> f32 { return bitcast<f32>(n1_internal_parameters.values[0].x); }';
    expect(described).toContain(accessor);
    expect(composeShaderModule(plain, SHADER_API_VERSION).source).toContain(accessor);
    // Only the user body carries the text; generated declarations are identical.
    const generated = (source) => source.split('\n').filter(line => line.startsWith('fn n1_param_'));
    expect(generated(described)).toEqual(generated(composeShaderModule(plain, SHADER_API_VERSION).source));
    expect(scanShaderParameters(withText).parameters).toEqual(scanShaderParameters(plain).parameters);
});

test('invalid description declarations are rejected like other attributes', () => {
    for (const declaration of [
        'n1_param_x f32 1 min=0 max=1 description=帮助',
        'n1_param_x f32 1 min=0 max=1 description=\'帮助\'',
        'n1_param_x f32 1 min=0 max=1 description="未闭合',
        'n1_param_x f32 1 min=0 max=1 description="甲" description="乙"',
        'n1_param_x f32 1 min=0 max=1 description="甲" label="乙" description="丙"',
        'n1_param_x f32 1 min=0 max=1 description="甲" label="乙!" description="丙"',
        'n1_param_x f32 1 min=0 max=1 description="甲" note="乙"',
        'n1_param_x f32 1 min=0 max=1 description="甲" extra',
        'n1_param_x f32 1 min=0 max=1 description="a""b"',
        'n1_param_x f32 1 min=0 max=1 description="帮助" description=',
        'n1_animation_pointer bool true description="指针"',
        'n1_animation_continuous bool true description="持续"',
        'n1_layer_accept_strokes bool false description="图层"',
    ]) {
        const result = scan(declaration);
        expect(result.diagnostics, declaration).toHaveLength(1);
        expect(result.diagnostics[0], declaration).toMatchObject({ line: 2, column: 1 });
        expect(result.definitions, declaration).toEqual([]);
    }
    expect(scan('n1_param_x f32 1 min=0 max=1 note="帮助"').diagnostics[0].message).toContain('unknown shader parameter attribute');
    expect(scan('n1_param_x f32 1 min=0 max=1 description=帮助').diagnostics[0].message).toContain('expected a double-quoted string');

    // Without escapes, a stray sentinel inside the text ends the metadata block or nests a comment.
    expect(scan('n1_param_x f32 1 min=0 max=1 description="甲 */ 乙"').diagnostics).toMatchObject([{ line: 2 }]);
    const nested = scan('n1_param_x f32 1 min=0 max=1 description="甲 /* 乙"').diagnostics;
    expect(nested).toMatchObject([
        { line: 2, message: 'Nested block comments in metadata blocks are not supported.' },
        { line: 1, message: 'Unclosed @n1paper metadata block.' },
    ]);
});

test('numeric parameters require min/max and reject the slider control', () => {
    for (const declaration of [
        'n1_param_x f32 1', 'n1_param_x i32 1', 'n1_param_x f32 1 min=0', 'n1_param_x f32 1 max=1',
        'n1_param_x i32 1 min=0', 'n1_param_x i32 1 max=1',
        'n1_param_x f32 1 control=slider min=0 max=1', 'n1_param_x i32 1 control=slider min=0 max=2',
    ]) expect(scan(declaration).diagnostics, declaration).toHaveLength(1);
    expect(scan('n1_param_x f32 1 min=0 max=1').definitions[0]).toMatchObject({ control: 'number', min: 0, max: 1 });
    expect(scan('n1_param_x i32 1 min=0 max=2 control=number').definitions[0]).toMatchObject({ control: 'number', min: 0, max: 2 });
});

test('numeric defaults and ranges enforce finite f32 and signed i32 boundaries', () => {
    for (const value of ['NaN', 'Infinity', '0x10', '1e40', '1e-50', '1e-999', '-1e-999']) {
        expect(scan(`n1_param_x f32 ${value} min=0 max=1`).diagnostics, value).toHaveLength(1);
    }
    for (const value of ['2147483648', '-2147483649', '1.5', '1e1', 'NaN', 'Infinity']) {
        expect(scan(`n1_param_x i32 ${value} min=0 max=1`).diagnostics, value).toHaveLength(1);
    }
    expect(scan('n1_param_x i32 2147483647 min=-2147483648 max=2147483647').diagnostics).toEqual([]);
    expect(scan('n1_param_x f32 0e-999 min=0 max=1').diagnostics).toEqual([]);
    for (const declaration of [
        'f32 1', 'f32 1 min=0', 'f32 1 max=2', 'f32 1 min=2 max=0',
        'f32 1 min=0 max=1 control=slider',
        'f32 3 min=0 max=2', 'f32 1 min=0 max=1e40', 'f32 0 min=-1e-999 max=1',
        'i32 1', 'i32 1 min=0 max=2 control=slider', 'i32 1 min=0.5 max=2', 'i32 1 min=0 max=2147483648',
    ]) expect(scan(`n1_param_x ${declaration}`).diagnostics, declaration).toHaveLength(1);
});

test('non-numeric types reject ranges, invalid defaults and incompatible controls', () => {
    for (const declaration of [
        'bool 1', 'bool TRUE', 'bool true min=0 max=1', 'bool true control=slider', 'bool true control=checkbox',
        'color #123456', 'color #123456789', 'color #123456zz', 'color red', 'color #123456ff min=0 max=1',
        'color #123456ff control=number', 'color #123456ff control=hex', 'color #123456ff control=picker', 'color #123456ff control=color-picker', 'f32 1 control=picker', 'i32 1 control=switch',
    ]) expect(scan(`n1_param_x ${declaration}`).diagnostics, declaration).toHaveLength(1);
});

test('declarations retain original locations through whitespace and inline comments', () => {
    const result = scanShaderParameters(`// license\n  /* @n1paper meta  \n\n\t// comment\n\tn1_param_x\t f32   .25   min=0   max=1 // inline\n n1_animation_continuous bool true // enabled\n */`);
    expect(result.diagnostics).toEqual([]);
    expect(result.definitions[0]).toMatchObject({ line: 5, defaultValue: .25 });
    expect(result.parameters.n1_animation_continuous).toBe(true);
});

test('ordinary and nested ordinary comments never activate metadata blocks', () => {
    for (const source of [
        '// /* @n1paper meta\nn1_param_x f32 1\n// */',
        '/* ordinary\n/* @n1paper meta\nn1_param_x f32 1\n*/\n*/',
        '/* ordinary @n1paper meta */',
    ]) {
        expect(scanShaderParameters(source).diagnostics).toEqual([]);
        expect(scanShaderParameters(source).definitions).toEqual([]);
    }
    expect(scanShaderParameters('/* @n1paper meta extra\n*/').diagnostics).toHaveLength(1);
});

test('duplicate, nested and unclosed metadata blocks report source locations', () => {
    expect(scanShaderParameters(block('') + '\n' + block('')).diagnostics).toMatchObject([{ line: 4 }]);
    const nested = scanShaderParameters('// license\n' + block('/* inner\ncomment */\nn1_param_x f32 1'));
    expect(nested.diagnostics).toMatchObject([{ line: 3 }]);
    expect(nested.definitions).toEqual([]);
    expect(scanShaderParameters('// license\n/* @n1paper meta\nn1_param_x f32 1').diagnostics).toMatchObject([{ line: 2 }]);
});

test('unknown names, invalid attributes, incomplete and multiline declarations fail', () => {
    for (const declaration of [
        'n1_param_x f32', 'n1_param_x f32 1 extra', 'n1_param_x f32 1 control=number control=slider',
        'n1_param_x f32 1 step=1', 'n1_param_x f32 1 min=', 'n1_param_x f32 1 control=number=extra',
        'n1_param_x f32 1 control=slider min=0\nmax=1', 'n1_param_x f32 1\nmin=0 max=1',
        'n1_param_x vec4f 1', 'n1_layer_color color #123456ff', 'n1_internal_x f32 1',
        'ggg f32 1', 'n1_param_ f32 1', 'n1_param_bad-name f32 1',
    ]) expect(scan(declaration).diagnostics.length, declaration).toBeGreaterThan(0);
    expect(scan('n1_param_x f32 1 min=0 max=1\nn1_param_x bool true').diagnostics).toMatchObject([{ line: 3 }]);
    expect(scan('n1_animation_continuous bool false\nn1_animation_continuous bool true').diagnostics).toMatchObject([{ line: 3 }]);
    expect(scanShaderParameters(block('n1_param_x f32 1 min=0 max=1') + '\nfn n1_param_x() -> f32 { return 1.; }').diagnostics).toHaveLength(1);
});

test('API v16 rejects the old params block without activating its declarations', () => {
    const source = '// license\n/* @n1paper params\ntitle name="旧名称"\nn1_layer_accept_strokes bool false\nn1_animation_continuous bool true\nn1_param_ink color #123456FF\n*/';
    const result = scanShaderParameters(source);
    expect(result.diagnostics).toEqual([{
        line: 2,
        column: 1,
        message: 'Invalid @n1paper metadata block marker; use /* @n1paper meta.',
    }]);
    expect(result.metadata).toEqual({ acceptStrokes: true });
    expect(result.parameters).toEqual({ n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false, n1_persist_pixel: null, n1_persist_memory: null });
    expect(result.definitions).toEqual([]);
    expect(composeShaderModule(source, SHADER_API_VERSION).source).not.toContain('fn n1_param_ink()');
});

test('obsolete blocks are errors and custom declarations create typed accessors', () => {
    expect(scanShaderParameters('// @n1paper param begin\n// n1_animation_continuous 1\n// @n1paper param end').diagnostics.length).toBeGreaterThan(0);
    const source = block('n1_param_x f32 1 min=0 max=1') + '\n@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.); }';
    expect(scanShaderParameters(source).diagnostics).toEqual([]);
    expect(composeShaderModule(source, SHADER_API_VERSION).source).toContain('fn n1_param_x() -> f32');
});

test('composition preserves leading directives and user diagnostic locations', () => {
    const source = '/* ordinary\n/* nested */\n*/\nenable f16;\n' + block('n1_param_x f32 1 min=0 max=1') + '\ninvalid body';
    const composed = composeShaderModule(source, SHADER_API_VERSION);
    expect(composed.source.indexOf('enable f16;')).toBeLessThan(composed.source.indexOf('struct N1Internal'));
    const bodyLine = composed.source.split('\n').findIndex(line => line === 'invalid body') + 1;
    expect(composed.userLineForComposedLine(bodyLine)).toBe(source.split('\n').length);
});


test('accessor conflicts include module declarations and exclude local variables', () => {
    for (const declaration of ['const n1_param_x = 1.;', 'var<private> n1_param_x: f32;', 'alias n1_param_x = f32;', 'struct n1_param_x { value: f32 }']) {
        expect(scanShaderParameters(block('n1_param_x f32 1 min=0 max=1') + '\n' + declaration).diagnostics).toHaveLength(1);
    }
    expect(scanShaderParameters(block('n1_param_x f32 1 min=0 max=1') + '\nfn helper() { let n1_param_x = 1.; }').diagnostics).toEqual([]);
});

test('a single leading blank line and a comment sharing the body line preserve source mapping', () => {
    for (const source of ['\ninvalid body', '/* comment\n*/ invalid body']) {
        const composed = composeShaderModule(source, SHADER_API_VERSION);
        const bodyLine = composed.source.split('\n').findIndex(line => line.includes('invalid body')) + 1;
        expect(composed.userLineForComposedLine(bodyLine)).toBe(2);
    }
});


test('custom identifiers follow WGSL Unicode rules without normalizing names', () => {
    for (const name of ['n1_param_颜色', 'n1_param_Δέλτα', 'n1_param_réflexion', 'n1_param_1']) {
        const declaration = block(`${name} f32 1 min=0 max=1`);
        expect(scanShaderParameters(declaration).definitions[0].name).toBe(name);
        expect(scanShaderParameters(declaration + `\nfn ${name}() -> f32 { return 1.; }`).diagnostics).toHaveLength(1);
    }
    for (const name of ['n1_param_😀', 'n1_param_x-y', '__n1_param_x', '_']) {
        expect(scan(`${name} f32 1`).diagnostics).toHaveLength(1);
    }
    expect(scan('n1_param_é f32 1 min=0 max=2\nn1_param_e\u0301 f32 2 min=0 max=2').definitions).toHaveLength(2);
});


test('composition keeps inline leading directives before the runtime', () => {
    const source = 'enable f16; /* comment\n*/ invalid body';
    const composed = composeShaderModule(source, SHADER_API_VERSION);
    expect(composed.source.indexOf('enable f16;')).toBeLessThan(composed.source.indexOf('struct N1Internal'));
    const bodyLine = composed.source.split('\n').findIndex(line => line.includes('invalid body')) + 1;
    expect(composed.userLineForComposedLine(bodyLine)).toBe(2);
});

const PERSIST_DEFAULTS = {
    n1_animation_continuous: false,
    n1_animation_layer_switch_time: 0,
    n1_animation_pointer: false,
    n1_persist_pixel: null, n1_persist_memory: null,
};

test('persist declarations are built-ins without definitions or accessors', () => {
    const canvas = scan('n1_persist_pixel vec4f canvas');
    expect(canvas.diagnostics).toEqual([]);
    expect(canvas.definitions).toEqual([]);
    expect(canvas.parameters).toEqual({ ...PERSIST_DEFAULTS, n1_persist_pixel: { elementType: 'vec4f', elementSize: 16, length: 'canvas' } });
    expect(Object.isFrozen(canvas.parameters)).toBe(true);
    expect(Object.isFrozen(canvas.parameters.n1_persist_pixel)).toBe(true);

    const fixed = scan('n1_persist_memory u32 262144');
    expect(fixed.diagnostics).toEqual([]);
    expect(fixed.definitions).toEqual([]);
    expect(fixed.parameters).toEqual({
        ...PERSIST_DEFAULTS,
        n1_persist_memory: { elementType: 'u32', elementSize: 4, length: 262144 },
    });

    const composed = composeShaderModule(block('n1_persist_memory f32 16'), SHADER_API_VERSION).source;
    expect(composed).not.toContain('fn n1_persist_memory()');
    expect(composed).toContain('fn n1_previous_color(');
});

test('invalid persist declarations report a diagnostic and fall back to defaults', () => {
    for (const body of [
        'n1_persist_pixel',
        'n1_persist_pixel f32',
        'n1_persist_pixel f32 16',
        'n1_persist_pixel f32 canvasx',
        'n1_persist_pixel mat4f canvas',
        'n1_persist_pixel f32 canvas control=number',
        'n1_persist_pixel f32 canvas label="x"',
        'n1_persist_memory',
        'n1_persist_memory f32',
        'n1_persist_memory f32 0',
        'n1_persist_memory f32 -1',
        'n1_persist_memory f32 1.5',
        'n1_persist_memory f32 canvas',
        'n1_persist_memory f32 4294967296',
        'n1_persist_memory mat4f 16',
        'n1_persist_memory f32 16 control=number',
        'n1_persist_memory f32 16 label="x"',
        'n1_persist_elements',
        'n1_persist_elements f32 canvas',
        'n1_persist_elements f32 16',
        'n1_persist_random_access true',
        'n1_persist_random_access bool true',
        'n1_persist_random_access bool false',
    ]) {
        const result = scan(body);
        expect(result.diagnostics.length, body).toBeGreaterThan(0);
        expect(result.parameters, body).toEqual(PERSIST_DEFAULTS);
        expect(result.definitions, body).toEqual([]);
    }
    const removed = scan('n1_persist_elements vec4f canvas');
    expect(removed.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
        'Unknown shader parameter "n1_persist_elements"; use n1_persist_pixel <type> canvas or n1_persist_memory <type> <count>.',
    ]);
    expect(scan('n1_persist_pixel f32 canvas\nn1_persist_pixel vec4f canvas').diagnostics).toHaveLength(1);
    expect(scan('n1_persist_memory f32 4\nn1_persist_memory u32 8').diagnostics).toHaveLength(1);
});

test('persist buffer byte length resolves canvas and fixed declarations', () => {
    const fixed = { elementType: 'f32', elementSize: 4, length: 100 };
    expect(persistBufferElementCount(fixed, 8, 8)).toBe(100);
    expect(persistBufferByteLength(fixed, 8, 8)).toBe(400);
    const canvas = { elementType: 'vec4f', elementSize: 16, length: 'canvas' };
    expect(persistBufferElementCount(canvas, 1920, 1080)).toBe(1920 * 1080);
    expect(persistBufferByteLength(canvas, 1920, 1080)).toBe(1920 * 1080 * 16);
    expect(persistBufferElementCount(canvas, 0, 1080)).toBe(0);
});

const persistSource = (declaration) => `/* @n1paper meta\n${declaration}\n*/\n@fragment\nfn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f { return vec4f(0.0); }`;

test('a declared memory buffer adds one ping-pong binding and typed accessors', () => {
    const composed = composeShaderModule(persistSource('n1_persist_memory f32 64'), SHADER_API_VERSION).source;
    expect(composed).toContain('@group(3) @binding(3) var<storage, read_write> n1_internal_persist_memory: array<f32>;');
    expect(composed).toContain('fn n1_persist_memory_read(index: u32) -> f32 { return n1_internal_persist_memory[n1_internal_persist_memory_slot(index, false)]; }');
    expect(composed).toContain('fn n1_persist_memory_write(index: u32, value: f32) { n1_internal_persist_memory[n1_internal_persist_memory_slot(index, true)] = value; }');
    expect(composed).toContain('fn n1_persist_memory_frame() -> u32 { return n1_internal_stage.persist_memory_frame; }');
    expect(composed).toContain('select(n1_internal_stage.persist_half, 1u - n1_internal_stage.persist_half, writing)');
    expect(composed).not.toContain('fn n1_persist_read(');
    expect(composed).not.toContain('fn n1_persist_frame(');
    expect(composed).not.toContain('@group(3) @binding(4)');
    expect(composed.indexOf('fn n1_persist_memory_read')).toBeLessThan(composed.indexOf('fn n1_fragment_main'));
});

test('a declared pixel buffer stays in place and keeps its own frame count', () => {
    const canvas = composeShaderModule(persistSource('n1_persist_pixel u32 canvas'), SHADER_API_VERSION).source;
    expect(canvas).toContain('@group(3) @binding(3) var<storage, read_write> n1_internal_persist_pixel: array<u32>;');
    expect(canvas).toContain('fn n1_persist_pixel_read(index: u32) -> u32 { return n1_internal_persist_pixel[index]; }');
    expect(canvas).toContain('fn n1_persist_pixel_index(pixel_position: vec2f) -> u32');
    expect(canvas).toContain('return u32(pixel.y) * dimensions.x + u32(pixel.x);');
    expect(canvas).toContain('fn n1_persist_pixel_frame() -> u32 { return n1_internal_stage.persist_pixel_frame; }');
    expect(canvas).not.toContain('n1_internal_persist_pixel_slot');
    expect(canvas).not.toContain('fn n1_persist_index(');
    const fixed = composeShaderModule(persistSource('n1_persist_memory u32 256'), SHADER_API_VERSION).source;
    expect(fixed).not.toContain('fn n1_persist_pixel_index');
    expect(fixed).toContain('fn n1_persist_memory_frame() -> u32 { return n1_internal_stage.persist_memory_frame; }');
});

test('undeclared sources gain no persistent-buffer bindings, accessors or frame helper', () => {
    const composed = composeShaderModule('@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(0.0); }', SHADER_API_VERSION).source;
    expect(composed).not.toContain('n1_internal_persist');
    expect(composed).not.toContain('fn n1_persist_pixel_read');
    expect(composed).not.toContain('fn n1_persist_memory_read');
    expect(composed).not.toContain('fn n1_persist_pixel_frame');
    expect(composed).not.toContain('fn n1_persist_memory_frame');
    // The base runtime carries both frame counts. Word order keeps the half index between them.
    expect(composed).toContain('persist_pixel_frame: u32,');
    expect(composed).toContain('persist_memory_frame: u32,');
    expect(composed).toContain('fn n1_layer_state_changed_at()');
    const stageStart = composed.indexOf('struct N1InternalStageUniforms {');
    const stage = composed.slice(stageStart, composed.indexOf('\n};', stageStart));
    expect([...stage.matchAll(/^ {4}([A-Za-z_]\w*):/gm)].map((match) => match[1]))
        .toEqual(['layer_index', 'is_active', 'state_changed_at', 'animation_continuous', 'animation_layer_switch_time', 'persist_pixel_frame', 'persist_half', 'persist_memory_frame']);
});

test('persist composition keeps user line mapping for every element type and mode', () => {
    for (const declaration of [
        'n1_persist_memory f32 16',
        'n1_persist_pixel i32 canvas',
        'n1_persist_memory vec2f 4',
        'n1_persist_memory vec4u 8',
        'n1_persist_pixel f32 canvas\nn1_param_gain f32 0.5 min=0 max=1',
    ]) {
        const source = persistSource(declaration);
        const composed = composeShaderModule(source, SHADER_API_VERSION);
        const composedLine = composed.source.split('\n').findIndex((line) => line.includes('fn n1_fragment_main')) + 1;
        const userLine = source.split('\n').findIndex((line) => line.includes('fn n1_fragment_main')) + 1;
        expect(composed.userLineForComposedLine(composedLine), declaration).toBe(userLine);
        if (declaration.includes('n1_param_gain')) expect(composed.source).toContain('fn n1_param_gain() -> f32');
    }
});

test('the removed random-access declaration is an unknown parameter', () => {
    const source = persistSource('n1_persist_pixel vec2u canvas\nn1_persist_random_access bool true');
    const scanned = scanShaderParameters(source);
    expect(scanned.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
        'Unknown or conflicting shader parameter "n1_persist_random_access"; custom names must use n1_param_*.',
    ]);
    expect(scanned.parameters.n1_persist_pixel).toEqual({ elementType: 'vec2u', elementSize: 8, length: 'canvas' });
    expect(scanned.parameters.n1_persist_memory).toBeNull();
});

test('pixel and memory declarations together keep separate accessors', () => {
    const body = 'n1_persist_pixel vec4f canvas\nn1_persist_memory vec4u 4';
    const scanned = scan(body);
    expect(scanned.diagnostics).toEqual([]);
    expect(scanned.parameters.n1_persist_pixel).toEqual({ elementType: 'vec4f', elementSize: 16, length: 'canvas' });
    expect(scanned.parameters.n1_persist_memory).toEqual({ elementType: 'vec4u', elementSize: 16, length: 4 });
    const composed = composeShaderModule(persistSource(body), SHADER_API_VERSION).source;
    expect(composed).toContain('@group(3) @binding(3) var<storage, read_write> n1_internal_persist_pixel: array<vec4f>;');
    expect(composed).toContain('@group(3) @binding(4) var<storage, read_write> n1_internal_persist_memory: array<vec4u>;');
    expect(composed).toContain('fn n1_persist_pixel_read(index: u32) -> vec4f { return n1_internal_persist_pixel[index]; }');
    expect(composed).toContain('fn n1_persist_memory_read(index: u32) -> vec4u { return n1_internal_persist_memory[n1_internal_persist_memory_slot(index, false)]; }');
    expect(composed).toContain('fn n1_persist_pixel_frame() -> u32 { return n1_internal_stage.persist_pixel_frame; }');
    expect(composed).toContain('fn n1_persist_memory_frame() -> u32 { return n1_internal_stage.persist_memory_frame; }');
    expect(composed).toContain('fn n1_persist_pixel_index(');
    expect(composed).not.toContain('fn n1_persist_frame(');
    expect(composed).not.toContain('fn n1_persist_read(');
    expect(composed).not.toContain('fn n1_persist_index(');
});

const shaderApiDocuments = [
    { file: 'shader-api.md', source: shaderApiDocumentation, title: '# Shader authoring guide (API v21)' },
    { file: 'shader-api.zh.md', source: shaderApiDocumentationZh, title: '# Shader 编写指南（API v21）' },
];

test('both shader-api documents name v21 and share one structure', () => {
    for (const { file, source, title } of shaderApiDocuments) {
        expect(source, file).toContain(title);
    }
    const structure = ({ source }) => ({
        h2: [...source.matchAll(/^## /gm)].length,
        h3: [...source.matchAll(/^### /gm)].length,
        wgsl: [...source.matchAll(/```wgsl\n/g)].length,
        text: [...source.matchAll(/```text\n/g)].length,
    });
    const [english, chinese] = shaderApiDocuments;
    expect(structure(chinese), chinese.file).toEqual(structure(english));
});

test('every complete example in either shader-api document composes', () => {
    for (const { file, source } of shaderApiDocuments) {
        const blocks = [...source.matchAll(/```wgsl\n([\s\S]*?)```/g)].map((match) => match[1]);
        const complete = blocks.filter((blockSource) => blockSource.includes('fn n1_fragment_main'));
        expect(complete.length, file).toBeGreaterThan(0);
        for (const blockSource of complete) {
            const scanned = scanShaderParameters(blockSource);
            expect(scanned.diagnostics, `${file}: ${blockSource.slice(0, 60)}`).toEqual([]);
            expect(composeShaderModule(blockSource, SHADER_API_VERSION).source).toContain('fn n1_fragment_main');
        }
    }
});

test('Simplified Chinese display fields sit next to the untagged default', () => {
    const declared = scan('title name="Ink" name[zh-Hans]="墨水" description="Softens edges" description[zh-Hans]="柔化边缘"\nn1_param_x f32 1 min=0 max=1 label="Opacity" label[zh-Hans]="不透明度" description="Strength" description[zh-Hans]="强度"');
    expect(declared.diagnostics).toEqual([]);
    expect(declared.metadata).toEqual({
        acceptStrokes: true,
        name: 'Ink',
        name_zh_hans: '墨水',
        description: 'Softens edges',
        description_zh_hans: '柔化边缘',
    });
    expect(declared.definitions[0]).toMatchObject({
        label: 'Opacity',
        label_zh_hans: '不透明度',
        description: 'Strength',
        description_zh_hans: '强度',
    });

    // A tagged value needs no untagged default, and the tag is case-insensitive while the field stays fixed.
    const taggedOnly = scan('title name[zh-Hans]="只有简体"\nn1_param_x f32 1 min=0 max=1 label[ZH-HANS]="甲"');
    expect(taggedOnly.diagnostics).toEqual([]);
    expect(taggedOnly.metadata).toEqual({ acceptStrokes: true, name_zh_hans: '只有简体' });
    expect(taggedOnly.definitions[0].label_zh_hans).toBe('甲');
    expect(taggedOnly.definitions[0]).not.toHaveProperty('label');
    expect(taggedOnly.definitions[0]).not.toHaveProperty('label_zh');
});

test('selectLocalizedText reads the exact zh_hans field and falls back to the default', () => {
    const record = { name: 'Ink', name_zh_hans: '墨水' };
    expect(selectLocalizedText(record, 'name', 'zh-Hans')).toBe('墨水');
    expect(selectLocalizedText(record, 'name', 'zh-hans')).toBe('墨水');
    expect(selectLocalizedText(record, 'name', 'ZH-HANS')).toBe('墨水');
    // Region, bare language and the field suffix itself are not the language tag.
    expect(selectLocalizedText(record, 'name', 'zh-CN')).toBe('Ink');
    expect(selectLocalizedText(record, 'name', 'zh-TW')).toBe('Ink');
    expect(selectLocalizedText(record, 'name', 'zh')).toBe('Ink');
    expect(selectLocalizedText(record, 'name', 'zh_hans')).toBe('Ink');
    expect(selectLocalizedText(record, 'name', 'en')).toBe('Ink');
    // Leading/trailing whitespace is not part of the tag and is not tolerated.
    expect(selectLocalizedText(record, 'name', ' zh-Hans ')).toBe('Ink');
    expect(selectLocalizedText(record, 'name', '   ')).toBe('Ink');
    // Only the fixed field is read; stray suffix fields are ignored.
    expect(selectLocalizedText({ name: 'Ink', name_zh: '旧字段', name_en_gb: 'Other' }, 'name', 'zh-Hans')).toBe('Ink');
    expect(selectLocalizedText({ name_zh: '旧字段' }, 'name', 'zh-Hans')).toBeNull();
    // Without a default, the declared variant is returned to every caller.
    expect(selectLocalizedText({ name_zh_hans: '只有简体' }, 'name', 'zh-Hans')).toBe('只有简体');
    expect(selectLocalizedText({ name_zh_hans: '只有简体' }, 'name', 'en')).toBe('只有简体');
    // Missing variant falls back to the default.
    expect(selectLocalizedText({ name: 'Ink' }, 'name', 'zh-Hans')).toBe('Ink');
    // Empty or malformed entries count as undeclared.
    expect(selectLocalizedText({ acceptStrokes: true }, 'name', 'zh-Hans')).toBeNull();
    expect(selectLocalizedText({ name: 42, name_zh_hans: null }, 'name', 'zh-Hans')).toBeNull();
    expect(selectLocalizedText({ name: 'Ink', name_zh_hans: '' }, 'name', 'zh-Hans')).toBe('Ink');
    expect(selectLocalizedText({ name: 'Ink' }, 'name', undefined)).toBe('Ink');
    expect(selectLocalizedText(null, 'name', 'zh-Hans')).toBeNull();
    expect(selectLocalizedText({ label: 'Color', label_zh_hans: '颜色' }, 'label', 'zh-Hans')).toBe('颜色');
    expect(selectLocalizedText({ description: 'Strength', description_zh_hans: '强度' }, 'description', 'zh-Hans')).toBe('强度');
});

test('only zh-Hans is accepted as a language tag and duplicates include case variants', () => {
    for (const declaration of [
        'title name[zh]="甲"',
        'title name[zh_CN]="甲"',
        'title name[zh-Hans-CN]="甲"',
        'title name[en]="甲"',
        'title name[en-GB]="甲"',
        'title name[z]="甲"',
        'title name[]="甲"',
        'title name[zh-Hans]="甲" name[zh-Hans]="乙"',
        'title name[zh-Hans]="甲" name[zh-hans]="乙"',
        'title name[zh-Hans]="甲" name[ZH-HANS]="乙"',
        'title description[zh-Hans]="甲" description[zh-hans]="乙"',
        'n1_param_x f32 1 min=0 max=1 label[zh]="甲"',
        'n1_param_x f32 1 min=0 max=1 label[en-GB]="甲"',
        'n1_param_x f32 1 min=0 max=1 label[zh-Hans]="甲" label[zh-Hans]="乙"',
        'n1_param_x f32 1 min=0 max=1 label[zh-Hans]="甲" label[zh-hans]="乙"',
        'n1_param_x f32 1 min=0 max=1 description[zh-Hans]="甲" description[zh-Hans]="乙"',
        'n1_param_x f32 1 min=0 max=1 control[zh-Hans]=number',
        'n1_param_x f32 1 min=0 max=1 label[zh-Hans]="层 1"',
        'n1_animation_pointer bool true label[zh-Hans]="指针"',
    ]) {
        const result = scan(declaration);
        expect(result.diagnostics, declaration).toHaveLength(1);
        expect(result.definitions, declaration).toEqual([]);
        expect(result.metadata, declaration).toEqual({ acceptStrokes: true });
    }
    for (const declaration of [
        'title name[zh]="甲"',
        'title name[zh-CN]="甲"',
        'title name[zh-Hans-CN]="甲"',
        'title name[en-GB]="甲"',
        'n1_param_x f32 1 min=0 max=1 label[zh]="甲"',
        'n1_param_x f32 1 min=0 max=1 label[zh_hans]="甲"',
        'n1_param_x f32 1 min=0 max=1 label[en-GB]="甲"',
    ]) {
        const result = scan(declaration);
        expect(result.diagnostics, declaration).toHaveLength(1);
        expect(result.diagnostics[0].message, declaration).toContain('only zh-Hans is supported');
    }
    expect(scan('n1_param_x f32 1 min=0 max=1 label[zh-Hans]="   "').definitions[0]).not.toHaveProperty('label_zh_hans');
});

test('ABI hygiene warnings carry stable codes and English messages', () => {
    const source = [
        '/* @n1paper meta',
        'n1_param_x f32 1 min=0 max=1',
        '*/',
        '// n1_internal_commented and @group(0) @binding(0) in a comment',
        'fn read() -> f32 { return n1_internal_stage.persist_half; }',
        '@group(0) var<uniform> custom: vec4f;',
    ].join('\n');
    const warnings = scanShaderParameters(source).warnings;
    expect(warnings).toEqual([
        {
            kind: 'warning',
            line: 5,
            code: 'runtime-private-namespace',
            message: '"n1_internal_*" is a private n1paper runtime namespace; compatibility is not guaranteed.',
        },
        {
            kind: 'warning',
            line: 6,
            code: 'custom-gpu-binding',
            message: `Custom GPU bindings are not part of Shader API v${SHADER_API_VERSION}; compatibility is not guaranteed.`,
        },
    ]);
    expect(scanShaderAbiUsage(source)).toEqual(warnings);
    // Comments do not trigger warnings, and the scan does not change parameter parsing or composition.
    expect(scanShaderParameters('// n1_internal_x @group(0) @binding(0)\n').warnings).toEqual([]);
    expect(scanShaderParameters(source).definitions).toMatchObject([{ name: 'n1_param_x', line: 2 }]);
});
