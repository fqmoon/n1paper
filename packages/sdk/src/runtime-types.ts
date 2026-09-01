// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { N1PaperCoreExports, N1PaperCoreModule } from './n1paper-core.js';

type StripLeadingUnderscoreKeys<Exports> = {
    [Key in keyof Exports as Key extends `_${infer Name}` ? Name : never]: Exports[Key];
};

/** SDK C ABI exports after the Runtime removes Emscripten's leading underscore. */
export type N1PaperRuntimeSdkExports = StripLeadingUnderscoreKeys<N1PaperCoreExports>;

/** Runtime shape exposed to the SDK by its Emscripten Module proxy. */
export type N1PaperRuntimeExports =
    & N1PaperRuntimeSdkExports
    & StripLeadingUnderscoreKeys<Pick<N1PaperCoreModule, '_malloc' | '_free'>>
    & Pick<N1PaperCoreModule, 'HEAPU8'>;

/** @deprecated Use N1PaperRuntimeExports. */
export type WasmExports = N1PaperRuntimeExports;

export interface WasmModule {
    instance: {
        exports: N1PaperRuntimeExports;
    };
}
