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
    const { createdAt, erasedAt } = strokeTimeline(ctx, index);
    const pos = e.sd_timeline_get_visible_pos(ctx);
    return createdAt <= pos && erasedAt > pos;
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
    || e.sd_timeline_get_visible_pos(multiStrokeErase) !== 3
    || ![0, 1].every((i) => strokeTimeline(multiStrokeErase, i).erasedAt === 3)) {
    throw new Error('WASM erase gesture did not mark both strokes at one timeline position');
}
// SDK eraser cancel also routes through this flush; that route is covered by SDK tests.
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
if (strokeTimeline(branchErase, 0).erasedAt !== 2
    || strokeTimeline(branchErase, 1).createdAt !== 0xFFFFFFFF
    || !e.sd_erase_flush(branchErase)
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

for (const ctx of eraseContexts) e.sd_delete_strokecontext(ctx);
e.free(lenPtr); e.free(pointPtr); e.free(strokePtr);
e.sd_delete_strokecontext(spatialDrawing); e.sd_delete_strokecontext(spatial);
e.sd_delete_strokecontext(restored); e.sd_delete_strokecontext(drawing); e.sd_delete_strokecontext(context);
console.log(`${mode} WASM codec and erasure smoke passed`);
