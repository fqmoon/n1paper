// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export type LayerId = string;

export function createLayerId(): LayerId {
    return crypto.randomUUID();
}

export function isLayerId(value: unknown): value is LayerId {
    return typeof value === 'string' && value.trim() !== '' && value.length <= 128;
}
