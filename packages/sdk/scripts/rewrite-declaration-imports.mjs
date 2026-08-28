// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const declarationImport = /((?:from\s+|import\s*\()\s*['"][^'"]+)\.ts(['"])/g;

async function rewriteDeclarations(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await rewriteDeclarations(path);
    } else if (entry.isFile() && path.endsWith('.d.ts')) {
      const source = await readFile(path, 'utf8');
      const rewritten = source.replace(declarationImport, '$1.js$2');
      if (rewritten !== source) await writeFile(path, rewritten);
    }
  }
}

await rewriteDeclarations(fileURLToPath(new URL('../dist', import.meta.url)));
