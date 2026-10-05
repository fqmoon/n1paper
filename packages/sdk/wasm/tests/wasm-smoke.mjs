// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import fs from 'node:fs';

const mode = process.argv[2];
if (!['debug', 'release'].includes(mode)) {
    throw new Error('Usage: node wasm/tests/wasm-smoke.mjs <debug|release>');
}

const packageJson = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const wasmBytes = fs.readFileSync(new URL(`../build/${mode}/n1paper-core.wasm`, import.meta.url));
globalThis.window ??= {};
const { default: createWasmModule } = await import(new URL(`../build/${mode}/n1paper-core.js`, import.meta.url));
const wasmModule = await createWasmModule({ wasmBinary: wasmBytes });
const e = new Proxy(wasmModule, {
    get(target, property) {
        return target[property] ?? target[`_${property}`];
    },
});
const u8 = () => wasmModule.HEAPU8;
const u32 = () => new Uint32Array(wasmModule.HEAPU8.buffer);
const readCString = (ptr) => {
    const bytes = u8();
    let end = ptr;
    while (bytes[end] !== 0) end += 1;
    return new TextDecoder().decode(bytes.subarray(ptr, end));
};
const wasmVersion = readCString(e.sd_get_version());
if (wasmVersion !== packageJson.version) throw new Error(`WASM version mismatch: expected ${packageJson.version}, got ${wasmVersion}`);
const lenPtr = e.malloc(4);
const context = e.sd_new_strokecontext();
const drawing = e.sd_new_strokecontext();
const eraseContexts = [];
const strokeTimeline = (ctx, index) => {
    const ptr = e.sd_get_stroke_at(ctx, index);
    if (!ptr) throw new Error(`missing stroke ${index}`);
    const size = e.sd_sizeof_stroke();
    const view = new DataView(u8().buffer, ptr, size);
    return { createdAt: view.getUint32(size - 8, true), erasedAt: view.getUint32(size - 4, true) };
};
const isStrokeVisible = (ctx, index) => {
    const size = e.sd_sizeof_stroke();
    const view = new DataView(u8().buffer, e.sd_get_stroke_at(ctx, index), size);
    const createdAt = view.getUint32(size - 8, true);
    const erasedAt = view.getUint32(size - 4, true);
    const pos = e.sd_timeline_get_visible_pos(ctx);
    const flags = e.sd_get_erase_flags(ctx);
    return createdAt <= pos && erasedAt > pos && (!flags || !u8()[flags + index]);
};
const addEraseStroke = (ctx, x) => {
    e.sd_clear_strokecontext(drawing);
    e.sd_create_stroke(drawing);
    e.sd_add_point(drawing, x, -1, 0.1);
    e.sd_add_point(drawing, x, 0, 0.1);
    e.sd_add_point(drawing, x, 1, 0.1);
    e.sd_concat_strokecontext(ctx, drawing);
};
const newEraseFixture = () => {
    const ctx = e.sd_new_strokecontext();
    eraseContexts.push(ctx);
    addEraseStroke(ctx, 0);
    addEraseStroke(ctx, 10);
    return ctx;
};
e.sd_create_stroke(drawing);
e.sd_add_point(drawing, 1, 2, 0.5);
e.sd_concat_strokecontext(context, drawing);
if (e.sd_sizeof_point() !== 12) throw new Error('bad StrokePoint ABI size');
if (e.sd_stroke_measure_points(context, lenPtr) !== 0 || u32()[lenPtr / 4] !== 12) throw new Error('bad PNTS measure');
if (e.sd_stroke_measure_strokes(context, lenPtr) !== 0 || u32()[lenPtr / 4] !== 16) throw new Error('bad STRK measure');
const pointPtr = e.malloc(12), strokePtr = e.malloc(16);
if (e.sd_stroke_encode(context, pointPtr, 11, strokePtr, 16) !== 3) throw new Error('capacity check failed');
if (e.sd_stroke_encode(context, pointPtr, 12, strokePtr, 16) !== 0) throw new Error('WASM Stroke encode failed');
const pointData = new DataView(u8().buffer, pointPtr, 12);
if (pointData.getFloat32(0, true) !== 1 || pointData.getFloat32(4, true) !== 2 || pointData.getFloat32(8, true) !== 0.5) {
    throw new Error('StrokePoint ABI mismatch');
}
const restored = e.sd_new_strokecontext();
if (e.sd_stroke_decode(restored, 1, 1, pointPtr, 12, 1, 12, strokePtr, 16, 1, 16) !== 0
    || e.sd_timeline_get_pos(restored) !== 1 || e.sd_timeline_get_end(restored) !== 1
    || e.sd_get_point_count(restored) !== 1 || e.sd_get_stroke_count(restored) !== 1) throw new Error('WASM Stroke decode failed');
