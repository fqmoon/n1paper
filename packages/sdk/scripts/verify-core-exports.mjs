// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { readFile } from 'node:fs/promises';

const mode = process.argv[2];
if (!['debug', 'release'].includes(mode)) {
  throw new Error('Usage: node scripts/verify-core-exports.mjs <debug|release>');
}

const coreTypes = await readFile(new URL('../src/n1paper-core.ts', import.meta.url), 'utf8');
const glue = await readFile(new URL(`../wasm/build/${mode}/n1paper-core.js`, import.meta.url), 'utf8');

const names = (source, expression) => new Set([...source.matchAll(expression)].map((match) => match[1]));
const interfaceBody = (source, name) => {
  const match = source.match(new RegExp(`export interface ${name}(?: extends [^{]+)? \\{([\\s\\S]*?)\\n\\}`));
  if (!match) throw new Error(`Unable to find ${name} in n1paper-core.ts`);
  return match[1];
};
const coreExportNames = names(interfaceBody(coreTypes, 'N1PaperCoreExports'), /^\s+([A-Za-z_$][\w$]*)\s*\(/gm);
const moduleMemberNames = names(interfaceBody(coreTypes, 'N1PaperCoreModule'), /^\s+([A-Za-z_$][\w$]*)\s*(?:\(|:)/gm);
const declared = new Set([...coreExportNames, ...moduleMemberNames]);
const exported = names(glue, /Module\[['"](_sd_[a-z0-9_]+|_malloc|_free|HEAPU8|UTF8ToString)['"]\]/g);
const difference = (left, right) => [...left].filter((name) => !right.has(name));
const missingFromGlue = difference(declared, exported);
const missingFromTypes = difference(exported, declared);

if (missingFromGlue.length || missingFromTypes.length) {
  throw new Error(
    `Core type/glue export mismatch; missing from glue: ${missingFromGlue.join(', ') || 'none'}; missing from types: ${missingFromTypes.join(', ') || 'none'}`,
  );
}
