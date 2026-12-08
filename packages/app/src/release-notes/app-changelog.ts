// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import CHANGELOG_SOURCE from '../../CHANGELOG.md?raw';

import { parseLatestRelease, type Release } from './changelog';

/**
 * The release the panel shows. It travels inside the bundle, exactly as the
 * version constants do: the build that is running is the only build whose
 * notes it can talk about, and it must read the same offline.
 */
export const latestRelease: Release | null = parseLatestRelease(CHANGELOG_SOURCE);