const bad = new Uint8Array(u8().buffer, strokePtr, 16); bad[0] = 2;
if (e.sd_stroke_decode(restored, 1, 1, pointPtr, 12, 1, 12, strokePtr, 16, 1, 16) !== 4) throw new Error('range validation failed');
const spatial = e.sd_new_strokecontext();
const spatialDrawing = e.sd_new_strokecontext();
e.sd_create_stroke(spatialDrawing);
e.sd_add_point(spatialDrawing, 0, 0, 1);
e.sd_add_point(spatialDrawing, 1, 2, 2);
e.sd_add_point(spatialDrawing, 2, 0, 3);
e.sd_concat_strokecontext(spatial, spatialDrawing);
if (e.sd_spatial_get_indexed_stroke_count(spatial) !== 0 || e.sd_spatial_get_segment_count(spatial) !== 0
    || !e.sd_spatial_rebuild(spatial) || e.sd_spatial_get_indexed_stroke_count(spatial) !== 1) {
    throw new Error('WASM SpatialIndex deferred rebuild failed');
}
if (!e.sd_spatial_is_available(spatial) || e.sd_sizeof_spatial_segment() !== 8 || e.sd_sizeof_spatial_bvh_node() !== 48
    || e.sd_spatial_get_segment_count(spatial) !== 2 || e.sd_spatial_get_stroke_bvh_node_count(spatial) !== 1
    || e.sd_spatial_get_segment_bvh_node_count(spatial) !== 1 || e.sd_spatial_get_stroke_segment_root_count(spatial) !== 1
    || e.sd_spatial_get_stroke_bvh_root(spatial) !== 0) {
    throw new Error('WASM SpatialIndex ABI mismatch');
}
e.sd_clear_strokecontext(spatial);
if (!e.sd_spatial_is_available(spatial) || e.sd_spatial_get_indexed_stroke_count(spatial) !== 0 || e.sd_spatial_get_segment_count(spatial) !== 0
    || e.sd_spatial_get_stroke_segment_root_count(spatial) !== 0
    || (e.sd_spatial_get_stroke_bvh_root(spatial) >>> 0) !== 0xFFFFFFFF) {
    throw new Error('WASM SpatialIndex clear failed');
}
const multiStrokeErase = newEraseFixture();
if (e.sd_get_stroke_count(multiStrokeErase) !== 2
    || e.sd_timeline_get_pos(multiStrokeErase) !== 2 || e.sd_timeline_get_end(multiStrokeErase) !== 2) {
    throw new Error('WASM erase fixture setup failed');
}
if (!e.sd_erase_mark(multiStrokeErase, -1, 0, 1, 0, 0.1)
    || !e.sd_erase_mark(multiStrokeErase, 1, 0, 11, 0, 0.1)) {
    throw new Error('WASM multi-segment erase missed a stroke');
}
if (e.sd_timeline_get_pos(multiStrokeErase) !== 2 || e.sd_timeline_get_end(multiStrokeErase) !== 2
    || e.sd_timeline_get_visible_pos(multiStrokeErase) !== 2
    || ![0, 1].every((i) => strokeTimeline(multiStrokeErase, i).erasedAt === 0xFFFFFFFF && !isStrokeVisible(multiStrokeErase, i))) {
    throw new Error('WASM erase gesture did not mark both strokes at one timeline position');
}
// Only normal gesture end flushes pending marks into history.
if (!e.sd_erase_flush(multiStrokeErase)
    || e.sd_timeline_get_pos(multiStrokeErase) !== 3 || e.sd_timeline_get_end(multiStrokeErase) !== 3
    || e.sd_erase_flush(multiStrokeErase)
    || e.sd_timeline_get_pos(multiStrokeErase) !== 3 || e.sd_timeline_get_end(multiStrokeErase) !== 3) {
    throw new Error('WASM erase flush did not commit exactly once');
}
if (isStrokeVisible(multiStrokeErase, 0) || isStrokeVisible(multiStrokeErase, 1)) {
    throw new Error('WASM erased strokes remained visible after flush');
}
e.sd_timeline_undo(multiStrokeErase);
if (e.sd_timeline_get_pos(multiStrokeErase) !== 2
    || !isStrokeVisible(multiStrokeErase, 0) || !isStrokeVisible(multiStrokeErase, 1)
    || [0, 1].some((i) => strokeTimeline(multiStrokeErase, i).erasedAt !== 3)) {
    throw new Error('WASM erase undo did not restore stroke visibility');
}
e.sd_timeline_redo(multiStrokeErase);
if (e.sd_timeline_get_pos(multiStrokeErase) !== 3
    || isStrokeVisible(multiStrokeErase, 0) || isStrokeVisible(multiStrokeErase, 1)) {
    throw new Error('WASM erase redo did not reapply stroke erasure');
}

