// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { playwright } from '@vitest/browser-playwright';
import { preview } from '@vitest/browser-preview';

// Selects the browser provider through environment variables so one config
// works across platforms and workflows:
//
// - N1PAPER_BROWSER_PROVIDER=playwright (default)
//     - N1PAPER_PW_ENDPOINT set  -> connect to an external Playwright browser
//                                   server (e.g. Windows Chrome from WSL)
//     - otherwise                -> launch local Google Chrome through
//                                   Playwright. Chrome must be installed.
// - N1PAPER_BROWSER_PROVIDER=preview
//     -> Vitest preview provider: open the printed runner URL in a browser
//        yourself. No Node-side automation.
export function browserProvider() {
  const name = process.env.N1PAPER_BROWSER_PROVIDER ?? 'playwright';

  if (name === 'preview') {
    return preview();
  }
  if (name !== 'playwright') {
    throw new Error(`Unknown N1PAPER_BROWSER_PROVIDER "${name}". Use "playwright" or "preview".`);
  }

  const endpoint = process.env.N1PAPER_PW_ENDPOINT;
  if (endpoint) {
    return playwright({ connectOptions: { wsEndpoint: endpoint } });
  }
  return playwright({
    launchOptions: {
      headless: true,
      channel: 'chrome',
      args: ['--enable-unsafe-webgpu'],
    },
  });
}
