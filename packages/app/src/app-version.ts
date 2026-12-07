// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The App's own version. It comes from the App manifest and is independent of
// the SDK's: the help surfaces name both, so a report never has to guess which
// pair of builds it is about. `N1Paper.version` covers the SDK half.

import { version } from '../package.json';

export const APP_VERSION: string = version;