// Undoing an erase leaves old erasedAt values for redo. Empty gestures must not reuse them.
const eraseUndoEmpty = newEraseFixture();
if (!e.sd_erase_mark(eraseUndoEmpty, -1, 0, 11, 0, 0.1) || !e.sd_erase_flush(eraseUndoEmpty)) {
    throw new Error('WASM erase-undo empty fixture setup failed');
}
e.sd_timeline_undo(eraseUndoEmpty);
for (let i = 0; i < 2; i += 1) {
    if (e.sd_erase_mark(eraseUndoEmpty, 20, 0, 21, 0, 0.1)
        || e.sd_timeline_get_visible_pos(eraseUndoEmpty) !== 2
        || e.sd_erase_flush(eraseUndoEmpty)
        || e.sd_timeline_get_pos(eraseUndoEmpty) !== 2
        || e.sd_timeline_get_end(eraseUndoEmpty) !== 3
        || !e.sd_timeline_can_redo(eraseUndoEmpty)
        || ![0, 1].every((index) => isStrokeVisible(eraseUndoEmpty, index)
            && strokeTimeline(eraseUndoEmpty, index).erasedAt === 3)) {
        throw new Error('WASM empty erase after erase undo reapplied or discarded old erasure');
    }
}
e.sd_timeline_redo(eraseUndoEmpty);
if ([0, 1].some((index) => isStrokeVisible(eraseUndoEmpty, index))) {
    throw new Error('WASM empty erase after erase undo damaged redo');
}

const eraseUndoPartial = newEraseFixture();
if (!e.sd_erase_mark(eraseUndoPartial, -1, 0, 11, 0, 0.1) || !e.sd_erase_flush(eraseUndoPartial)) {
    throw new Error('WASM erase-undo partial fixture setup failed');
}
e.sd_timeline_undo(eraseUndoPartial);
if (!e.sd_erase_mark(eraseUndoPartial, -1, 0, 1, 0, 0.1)
    || isStrokeVisible(eraseUndoPartial, 0) || !isStrokeVisible(eraseUndoPartial, 1)
    || strokeTimeline(eraseUndoPartial, 1).erasedAt !== 3
    || !e.sd_timeline_can_redo(eraseUndoPartial)
    || !e.sd_erase_flush(eraseUndoPartial)
    || e.sd_erase_flush(eraseUndoPartial)
    || e.sd_timeline_get_pos(eraseUndoPartial) !== 3
    || e.sd_timeline_get_end(eraseUndoPartial) !== 3
    || isStrokeVisible(eraseUndoPartial, 0) || !isStrokeVisible(eraseUndoPartial, 1)) {
    throw new Error('WASM partial erase after erase undo reused untouched old erasure');
}
e.sd_timeline_undo(eraseUndoPartial);
if (![0, 1].every((index) => isStrokeVisible(eraseUndoPartial, index))) {
    throw new Error('WASM partial erase undo did not restore both strokes');
}
e.sd_timeline_redo(eraseUndoPartial);
if (isStrokeVisible(eraseUndoPartial, 0) || !isStrokeVisible(eraseUndoPartial, 1)) {
    throw new Error('WASM partial erase redo erased untouched stroke');
}

