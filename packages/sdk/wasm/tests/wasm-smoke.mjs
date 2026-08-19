// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import fs from 'node:fs';

const packageJson = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const wasmBytes = fs.readFileSync(new URL('../build/wasm_core.wasm', import.meta.url));
let instance;
const imports = {
    env: {
        exit: () => { }, abort: (m) => { throw new Error(`WASM abort: ${m}`); },
        __assert_fail: () => { throw new Error('WASM assertion failed'); },
        emscripten_memcpy_big: (d, s, n) => { new Uint8Array(instance.exports.memory.buffer).copyWithin(d, s, s + n); return d; },
        emscripten_resize_heap: () => 0, setTempRet0: () => { },
    }, wasi_snapshot_preview1: { fd_close: () => 0, fd_write: () => 0, fd_seek: () => 0 }
};
({ instance } = await WebAssembly.instantiate(wasmBytes, imports));
const e = instance.exports;
const u8 = () => new Uint8Array(e.memory.buffer);
const u32 = () => new Uint32Array(e.memory.buffer);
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
e.sd_create_stroke(drawing);
e.sd_add_point(drawing, 1, 2, 0, 0.5, 0xff00ffff, 0.7, 0.1, 0.2, 123);
e.sd_concat_strokecontext(context, drawing);
if (e.sd_stroke_measure_points(context, lenPtr) !== 0 || u32()[lenPtr / 4] !== 40) throw new Error('bad PNTS measure');
if (e.sd_stroke_measure_strokes(context, lenPtr) !== 0 || u32()[lenPtr / 4] !== 16) throw new Error('bad STRK measure');
const pointPtr = e.malloc(40), strokePtr = e.malloc(16);
if (e.sd_stroke_encode(context, pointPtr, 39, strokePtr, 16) !== 3) throw new Error('capacity check failed');
if (e.sd_stroke_encode(context, pointPtr, 40, strokePtr, 16) !== 0) throw new Error('WASM Stroke encode failed');
const restored = e.sd_new_strokecontext();
if (e.sd_stroke_decode(restored, 1, 1, pointPtr, 40, 1, 40, strokePtr, 16, 1, 16) !== 0
    || e.sd_timeline_get_pos(restored) !== 1 || e.sd_timeline_get_end(restored) !== 1
    || e.sd_get_point_count(restored) !== 1 || e.sd_get_stroke_count(restored) !== 1) throw new Error('WASM Stroke decode failed');
const bad = new Uint8Array(u8().buffer, strokePtr, 16); bad[0] = 2;
if (e.sd_stroke_decode(restored, 1, 1, pointPtr, 40, 1, 40, strokePtr, 16, 1, 16) !== 4) throw new Error('range validation failed');
e.free(lenPtr); e.free(pointPtr); e.free(strokePtr);
e.sd_delete_strokecontext(restored); e.sd_delete_strokecontext(drawing); e.sd_delete_strokecontext(context);
console.log('WASM Stroke codec smoke passed');
