// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { composeShaderModule, scanShaderParameters, shaderPipelineKey, SHADER_API_VERSION, COMPATIBLE_SHADER_API_VERSION, isCompatibleShaderApiVersion } from './shader-abi.ts';

const block = (body) => `/* @n1paper params\n${body}\n*/`;
const scan = (body) => scanShaderParameters(block(body));

test('API v15 and built-in defaults use canonical f32 values', () => {
    expect(SHADER_API_VERSION).toBe(15);
    expect(COMPATIBLE_SHADER_API_VERSION).toBe(13);
    expect(shaderPipelineKey('source', SHADER_API_VERSION)).toBe('shader-api:15;runtime:15;source');
    expect(shaderPipelineKey('source', COMPATIBLE_SHADER_API_VERSION)).toBe('shader-api:13;runtime:15;source');
    expect(shaderPipelineKey('source', COMPATIBLE_SHADER_API_VERSION + 1)).toBe('shader-api:14;runtime:15;source');
    const defaults = { n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false };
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
    const defaults = { n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false };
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
    const defaults = { n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false };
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

test('meta line declares effect name and description as display metadata', () => {
    const defaults = { n1_animation_continuous: false, n1_animation_layer_switch_time: 0, n1_animation_pointer: false };
    const declared = scan('meta name="墨水晕染" description="让笔迹边缘柔化"');
    expect(declared.diagnostics).toEqual([]);
    expect(declared.warnings).toEqual([]);
    expect(declared.metadata).toEqual({ acceptStrokes: true, name: '墨水晕染', description: '让笔迹边缘柔化' });
    expect(Object.isFrozen(declared.metadata)).toBe(true);
    // The line never becomes a parameter, a definition or a generated accessor.
    expect(declared.parameters).toEqual(defaults);
    expect(declared.definitions).toEqual([]);
    const source = block('meta name="墨水晕染" description="让笔迹边缘柔化"\nn1_param_x f32 1 min=0 max=1');
    const composed = composeShaderModule(source, SHADER_API_VERSION).source;
    expect(composed).toContain('fn n1_param_x()');
    expect(composed).not.toContain('fn 墨水晕染');

    // Attributes are order-independent and each one is optional.
    expect(scan('meta description="让笔迹边缘柔化" name="墨水晕染"').metadata)
        .toEqual({ acceptStrokes: true, name: '墨水晕染', description: '让笔迹边缘柔化' });
    expect(scan('meta name="墨水晕染"').metadata).toEqual({ acceptStrokes: true, name: '墨水晕染' });
    expect(scan('meta description="让笔迹边缘柔化"').metadata).toEqual({ acceptStrokes: true, description: '让笔迹边缘柔化' });
    expect(scan('meta name="墨水晕染"').metadata).not.toHaveProperty('description');
    expect(scan('meta description="让笔迹边缘柔化"').metadata).not.toHaveProperty('name');

    // Values are trimmed; an empty value counts as undeclared.
    expect(scan('meta name="  墨水晕染  " description="  柔化  "').metadata)
        .toEqual({ acceptStrokes: true, name: '墨水晕染', description: '柔化' });
    expect(scan('meta name="   " description=""').metadata).toEqual({ acceptStrokes: true });
    expect(scan('meta name="   "').metadata).not.toHaveProperty('name');

    // A bare meta line is a valid no-op that still occupies the single meta line.
    expect(scan('meta').metadata).toEqual({ acceptStrokes: true });
    expect(scan('meta // 空声明').metadata).toEqual({ acceptStrokes: true });
    expect(scan('  meta  ').metadata).toEqual({ acceptStrokes: true });
    expect(scan('meta name="墨水晕染" // 行内注释').metadata).toEqual({ acceptStrokes: true, name: '墨水晕染' });

    // The declaration combines with stroke metadata and keeps its own line.
    const mixed = scanShaderParameters(`// license\n/* @n1paper params\n\n\tn1_layer_accept_strokes bool false\n\tmeta name="墨水晕染" description="让笔迹边缘柔化" // inline\n */`);
    expect(mixed.diagnostics).toEqual([]);
    expect(mixed.metadata).toEqual({ acceptStrokes: false, name: '墨水晕染', description: '让笔迹边缘柔化' });
    expect(mixed.definitions).toEqual([]);
});

test('malformed meta lines report meta-line diagnostics with a source line', () => {
    const cases = [
        ['meta name=帮助', 'expected a double-quoted string'],
        ["meta name='帮助'", 'expected a double-quoted string'],
        ['meta description="未闭合', 'the double quote is not closed'],
        ['meta name="甲""乙"', 'unexpected text after the closing quote'],
        ['meta name="甲" description=帮助', 'expected a double-quoted string'],
        ['meta name="甲" description=', 'expected a double-quoted string'],
        ['meta name="甲" name="乙"', 'Duplicate meta attribute'],
        ['meta label="甲"', 'Invalid or unknown meta attribute "label"'],
        ['meta note="甲"', 'Invalid or unknown meta attribute "note"'],
        ['meta name="甲" control=number', 'Invalid or unknown meta attribute "control"'],
        ['meta name="甲" extra', 'Invalid meta line'],
        ['meta name="甲" description', 'Invalid meta line'],
        ['meta name="甲" n1_param_y f32 1', 'Invalid meta line'],
        ['meta=1', 'Invalid meta line'],
        ['meta="x"', 'Invalid meta line'],
        ['meta = 1', 'Invalid meta line'],
    ];
    for (const [declaration, message] of cases) {
        const result = scan(declaration);
        expect(result.diagnostics, declaration).toHaveLength(1);
        expect(result.diagnostics[0], declaration).toMatchObject({ line: 2, column: 1 });
        expect(result.diagnostics[0].message, declaration).toContain(message);
        expect(result.metadata, declaration).toEqual({ acceptStrokes: true });
    }

    // Lexical failures on the meta line are reported as meta errors, not parameter-format errors.
    const unclosed = scan('meta description="unclosed').diagnostics;
    expect(unclosed).toMatchObject([{ line: 2, message: expect.stringContaining('meta attribute') }]);
    expect(unclosed[0].message).toContain('the double quote is not closed');

    // A meta line never spans lines: the continuation is read as an ordinary parameter line.
    expect(scan('meta name="甲"\ndescription="乙"').diagnostics).toMatchObject([{ line: 3 }]);
});

test('names that merely start with meta stay on the parameter path', () => {
    // A legal custom parameter whose name contains meta still parses as a parameter.
    const legal = scan('n1_param_meta f32 1 min=0 max=1\nn1_param_metadata bool true');
    expect(legal.diagnostics).toEqual([]);
    expect(legal.definitions).toMatchObject([
        { name: 'n1_param_meta', type: 'f32' },
        { name: 'n1_param_metadata', type: 'bool' },
    ]);

    // A line whose first token is not exactly `meta` stays a parameter line, so it reports a
    // parameter-name error instead of a meta-line error.
    for (const declaration of ['metadata f32 1 min=0 max=1', 'meta_x f32 1 min=0 max=1', 'metaX f32 1 min=0 max=1']) {
        const result = scan(declaration);
        expect(result.diagnostics, declaration).toHaveLength(1);
        expect(result.diagnostics[0].message, declaration).toContain('Unknown or conflicting shader parameter');
        expect(result.diagnostics[0].message, declaration).not.toContain('meta line');
        expect(result.metadata, declaration).toEqual({ acceptStrokes: true });
    }
});

test('name is only valid on the meta line and stays unknown on a parameter line', () => {
    for (const declaration of [
        'n1_param_x f32 1 min=0 max=1 name="标签"',
        'n1_param_x bool true name="标签"',
        'n1_layer_accept_strokes bool false name="标签"',
    ]) {
        const result = scan(declaration);
        expect(result.diagnostics, declaration).toHaveLength(1);
        expect(result.diagnostics[0].message, declaration).toContain('unknown shader parameter attribute');
    }
    // description keeps its parameter-line meaning next to the effect-level meta line.
    const result = scan('meta name="墨水晕染" description="效果说明"\nn1_param_x f32 1 min=0 max=1 description="控件说明"');
    expect(result.diagnostics).toEqual([]);
    expect(result.metadata).toEqual({ acceptStrokes: true, name: '墨水晕染', description: '效果说明' });
    expect(result.definitions[0]).toMatchObject({ name: 'n1_param_x', description: '控件说明' });
});

test('more than one meta line is a duplicate meta line error', () => {
    for (const declaration of [
        'meta\nmeta',
        'meta name="   "\nmeta description="乙"',
        'meta name="甲"\nmeta',
        'meta\nmeta name="甲"',
        'meta // 注释\nmeta name="甲"',
    ]) {
        const result = scan(declaration);
        expect(result.diagnostics, declaration).toMatchObject([{ line: 3, message: expect.stringContaining('Duplicate meta line') }]);
        expect(result.metadata, declaration).toEqual({ acceptStrokes: true });
    }
});

test('any block diagnostic drops the declared name and description together', () => {
    const fallback = scan('meta name="墨水晕染" description="让笔迹边缘柔化"\nn1_param_x f32 1');
    expect(fallback.diagnostics).toHaveLength(1);
    expect(fallback.metadata).toEqual({ acceptStrokes: true });
    expect(fallback.metadata).not.toHaveProperty('name');
    expect(fallback.metadata).not.toHaveProperty('description');

    const withStrokes = scan('n1_layer_accept_strokes bool false\nmeta name="墨水晕染"\nn1_param_x f32 1');
    expect(withStrokes.diagnostics).toHaveLength(1);
    expect(withStrokes.metadata).toEqual({ acceptStrokes: true });

    // The declared value survives when the block itself is well formed.
    const accepted = scan('n1_layer_accept_strokes bool false\nmeta name="墨水晕染"');
    expect(accepted.diagnostics).toEqual([]);
    expect(accepted.metadata).toEqual({ acceptStrokes: false, name: '墨水晕染' });
});

test('compatible v13 and v14 source composes against the v15 runtime and exposes the pointer ABI', () => {
    for (const version of [COMPATIBLE_SHADER_API_VERSION, SHADER_API_VERSION - 1, SHADER_API_VERSION]) expect(isCompatibleShaderApiVersion(version)).toBe(true);
    for (const version of [0, 1, 2, 7, 10, 12, 16, 99, 13.5, Number.NaN]) expect(isCompatibleShaderApiVersion(version)).toBe(false);
    expect(() => composeShaderModule('invalid body', COMPATIBLE_SHADER_API_VERSION)).not.toThrow();
    expect(() => composeShaderModule('invalid body', SHADER_API_VERSION - 1)).not.toThrow();
    expect(() => composeShaderModule('invalid body', 12)).toThrow('Unsupported Shader API version: 12');
    expect(() => composeShaderModule('invalid body', 16)).toThrow('Unsupported Shader API version: 16');

    const composed = composeShaderModule('@fragment fn n1_fragment_main() -> @location(0) vec4f { return n1_pointer().position.xyxy; }', COMPATIBLE_SHADER_API_VERSION);
    expect(composed.source).toContain('struct N1Pointer');
    expect(composed.source).toContain('const N1_POINTER_UNKNOWN: u32 = 0u;');
    expect(composed.source).toContain('const N1_POINTER_MOUSE: u32 = 1u;');
    expect(composed.source).toContain('const N1_POINTER_PEN: u32 = 2u;');
    expect(composed.source).toContain('const N1_POINTER_TOUCH: u32 = 3u;');
    expect(composed.source).toContain('const N1_POINTER_HOVER: u32 = 1u << 0u;');
    expect(composed.source).toContain('@group(1) @binding(3) var<uniform> n1_internal_pointer: N1InternalPointerUniforms;');
    expect(composed.source).toContain('fn n1_pointer() -> N1Pointer');
    expect(composed.source.indexOf('struct N1Pointer')).toBeLessThan(composed.source.indexOf('@fragment fn n1_fragment_main'));
});

test('v15 runtime exposes the CSS display size next to the render resolution', () => {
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
    expect(scan('n1_param_x f32 1 min=0 max=1 description="a = b // c"').definitions[0].description).toBe('a = b // c');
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

    // Without escapes, a stray sentinel inside the text ends the parameter block or nests a comment.
    expect(scan('n1_param_x f32 1 min=0 max=1 description="甲 */ 乙"').diagnostics).toMatchObject([{ line: 2 }]);
    const nested = scan('n1_param_x f32 1 min=0 max=1 description="甲 /* 乙"').diagnostics;
    expect(nested).toMatchObject([
        { line: 2, message: 'Nested block comments in parameter blocks are not supported.' },
        { line: 1, message: 'Unclosed @n1paper parameter block.' },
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
    const result = scanShaderParameters(`// license\n  /* @n1paper params  \n\n\t// comment\n\tn1_param_x\t f32   .25   min=0   max=1 // inline\n n1_animation_continuous bool true // enabled\n */`);
    expect(result.diagnostics).toEqual([]);
    expect(result.definitions[0]).toMatchObject({ line: 5, defaultValue: .25 });
    expect(result.parameters.n1_animation_continuous).toBe(true);
});

test('ordinary and nested ordinary comments never activate parameter blocks', () => {
    for (const source of [
        '// /* @n1paper params\nn1_param_x f32 1\n// */',
        '/* ordinary\n/* @n1paper params\nn1_param_x f32 1\n*/\n*/',
        '/* ordinary @n1paper params */',
    ]) {
        expect(scanShaderParameters(source).diagnostics).toEqual([]);
        expect(scanShaderParameters(source).definitions).toEqual([]);
    }
    expect(scanShaderParameters('/* @n1paper params extra\n*/').diagnostics).toHaveLength(1);
});

test('duplicate, nested and unclosed parameter blocks report source locations', () => {
    expect(scanShaderParameters(block('') + '\n' + block('')).diagnostics).toMatchObject([{ line: 4 }]);
    const nested = scanShaderParameters('// license\n' + block('/* inner\ncomment */\nn1_param_x f32 1'));
    expect(nested.diagnostics).toMatchObject([{ line: 3 }]);
    expect(nested.definitions).toEqual([]);
    expect(scanShaderParameters('// license\n/* @n1paper params\nn1_param_x f32 1').diagnostics).toMatchObject([{ line: 2 }]);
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