const delayedErase = newEraseFixture();
if (!e.sd_erase_mark(delayedErase, -1, 0, 11, 0, 0.1) || !e.sd_erase_flush(delayedErase)) {
    throw new Error('WASM delayed erase fixture setup failed');
}
e.sd_timeline_undo(delayedErase);
if (e.sd_erase_mark(delayedErase, 20, 0, 21, 0, 0.1)
    || e.sd_timeline_get_visible_pos(delayedErase) !== 2
    || !e.sd_timeline_can_redo(delayedErase)
    || !e.sd_erase_mark(delayedErase, -1, 0, 1, 0, 0.1)
    || e.sd_erase_mark(delayedErase, -1, 0, 1, 0, 0.1)
    || !e.sd_erase_mark(delayedErase, 9, 0, 11, 0, 0.1)
    || e.sd_timeline_get_pos(delayedErase) !== 2
    || ![0, 1].every((index) => strokeTimeline(delayedErase, index).erasedAt === 3
        && !isStrokeVisible(delayedErase, index))
    || !e.sd_erase_flush(delayedErase)
    || e.sd_timeline_get_pos(delayedErase) !== 3
    || e.sd_erase_flush(delayedErase)) {
    throw new Error('WASM delayed multi-hit erase did not commit exactly one operation');
}

// Cancellation preserves both a future Draw and a future Erase branch through the C ABI.
for (const redoErase of [false, true]) {
    const ctx = newEraseFixture();
    if (redoErase) {
        e.sd_erase_mark(ctx, -1, 0, 11, 0, 0.1);
        e.sd_erase_flush(ctx);
    }
    e.sd_timeline_undo(ctx);
    const pos = e.sd_timeline_get_pos(ctx);
    const end = e.sd_timeline_get_end(ctx);
    const length = e.sd_get_stroke_count(ctx) * e.sd_sizeof_stroke();
    const before = u8().slice(e.sd_get_strokes(ctx), e.sd_get_strokes(ctx) + length);
    if (!e.sd_erase_mark(ctx, -1, 0, 1, 0, 0.1) || isStrokeVisible(ctx, 0)
        || !e.sd_timeline_can_redo(ctx) || e.sd_timeline_get_visible_pos(ctx) !== pos
        || !e.sd_erase_cancel(ctx) || !isStrokeVisible(ctx, 0)
        || e.sd_erase_cancel(ctx) || e.sd_erase_flush(ctx)
        || e.sd_timeline_get_pos(ctx) !== pos || e.sd_timeline_get_end(ctx) !== end
        || !before.every((byte, i) => byte === u8()[e.sd_get_strokes(ctx) + i])) {
        throw new Error('WASM erase cancellation changed committed content or redo');
    }
    e.sd_timeline_redo(ctx);
    if (e.sd_timeline_get_pos(ctx) !== end || isStrokeVisible(ctx, 0) === redoErase) {
        throw new Error('WASM cancellation damaged redo behavior');
    }
}

