// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { DEFAULT_WGSL_SOURCE, SHADER_API_VERSION, scanShaderParameters, selectLocalizedText } from 'n1paper';

import { PAPER_BACKGROUND_SHADER_SOURCE } from '../paper-background';
import { PAPER_HUD_SHADER_SOURCE } from '../paper-hud';
import GHOST_PEN_SHADER_SOURCE from '../shaders/ghost-pen.wgsl?raw';
import OUTLINE_PEN_SHADER_SOURCE from '../shaders/outline-pen.wgsl?raw';
import FALLING_LEAVES_SHADER_SOURCE from '../shaders/falling-leaves.wgsl?raw';
import RAINBOW_SHADER_SOURCE from '../shaders/rainbow.wgsl?raw';
import { BREAKOUT_SHADER_TEMPLATE_UUID, DEFAULT_SHADER_TEMPLATE_UUID, FALLING_LEAVES_SHADER_TEMPLATE_UUID, GHOST_PEN_SHADER_TEMPLATE_UUID, GRID_PAPER_SHADER_TEMPLATE_UUID, HUD_SHADER_TEMPLATE_UUID, OUTLINE_PEN_SHADER_TEMPLATE_UUID, PERSIST_CORNELL_BOX_SHADER_TEMPLATE_UUID, RAINBOW_SHADER_TEMPLATE_UUID } from './shader-template';
import { EXPERIMENTAL_SHADER_TEMPLATES, SYSTEM_SHADER_TEMPLATES } from './system-shader-templates';

test('registers the stable catalogue as immutable system templates in library order', () => {
    expect(SYSTEM_SHADER_TEMPLATES.map(({ uuid, name, shaderApiVersion }) => ({ uuid, name, shaderApiVersion })))
        .toEqual([
            { uuid: DEFAULT_SHADER_TEMPLATE_UUID, name: '水性笔', shaderApiVersion: SHADER_API_VERSION },
            { uuid: GRID_PAPER_SHADER_TEMPLATE_UUID, name: '网格纸', shaderApiVersion: SHADER_API_VERSION },
            { uuid: HUD_SHADER_TEMPLATE_UUID, name: 'HUD', shaderApiVersion: SHADER_API_VERSION },
            { uuid: FALLING_LEAVES_SHADER_TEMPLATE_UUID, name: '落叶特效', shaderApiVersion: SHADER_API_VERSION },
            { uuid: RAINBOW_SHADER_TEMPLATE_UUID, name: '彩虹', shaderApiVersion: SHADER_API_VERSION },
            { uuid: GHOST_PEN_SHADER_TEMPLATE_UUID, name: '重影笔', shaderApiVersion: SHADER_API_VERSION },
            { uuid: OUTLINE_PEN_SHADER_TEMPLATE_UUID, name: '描边笔', shaderApiVersion: SHADER_API_VERSION },
        ]);
    expect(SYSTEM_SHADER_TEMPLATES[0].shaderSource).toBe(DEFAULT_WGSL_SOURCE);
    // The catalogue shares the App-owned sources installed on fresh Papers.
    expect(SYSTEM_SHADER_TEMPLATES[1].shaderSource).toBe(PAPER_BACKGROUND_SHADER_SOURCE);
    expect(SYSTEM_SHADER_TEMPLATES[2].shaderSource).toBe(PAPER_HUD_SHADER_SOURCE);
    expect(SYSTEM_SHADER_TEMPLATES[3].shaderSource).toBe(FALLING_LEAVES_SHADER_SOURCE);
    expect(SYSTEM_SHADER_TEMPLATES[4].shaderSource).toBe(RAINBOW_SHADER_SOURCE);
    expect(SYSTEM_SHADER_TEMPLATES[5].shaderSource).toBe(GHOST_PEN_SHADER_SOURCE);
    expect(SYSTEM_SHADER_TEMPLATES[6].shaderSource).toBe(OUTLINE_PEN_SHADER_SOURCE);
    expect(Object.isFrozen(SYSTEM_SHADER_TEMPLATES)).toBe(true);
    expect(SYSTEM_SHADER_TEMPLATES.every(Object.isFrozen)).toBe(true);
});

