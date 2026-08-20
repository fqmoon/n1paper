// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

const wasmModes = new Set(['debug', 'release']);

export default defineConfig(({ mode }) => {
  if (!wasmModes.has(mode)) {
    throw new Error(`Unsupported SDK WASM build mode: ${mode}`);
  }

  const wasmCore = fileURLToPath(new URL(`./wasm/build/${mode}/n1paper.js`, import.meta.url));
  const bundledWasmUrl = /new URL\((['"])n1paper\.wasm\1,\s*import\.meta\.url\)\.toString\(\)/;

  return {
    publicDir: false,
    plugins: [{
      name: 'keep-n1paper-wasm-external',
      transform(code, id) {
        if (id !== wasmCore) return null;
        if (!bundledWasmUrl.test(code)) {
          throw new Error(`Unable to preserve external WASM URL in ${wasmCore}`);
        }
        return { code: code.replace(bundledWasmUrl, "'n1paper.wasm'"), map: null };
      },
    }],
    resolve: {
      alias: {
        '@n1paper/wasm-core': wasmCore,
      },
    },
    build: {
      minify: mode === 'release',
      sourcemap: mode === 'debug',
      lib: {
        entry: 'src/index.js',
        formats: ['es'],
        fileName: 'n1paper',
      },
    },
  };
});
