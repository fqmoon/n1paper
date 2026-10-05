// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterAll, beforeAll, expect, test } from 'vitest';
import { DEFAULT_WGSL_SOURCE } from './brush-material.ts';
import { composeShaderModule, SHADER_API_VERSION } from './shader-abi.ts';
import { createHarness } from './test-support/render-harness.mjs';

let harness;
let pipeline;

beforeAll(async () => {
    harness = await createHarness();
    // Execute the production segment_sample, without copying its implementation
    // or quantizing distances through an 8-bit render target. These bindings are
    // test-only; the compute entry point does not use the renderer's ABI buffers.
    const probe = `
struct TestSample {
    world: vec2f,
    first: vec2f,
    second: vec2f,
    radii: vec2f,
};
@group(0) @binding(6) var<storage, read> test_samples: array<TestSample>;
@group(0) @binding(7) var<storage, read_write> test_distances: array<f32>;
@compute @workgroup_size(64)
fn test_segment_distances(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= arrayLength(&test_samples)) { return; }
    let sample = test_samples[id.x];
    test_distances[id.x] = segment_sample(sample.world,
        N1Point(sample.first, sample.radii.x),
        N1Point(sample.second, sample.radii.y)).distance;
}`;
    const module = harness.device.createShaderModule({
        code: composeShaderModule(DEFAULT_WGSL_SOURCE + probe, SHADER_API_VERSION).source,
    });
    const compilation = await module.getCompilationInfo();
    expect(compilation.messages.filter((message) => message.type === 'error')).toEqual([]);
    pipeline = await harness.device.createComputePipelineAsync({
        layout: 'auto', compute: { module, entryPoint: 'test_segment_distances' },
    });
});

afterAll(() => harness?.destroy());

async function sampleDistances(samples) {
    const { device } = harness;
    const data = new Float32Array(samples.flatMap(({ world, first, second }) => [
        ...world, ...first.slice(0, 2), ...second.slice(0, 2), first[2], second[2],
    ]));
    const input = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const output = device.createBuffer({ size: samples.length * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readback = device.createBuffer({ size: samples.length * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    device.pushErrorScope('validation');
    let scopeOpen = true;
    try {
        device.queue.writeBuffer(input, 0, data);
        const bindings = device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
                { binding: 6, resource: { buffer: input } },
                { binding: 7, resource: { buffer: output } },
            ],
        });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindings);
        pass.dispatchWorkgroups(Math.ceil(samples.length / 64));
        pass.end();
        encoder.copyBufferToBuffer(output, 0, readback, 0, samples.length * 4);
        device.queue.submit([encoder.finish()]);
        const validationError = await device.popErrorScope();
        scopeOpen = false;
        expect(validationError).toBeNull();
        await readback.mapAsync(GPUMapMode.READ);
        const distances = new Float32Array(readback.getMappedRange()).slice();
        readback.unmap();
        return distances;
    } finally {
        if (scopeOpen) await device.popErrorScope();
        input.destroy(); output.destroy(); readback.destroy();
    }
}

async function expectDistances(samples) {
    const actual = await sampleDistances(samples);
    samples.forEach((sample, index) => {
        const scale = Math.max(1, ...sample.world.map(Math.abs),
            ...sample.first.map(Math.abs), ...sample.second.map(Math.abs));
        expect(Number.isFinite(actual[index]), `sample ${index} must be finite`).toBe(true);
        expect(Math.abs(actual[index] - sample.expected), `sample ${index} at ${sample.world}`)
            .toBeLessThanOrEqual(sample.tolerance ?? 3e-6 * scale);
    });
}

function circleDistance(world, point) {
    return Math.hypot(world[0] - point[0], world[1] - point[1]) - point[2];
}