// Stroke templates accept the Layer's strokes; background, pointer ring and the
// falling-leaves effect only consume the pointer and write their own buffers.
test('system templates declare their intended stroke usage', () => {
    expect(SYSTEM_SHADER_TEMPLATES.map((template) => scanShaderParameters(template.shaderSource).metadata.acceptStrokes))
        .toEqual([true, false, false, false, true, true, true]);
});

// The shipped templates should display their own name and one-line description
// in both languages: English as the untagged default and Simplified Chinese as `[zh-Hans]`.
test('system templates declare a display name and description', () => {
    const displayTextsFor = (languageTag: string) => SYSTEM_SHADER_TEMPLATES.map((template) => {
        const metadata = scanShaderParameters(template.shaderSource).metadata;
        return { name: selectLocalizedText(metadata, 'name', languageTag), description: selectLocalizedText(metadata, 'description', languageTag) };
    });
    expect(displayTextsFor('en')).toEqual([
        { name: 'Ink Pen', description: "Draws this layer's strokes and adjusts their opacity smoothly when switching layers." },
        { name: 'Grid Paper', description: 'Draws a paper background with major and minor grid lines, switching density smoothly with zoom.' },
        { name: 'HUD', description: 'Draws a hover ring and halo for the pointer; shows a window on finger touch so you can see the point the finger covers. The window is fixed to the top right corner by default and can be set to follow the contact point.' },
        { name: 'Falling Leaves', description: 'Leaves fly out of the pen tip while you write; each leaf picks one of three shapes and bends on its own, gets a random initial speed and a direction uniform around the circle, withers from the start color to the end color while alive, and fades out after its lifetime. Leaves already in flight keep flying until they fade after the pen is lifted; they do not stay along the stroke.' },
        { name: 'Rainbow', description: "Draws this layer's strokes with continuously flowing seven-color stripes; adjusts stripe direction, density, and whether stripes follow the screen or the paper." },
        { name: 'Ghost Pen', description: 'Draws solid strokes with a same-shaped projection offset in a fixed direction. The projection and the ink share the same antialiased edge and differ only in color and position.' },
        { name: 'Outline Pen', description: "Fills this layer's strokes solid and draws an outline around the outside of the ink; overlapping strokes merge into one shape and only the outermost contour is outlined." },
    ]);
    expect(displayTextsFor('zh-Hans')).toEqual([
        { name: '水性笔', description: '绘制本层笔画，并在图层切换时平滑调整不透明度。' },
        { name: '网格纸', description: '绘制带主次网格线的纸张背景，可随缩放平滑切换疏密。' },
        { name: 'HUD', description: '指针悬停时绘制光圈与光晕；手指触摸时显示视窗，查看被手指遮住的落点。视窗默认固定在右上角，可以改为跟随触点。' },
        { name: '落叶特效', description: '书写时从笔尖飞出落叶，叶形在三种之间随机并各自弯折，初速度大小随机、方向在整圈上均匀，活着的时间里从起始色枯萎到终止色，活到生存时间后淡出。抬笔后已经飞出的叶子继续活到淡出，不沿笔迹保留。' },
        { name: '彩虹', description: '以持续流动的七色条纹绘制本层笔画，可调整条带方向、疏密，以及跟随屏幕还是跟随文稿。' },
        { name: '重影笔', description: '绘制实心笔画，并沿固定方向错开一块同形投影。投影与墨迹共用同一套抗锯齿边缘，只是颜色和位置不同。' },
        { name: '描边笔', description: '把本层笔画填成实心，并在墨迹外侧描一圈边；重叠笔画合并成一个形状，只描最外轮廓。' },
    ]);
});

