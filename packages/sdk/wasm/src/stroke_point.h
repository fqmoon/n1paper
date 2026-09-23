// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#pragma once

#include <stddef.h>
#include <stdint.h>
#include "uthash/utarray.h"

typedef struct StrokePoint
{
    float x, y;
    float radius;
} StrokePoint;

_Static_assert(offsetof(StrokePoint, radius) == 8, "StrokePoint radius offset must be 8");
_Static_assert(sizeof(StrokePoint) == 12, "StrokePoint size must be 12");

extern const UT_icd strokepoint_icd;