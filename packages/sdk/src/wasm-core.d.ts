// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

declare module '#n1paper-core' {
  export default function createWasmModule(
    options?: import('./n1paper-core.js').N1PaperCoreModuleOptions,
  ): Promise<import('./n1paper-core.js').N1PaperCoreModule>;
}