// Every shipped template declares untagged defaults and Simplified Chinese variants for its
// display text. The effect name may omit the Simplified Chinese variant when the name is
// not translated (HUD, proper names); every declared field must carry both.
test('built-in templates declare untagged defaults and Simplified Chinese variants for display text', () => {
    const cjk = /[\u3400-\u9fff\uf900-\ufaff]/;
    for (const template of [...SYSTEM_SHADER_TEMPLATES, ...EXPERIMENTAL_SHADER_TEMPLATES]) {
        const { metadata, definitions, diagnostics } = scanShaderParameters(template.shaderSource);
        expect(diagnostics, template.name).toEqual([]);
        expect(template.shaderSource, `${template.name} 不应保留旧的 [zh] 标签`).not.toContain('[zh]');
        const fields = [
            { subject: 'effect name', record: metadata, field: 'name' as const, simplifiedChineseRequired: false },
            { subject: 'effect description', record: metadata, field: 'description' as const, simplifiedChineseRequired: true },
            ...definitions.flatMap((definition) => [
                { subject: `n1_param ${definition.name} label`, record: definition, field: 'label' as const, simplifiedChineseRequired: true },
                ...(definition.description === undefined && definition.description_zh_hans === undefined
                    ? []
                    : [{ subject: `n1_param ${definition.name} description`, record: definition, field: 'description' as const, simplifiedChineseRequired: true }]),
            ]),
        ];
        for (const { subject, record, field, simplifiedChineseRequired } of fields) {
            const values = record as unknown as Record<string, unknown>;
            const english = values[field];
            expect(typeof english === 'string' && english !== '', `${template.name} ${subject} untagged default`).toBe(true);
            expect(typeof english !== 'string' || cjk.test(english), `${template.name} ${subject} untagged default must not be Chinese`).toBe(false);
            const simplifiedChineseField = `${field}_zh_hans`;
            const simplifiedChinese = values[simplifiedChineseField];
            if (simplifiedChineseRequired) expect(typeof simplifiedChinese === 'string' && simplifiedChinese !== '', `${template.name} ${subject} ${simplifiedChineseField}`).toBe(true);
            if (typeof simplifiedChinese === 'string') {
                expect(simplifiedChinese, `${template.name} ${subject} Simplified Chinese differs from untagged default`).not.toBe(english);
                expect(selectLocalizedText(record, field, 'zh-Hans'), `${template.name} ${subject} Simplified Chinese selection`).toBe(simplifiedChinese);
            }
            expect(selectLocalizedText(record, field, 'en'), `${template.name} ${subject} default text selection`).toBe(english);
            expect(selectLocalizedText(record, field, 'zh-CN'), `${template.name} ${subject} region locale falls back to default`).toBe(english);
        }
    }
});

// 模板名称与源码声明的名称是两份独立数据，没有派生或回填关系（见术语表
// 的“模板名称”）。这条用例只锁定 App 自带模板人工对齐的结果，防止改动其中
// 一处时另一处悄悄漂移。
test('system template names match the names declared by their own sources', () => {
    for (const template of SYSTEM_SHADER_TEMPLATES) {
        expect(selectLocalizedText(scanShaderParameters(template.shaderSource).metadata, 'name', 'zh-Hans'), `${template.name} 的模板名称应与源码声明一致`).toBe(template.name);
    }
});

// The experimental templates are App-shipped like the stable ones, but stay in
// their own read-only catalogue so the library can present them collapsed.
test('registers the experimental templates as an immutable catalogue', () => {
    expect(EXPERIMENTAL_SHADER_TEMPLATES.map(({ uuid, name, shaderApiVersion }) => ({ uuid, name, shaderApiVersion })))
        .toEqual([
            { uuid: PERSIST_CORNELL_BOX_SHADER_TEMPLATE_UUID, name: 'Cornell Box Path Tracer', shaderApiVersion: SHADER_API_VERSION },
            { uuid: BREAKOUT_SHADER_TEMPLATE_UUID, name: '打砖块', shaderApiVersion: SHADER_API_VERSION },
        ]);
    expect(Object.isFrozen(EXPERIMENTAL_SHADER_TEMPLATES)).toBe(true);
    expect(EXPERIMENTAL_SHADER_TEMPLATES.every(Object.isFrozen)).toBe(true);
});