const emptyErase = newEraseFixture();
e.sd_timeline_undo(emptyErase);
if (e.sd_erase_mark(emptyErase, 20, 0, 21, 0, 0.1) || e.sd_erase_flush(emptyErase)
    || e.sd_timeline_get_pos(emptyErase) !== 1 || e.sd_timeline_get_end(emptyErase) !== 2
    || !e.sd_timeline_can_redo(emptyErase) || strokeTimeline(emptyErase, 1).createdAt !== 2) {
    throw new Error('WASM empty erase after undo discarded the redo branch');
}
e.sd_timeline_redo(emptyErase);
if (!isStrokeVisible(emptyErase, 1)) throw new Error('WASM empty erase damaged redo stroke metadata');

const branchErase = newEraseFixture();
e.sd_timeline_undo(branchErase);
if (!e.sd_timeline_can_redo(branchErase)
    || !e.sd_erase_mark(branchErase, -1, 0, 1, 0, 0.1)) {
    throw new Error('WASM effective erase after undo setup failed');
}
if (strokeTimeline(branchErase, 0).erasedAt !== 0xFFFFFFFF
    || strokeTimeline(branchErase, 1).createdAt !== 2
    || !e.sd_timeline_can_redo(branchErase)
    || !e.sd_erase_flush(branchErase)
    || strokeTimeline(branchErase, 0).erasedAt !== 2
    || strokeTimeline(branchErase, 1).createdAt !== 0xFFFFFFFF
    || e.sd_timeline_get_pos(branchErase) !== 2 || e.sd_timeline_get_end(branchErase) !== 2
    || e.sd_timeline_can_redo(branchErase)) {
    throw new Error('WASM effective erase after undo retained the old redo branch');
}
e.sd_timeline_undo(branchErase);
if (!isStrokeVisible(branchErase, 0) || isStrokeVisible(branchErase, 1)) {
    throw new Error('WASM effective erase undo did not restore surviving history');
}
e.sd_timeline_redo(branchErase);
if (isStrokeVisible(branchErase, 0) || isStrokeVisible(branchErase, 1)) {
    throw new Error('WASM effective erase redo did not preserve branch metadata');
}

