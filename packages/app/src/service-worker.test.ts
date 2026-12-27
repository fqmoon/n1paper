// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { afterEach, expect, test, vi } from 'vitest';

import { registerServiceWorker } from './service-worker';

afterEach(() => {
    vi.restoreAllMocks();
});

// The build-time checks pin that a production bundle registers the worker; this
// pins the other half: dev, HMR and browser tests must not register anything.
test('does not register a service worker outside production builds', () => {
    const register = vi.fn();
    vi.spyOn(navigator, 'serviceWorker', 'get').mockReturnValue({ register } as unknown as ServiceWorkerContainer);

    registerServiceWorker();

    expect(register).not.toHaveBeenCalled();
});