// Both experimental effects accumulate state in layer persistent buffers, so the
// catalogue entries must carry the declarations their sources make. A drifted entry
// would preview and apply differently from the shipped source.
test('experimental templates carry their own declared animation and persistence', () => {
    expect(EXPERIMENTAL_SHADER_TEMPLATES.map((template) => {
        const { metadata, parameters } = scanShaderParameters(template.shaderSource);
        return {
            name: selectLocalizedText(metadata, 'name', 'zh-Hans'),
            description: selectLocalizedText(metadata, 'description', 'zh-Hans'),
            acceptStrokes: metadata.acceptStrokes,
            continuous: parameters.n1_animation_continuous,
            pixel: parameters.n1_persist_pixel,
            memory: parameters.n1_persist_memory,
        };
    })).toEqual([
        {
            name: '康奈尔盒路径追踪',
            description: '在纸面下嵌一个康奈尔盒，盒里的发光球跟着笔画的最后一个点走，用层持久缓冲逐像素累积采样，渐进收敛出全局光照。',
            acceptStrokes: true,
            continuous: true,
            pixel: { elementType: 'vec4f', elementSize: 16, length: 'canvas' },
            memory: { elementType: 'vec4f', elementSize: 16, length: 3 },
        },
        {
            name: '打砖块',
            description: '固定竖屏场地上的小号打砖块：触摸拖动移动球拍，抬手发出球；五行砖块、三条命，砖块清空或命数用完就重置一盘。',
            acceptStrokes: true,
            continuous: true,
            pixel: null,
            memory: { elementType: 'vec4u', elementSize: 16, length: 4 },
        },
    ]);
});

// The effect keeps its own per-leaf tables in layer persistent memory instead of
// a per-pixel buffer, so its catalogue entry must carry that declaration.
test('the falling-leaves system template carries its own declared animation and persistence', () => {
    const template = SYSTEM_SHADER_TEMPLATES.find(({ uuid }) => uuid === FALLING_LEAVES_SHADER_TEMPLATE_UUID);
    if (!template) throw new Error('落叶特效应登记在系统模板中');
    const { metadata, parameters } = scanShaderParameters(template.shaderSource);
    expect({
        name: selectLocalizedText(metadata, 'name', 'zh-Hans'),
        description: selectLocalizedText(metadata, 'description', 'zh-Hans'),
        acceptStrokes: metadata.acceptStrokes,
        continuous: parameters.n1_animation_continuous,
        pixel: parameters.n1_persist_pixel,
        memory: parameters.n1_persist_memory,
    }).toEqual({
        name: '落叶特效',
        description: '书写时从笔尖飞出落叶，叶形在三种之间随机并各自弯折，初速度大小随机、方向在整圈上均匀，活着的时间里从起始色枯萎到终止色，活到生存时间后淡出。抬笔后已经飞出的叶子继续活到淡出，不沿笔迹保留。',
        acceptStrokes: false,
        continuous: true,
        pixel: null,
        memory: { elementType: 'vec4f', elementSize: 16, length: 73 },
    });
});

// The camera is derived from the paper view, so the effect exposes a field of view
// instead of the old free camera distance: a distance slider would break the
// paper-anchored projection the template now relies on.
test('experimental template exposes a field of view instead of a camera distance', () => {
    const [template] = EXPERIMENTAL_SHADER_TEMPLATES;
    const names = scanShaderParameters(template.shaderSource).definitions.map(({ name }) => name);
    expect(names).toContain('n1_param_fov');
    expect(names).not.toContain('n1_param_distance');
});