// Real WASM narrow-phase regressions. No fixture builds a spatial index.
// Dyadic tangencies distinguish exact contact from a one-f32-ULP-scale gap.
const capsuleCases = [
    { name: 'continuous midpoint crossing', points: [[0, 0, 0.003], [1, 0, 0.003]], movement: [0.5, -0.1, 0.5, 0.1], radius: 0.001, hit: true },
    { name: 'stationary midpoint', points: [[0, 0, 0.003], [1, 0, 0.003]], movement: [0.5, 0, 0.5, 0], radius: 0.001, hit: true },
    // Both projection breakpoints and all movement endpoints miss; only the
    // quadratic minimum inside the middle interval detects the crossing.
    { name: 'oblique crossing through all projection regions', points: [[0, 0, 0.003], [1, 0, 0.003]], movement: [0.375, -0.125, 0.625, 0.125], radius: 0.001, hit: true },
    { name: 'parallel gap', points: [[0, 0, 0.003], [1, 0, 0.003]], movement: [0.25, 0.005, 0.75, 0.005], radius: 0.001, hit: false },
    { name: 'parallel tangency', points: [[0, 0, 0.0625], [1, 0, 0.0625]], movement: [0.25, 0.125, 0.75, 0.125], radius: 0.0625, hit: true },
    { name: 'parallel just inside', points: [[0, 0, 0.0625], [1, 0, 0.0625]], movement: [0.25, 0.125 - 2 ** -20, 0.75, 0.125 - 2 ** -20], radius: 0.0625, hit: true },
    { name: 'parallel just outside', points: [[0, 0, 0.0625], [1, 0, 0.0625]], movement: [0.25, 0.125 + 2 ** -20, 0.75, 0.125 + 2 ** -20], radius: 0.0625, hit: false },
    { name: 'endpoint tangency', points: [[0, 0, 0.0625], [1, 0, 0.0625]], movement: [-0.125, 0, -0.125, 0], radius: 0.0625, hit: true },
    { name: 'endpoint gap', points: [[0, 0, 0.0625], [1, 0, 0.0625]], movement: [-0.125 - 2 ** -20, 0, -0.125 - 2 ** -20, 0], radius: 0.0625, hit: false },
    { name: 'overlapping AABBs but disjoint geometry', points: [[0, 0, 0.03125], [1, 1, 0.03125]], movement: [0.25, 0.75, 0.25, 0.75], radius: 0.03125, hit: false },
    { name: 'collinear overlap', points: [[0, 0, 0.0625], [1, 0, 0.0625]], movement: [0.25, 0, 0.75, 0], radius: 0.03125, hit: true },
    { name: 'short eraser movement reaches thin stroke', points: [[0, 0, 1e-7], [1, 0, 1e-7]], movement: [0.5, 2 ** -18, 0.5, 0], radius: 1e-7, hit: true },
    { name: 'single point moving hit', points: [[0, 0, 0.0625]], movement: [-1, 0.125, 1, 0.125], radius: 0.0625, hit: true },
    { name: 'single point stationary hit', points: [[0, 0, 0.0625]], movement: [0.125, 0, 0.125, 0], radius: 0.0625, hit: true },
    { name: 'single point miss', points: [[0, 0, 0.0625]], movement: [0.25, 0, 0.25, 0], radius: 0.0625, hit: false },
    { name: 'coincident equal radii', points: [[0, 0, 0.0625], [0, 0, 0.0625]], movement: [-1, 0.125, 1, 0.125], radius: 0.0625, hit: true },
    { name: 'coincident selects larger disk', points: [[0, 0, 0.03125], [0, 0, 0.125]], movement: [0, 0.125, 0, 0.125], radius: 0.03125, hit: true },
    { name: 'coincident larger disk miss', points: [[0, 0, 0.03125], [0, 0, 0.125]], movement: [0.25, 0, 0.25, 0], radius: 0.03125, hit: false },
    // The h=5, r0=1, r1=4 sweep has tangent normal (-0.6, 0.8).
    // (1, 2) is on that side, but the old projection geometry returns +0.4.
    { name: 'uneven common tangent visible to shader', points: [[0, 0, 1], [5, 0, 4]], movement: [1, 2, 1, 2], radius: 0.125, hit: true },
    { name: 'uneven side eraser tangency', points: [[0, 0, 1], [5, 0, 4]], movement: [0.25, 3, 0.25, 3], radius: 1.25, hit: true },
    { name: 'uneven side just inside', points: [[0, 0, 1], [5, 0, 4]], movement: [0.25, 3 - 2 ** -20, 0.25, 3 - 2 ** -20], radius: 1.25, hit: true },
    { name: 'uneven side just outside', points: [[0, 0, 1], [5, 0, 4]], movement: [0.25, 3 + 2 ** -20, 0.25, 3 + 2 ** -20], radius: 1.25, hit: false },
    { name: 'uneven moving crossing', points: [[0, 0, 1], [5, 0, 4]], movement: [1, -3, 1, 3], radius: 0.125, hit: true },
    { name: 'uneven thin side gap rejects maximum radius', points: [[0, 0, 1], [5, 0, 4]], movement: [0, 2, 0, 2], radius: 0.125, hit: false },
    { name: 'uneven exposed start arc', points: [[0, 0, 1], [5, 0, 4]], movement: [-1.125, 0, -1.125, 0], radius: 0.125, hit: true },
    { name: 'uneven exposed end arc', points: [[0, 0, 1], [5, 0, 4]], movement: [9.125, 0, 9.125, 0], radius: 0.125, hit: true },
    { name: 'containment at radius delta equals length', points: [[0, 0, 1], [1, 0, 2]], movement: [1, 2.125, 1, 2.125], radius: 0.125, hit: true },
    { name: 'strict containment', points: [[0, 0, 1], [1, 0, 3]], movement: [1, 3.125, 1, 3.125], radius: 0.125, hit: true },
    { name: 'contained disk gap', points: [[0, 0, 1], [1, 0, 3]], movement: [1, 3.25, 1, 3.25], radius: 0.125, hit: false },
    { name: 'short uneven segment selects larger endpoint', points: [[0, 0, 1e-7], [5e-7, 0, 2e-7]], movement: [5e-7, 0, 5e-7, 0], radius: 1e-8, hit: true },
    { name: 'short uneven segment omits smaller endpoint', points: [[0, 0, 1e-7], [5e-7, 0, 2e-7]], movement: [0, 0, 0, 0], radius: 1e-8, hit: false },
    { name: 'short equal segment selects first endpoint', points: [[0, 0, 1e-7], [5e-7, 0, 1e-7]], movement: [0, 0, 0, 0], radius: 1e-8, hit: true, reverseStroke: false },
    { name: 'short equal segment omits second endpoint', points: [[0, 0, 1e-7], [5e-7, 0, 1e-7]], movement: [5e-7, 0, 5e-7, 0], radius: 1e-8, hit: false, reverseStroke: false },
    { name: 'threshold selects first endpoint', points: [[0, 0, 1e-7], [1e-6, 0, 1e-7]], movement: [1e-6, 0, 1e-6, 0], radius: 1e-8, hit: false, reverseStroke: false },
    { name: 'above threshold remains a sweep', points: [[0, 0, 1e-7], [2e-6, 0, 1e-7]], movement: [1e-6, 0, 1e-6, 0], radius: 1e-8, hit: true },
    { name: 'only a later pair hits', points: [[0, 0, 0.003], [1, 0, 0.003], [2, 0, 0.003]], movement: [1.5, -0.1, 1.5, 0.1], radius: 0.001, hit: true },
    { name: 'empty stroke', points: [], movement: [0, 0, 0, 0], radius: 0.125, hit: false },
];
let capsuleChecks = 0;
for (const fixture of capsuleCases) {
    for (const reverseStroke of fixture.reverseStroke === false ? [false] : [false, true]) {
        for (const reverseMovement of [false, true]) {
            for (const rotate of [false, true]) {
                const transform = (x, y) => rotate ? [-y, x] : [x, y];
                const points = fixture.points.map(([x, y, r]) => [...transform(x, y), r]);
                if (reverseStroke) points.reverse();
                const start = transform(...fixture.movement.slice(0, 2));
                const end = transform(...fixture.movement.slice(2));
                const movement = reverseMovement ? [...end, ...start] : [...start, ...end];
                const ctx = e.sd_new_strokecontext();
                try {
                    e.sd_clear_strokecontext(drawing);
                    e.sd_create_stroke(drawing);
                    for (const point of points) e.sd_add_point(drawing, ...point);
                    e.sd_concat_strokecontext(ctx, drawing);
                    if (e.sd_get_point_count(ctx) !== points.length || e.sd_spatial_get_indexed_stroke_count(ctx) !== 0) {
                        throw new Error(`bad collision fixture: ${fixture.name}`);
                    }
                    const actual = Boolean(e.sd_erase_mark(ctx, ...movement, fixture.radius));
                    if (actual !== fixture.hit) {
                        throw new Error(`WASM collision ${fixture.name} (reverseStroke=${reverseStroke}, reverseMovement=${reverseMovement}, rotate=${rotate}): expected ${fixture.hit}, got ${actual}`);
                    }
                    if (actual && isStrokeVisible(ctx, 0)) throw new Error('collision failed to mark stroke erased');
                    capsuleChecks += 1;
                } finally {
                    e.sd_delete_strokecontext(ctx);
                }
            }
        }
    }
}

for (const ctx of eraseContexts) e.sd_delete_strokecontext(ctx);
e.free(lenPtr); e.free(pointPtr); e.free(strokePtr);
e.sd_delete_strokecontext(spatialDrawing); e.sd_delete_strokecontext(spatial);
e.sd_delete_strokecontext(restored); e.sd_delete_strokecontext(drawing); e.sd_delete_strokecontext(context);
console.log(`${mode} WASM codec and erasure smoke passed (${capsuleChecks} capsule checks)`);
