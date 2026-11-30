// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Dev server configuration used only while capturing assets. It keeps the App's
// own config and widens the file-system allow list so the page-side modules in
// tools/readme-assets/ can be served through /@fs/.

import { mergeConfig } from 'vite';
import appConfig from '../../packages/app/vite.config.ts';

const repoRoot = new URL('../../', import.meta.url).pathname;

export default mergeConfig(appConfig, {
    root: new URL('../../packages/app/', import.meta.url).pathname,
    server: {
        port: 5174,
        strictPort: true,
        fs: { allow: [repoRoot] },
    },
});