// The leaves wilt from one color to the other along their lifetime, so the
// effect exposes two color endpoints instead of a single fixed ink color.
// A single color knob would make the wilt impossible to describe.
test('the falling-leaves system template exposes two color endpoints', () => {
    const template = SYSTEM_SHADER_TEMPLATES.find(({ uuid }) => uuid === FALLING_LEAVES_SHADER_TEMPLATE_UUID);
    if (!template) throw new Error('落叶特效应登记在系统模板中');
    const { definitions, parameters } = scanShaderParameters(template.shaderSource);
    expect(definitions.filter(({ type }) => type === 'color').map(({ name }) => name))
        .toEqual(['n1_param_start', 'n1_param_end']);
    expect(parameters.n1_persist_memory).toEqual({ elementType: 'vec4f', elementSize: 16, length: 73 });
});

// The Shader API has no module system: brush shaders share the stroke distance
// field by copying one block between files. This guard fails as soon as the
// copies drift apart. The participating files are named here, not inside the
// block, so the SDK source does not mention App shaders.
test('水性笔、彩虹、重影笔与描边笔共享逐字节相同的笔画距离场块', () => {
    const sharedBlock = (source: string, origin: string) => {
        const header = '// Shared stroke drawing block';
        const tail = 'return N1StrokeSdf(distance, coverage);\n}';
        const headerIndex = source.indexOf(header);
        const tailIndex = source.indexOf(tail);
        expect(headerIndex, `${origin} 缺少共享块说明`).toBeGreaterThanOrEqual(0);
        expect(tailIndex, `${origin} 缺少共享块结尾`).toBeGreaterThan(headerIndex);
        const start = source.lastIndexOf('// ====', headerIndex);
        expect(start, `${origin} 缺少共享块分隔线`).toBeGreaterThanOrEqual(0);
        return source.slice(start, tailIndex + tail.length);
    };
    const pen = sharedBlock(DEFAULT_WGSL_SOURCE, '水性笔');
    const rainbow = sharedBlock(RAINBOW_SHADER_SOURCE, '彩虹');
    const ghostPen = sharedBlock(GHOST_PEN_SHADER_SOURCE, '重影笔');
    const outlinePen = sharedBlock(OUTLINE_PEN_SHADER_SOURCE, '描边笔');
    expect(rainbow).toBe(pen);
    expect(ghostPen).toBe(pen);
    expect(outlinePen).toBe(pen);
    // One definition each, and both entry points go through it.
    for (const [origin, source] of [['水性笔', DEFAULT_WGSL_SOURCE], ['彩虹', RAINBOW_SHADER_SOURCE]] as const) {
        expect(source.split('fn stroke_sdf(').length - 1, `${origin} 中 stroke_sdf 定义唯一`).toBe(1);
        expect(source.split('let sdf = stroke_sdf(').length - 1, `${origin} 的入口调用 stroke_sdf`).toBe(1);
    }
    expect(GHOST_PEN_SHADER_SOURCE.split('fn stroke_sdf(').length - 1, '重影笔 中 stroke_sdf 定义唯一').toBe(1);
    expect(GHOST_PEN_SHADER_SOURCE.split('let ink = stroke_sdf(').length - 1, '重影笔 的入口调用 stroke_sdf').toBe(1);
    // The outline widens the query past stroke_sdf()'s fixed padding, so its
    // entry calls stroke_distance() directly. The shared definition stays.
    expect(OUTLINE_PEN_SHADER_SOURCE.split('fn stroke_sdf(').length - 1, '描边笔 中 stroke_sdf 定义唯一').toBe(1);
    expect(OUTLINE_PEN_SHADER_SOURCE.split('let distance = stroke_distance(').length - 1, '描边笔 的共享块和加宽描边各查询一次距离场').toBe(2);
});

test('系统模板源码不触发任何 ABI 卫生警告', () => {
    for (const template of [...SYSTEM_SHADER_TEMPLATES, ...EXPERIMENTAL_SHADER_TEMPLATES]) {
        expect(scanShaderParameters(template.shaderSource).warnings, template.name).toEqual([]);
    }
});
