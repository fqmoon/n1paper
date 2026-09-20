// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { readFile } from 'node:fs/promises';
import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

const wasmModes = new Set(['debug', 'release']);

const shaderApiDocumentation = {
  name: 'shader-api-documentation',
  async generateBundle() {
    for (const version of [4]) {
      this.emitFile({
        type: 'asset',
        fileName: `shader-api-v${version}.md`,
        source: await readFile(new URL(`./src/shader-api-v${version}.md`, import.meta.url)),
      });
    }
  },
};

export default defineConfig(({ mode }) => {
  if (!wasmModes.has(mode)) {
    throw new Error(`Unsupported SDK WASM build mode: ${mode}`);
  }

  const wasmCore = fileURLToPath(new URL(`./wasm/build/${mode}/n1paper-core.js`, import.meta.url));

  return {
    plugins: [shaderApiDocumentation],
    publicDir: false,
    resolve: {
      alias: {
        '#n1paper-core': wasmCore,
      },
    },
    build: {
      minify: mode === 'release',
      sourcemap: mode === 'debug',
      lib: {
        entry: 'src/index.ts',
        formats: ['es'],
        fileName: 'n1paper',
      },
    },
  };
});
