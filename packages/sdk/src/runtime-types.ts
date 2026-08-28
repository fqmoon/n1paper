// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Runtime shape exposed by the Emscripten-generated WASM module. */
export interface WasmExports {
    HEAPU8: Uint8Array;
    [name: string]: any;
}

export interface WasmModule {
    instance: {
        exports: WasmExports;
    };
}