function capsuleDistance(world, first, second) {
    const dx = second[0] - first[0], dy = second[1] - first[1];
    const t = Math.max(0, Math.min(1,
        ((world[0] - first[0]) * dx + (world[1] - first[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(world[0] - first[0] - t * dx, world[1] - first[1] - t * dy) - first[2];
}

test('等半径的真实 segment SDF 等价标准 capsule，覆盖内外、两端与斜向线段', async () => {
    const samples = [];
    for (const [first, second] of [
        [[0, 0, 1], [5, 0, 1]],
        [[-2, 3, 0.75], [1, 7, 0.75]],
    ]) {
        for (const world of [[-3, 0], [0, 0], [1, 0.5], [2.5, 1], [2.5, -1.25], [5, 0], [7, 2], [-2, 3], [0, 6], [1, 7]]) {
            samples.push({ world, first, second, expected: capsuleDistance(world, first, second) });
        }
    }
    await expectDistances(samples);
});

// Independently constructed geometry: the h=5, r0=1, r1=4 sweep has
// upper contacts (-0.6, 0.8), (2.6, 3.2), unit normal (-0.6, 0.8).
// In particular (1, 2) lies on its side; the old projection returned +0.4.
const UNEVEN_QUERIES = [
    [[-2, 0.5], Math.hypot(2, 0.5) - 1],
    [[-0.7, 0], -0.3],
    [[-1, 0], 0],
    [[0, 0], -1],
    [[1, 0], -1.6],
    [[-0.6, 0.8], 0],
    [[2.6, 3.2], 0],
    [[1, 2], 0],
    [[1.3, 1.6], -0.5],
    [[0.7, 2.4], 0.5],
    [[5, 0], -4],
    [[8.5, 0], -0.5],
    [[9, 0], 0],
    [[9.5, 0.5], Math.hypot(4.5, 0.5) - 4],
];

test.each([
    ['增宽', (p) => p, false],
    ['减宽', ([x, y]) => [5 - x, y], false],
    ['交换端点', (p) => p, true],
    ['旋转和平移', ([x, y]) => [7 + 0.6 * x - 0.8 * y, -3 + 0.8 * x + 0.6 * y], false],
])('%s的真实 uneven capsule SDF 覆盖圆弧、切线、内外与两侧', async (_name, transform, reverse) => {
    const start = [...transform([0, 0]), 1];
    const end = [...transform([5, 0]), 4];
    const first = reverse ? end : start;
    const second = reverse ? start : end;
    const samples = UNEVEN_QUERIES.flatMap(([world, expected]) => [1, -1].map((side) => ({
        world: transform([world[0], side * world[1]]), first, second, expected,
    })));
    await expectDistances(samples);
});

test('两端圆弧与公共切线在连接处距离、法向和两侧梯度连续', async () => {
    const first = [0, 0, 1], second = [5, 0, 4];
    const samples = [];
    const gradients = [];
    const epsilon = 0.001;
    for (const side of [1, -1]) {
        const normal = [-0.6, side * 0.8];
        const tangent = [0.8, side * 0.6];
        for (const contact of [[-0.6, side * 0.8], [2.6, side * 3.2]]) {
            for (const offset of [-0.25, 0, 0.25]) {
                samples.push({
                    world: contact.map((value, axis) => value + offset * normal[axis]),
                    first, second, expected: offset,
                });
            }
            // Probe both branches and the join itself. Central differences near
            // the boundary must approach the same common tangent unit normal.
            for (const along of [-0.01, 0, 0.01]) {
                const world = contact.map((value, axis) => value + along * tangent[axis]);
                const begin = samples.length;
                for (const delta of [[epsilon, 0], [-epsilon, 0], [0, epsilon], [0, -epsilon]]) {
                    samples.push({ world: world.map((value, axis) => value + delta[axis]), first, second });
                }
                gradients.push({ begin, normal });
            }
        }
    }
    const distances = await sampleDistances(samples);
    samples.forEach((sample, index) => {
        expect(Number.isFinite(distances[index])).toBe(true);
        if (sample.expected !== undefined) expect(Math.abs(distances[index] - sample.expected)).toBeLessThan(1e-5);
    });
    for (const { begin, normal } of gradients) {
        const gradient = [
            (distances[begin] - distances[begin + 1]) / (2 * epsilon),
            (distances[begin + 2] - distances[begin + 3]) / (2 * epsilon),
        ];
        gradient.forEach((value, axis) => expect(Math.abs(value - normal[axis])).toBeLessThan(0.015));
    }
});

test.each([
    ['包含临界', [0, 0, 1], [1, 0, 2]],
    ['严格包含', [0, 0, 1], [1, 0, 3]],
    ['包含临界反向', [1, 0, 2], [0, 0, 1]],
    ['严格包含反向', [1, 0, 3], [0, 0, 1]],
    ['重合等半径', [0, 0, 1], [0, 0, 1]],
    ['重合增宽', [0, 0, 1], [0, 0, 2]],
    ['重合减宽', [0, 0, 2], [0, 0, 1]],
])('%s退化为较大端点圆且距离有限', async (_name, first, second) => {
    const larger = second[2] > first[2] ? second : first;
    await expectDistances([[0, 0], [1, 0], [-2, 0], [1, 2], [4, -3]].map((world) => ({
        world, first, second, expected: circleDistance(world, larger),
    })));
});

test.each([
    ['极短等半径', [0, 0, 1e-7], [5e-7, 0, 1e-7]],
    ['极短增宽但未包含', [0, 0, 1e-7], [5e-7, 0, 2e-7]],
    ['极短减宽但未包含', [5e-7, 0, 2e-7], [0, 0, 1e-7]],
    ['阈值处', [0, 0, 1e-7], [1e-6, 0, 1e-7]],
])('%s在归一化前退化为选定端点圆', async (_name, first, second) => {
    const larger = second[2] > first[2] ? second : first;
    await expectDistances([[0, 0], [5e-7, 0], [0, 1e-6]].map((world) => ({
        world, first, second, expected: circleDistance(world, larger), tolerance: 2e-12,
    })));
});

test('略大于极短阈值的等半径段仍计算标准 capsule', async () => {
    const first = [0, 0, 1e-7], second = [2e-6, 0, 1e-7];
    await expectDistances([[1e-6, 0], [1e-6, 2e-7], [3e-6, 0]].map((world) => ({
        world, first, second, expected: capsuleDistance(world, first, second), tolerance: 2e-12,
    })));
});
