// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#pragma once

#include <stddef.h>
#include <stdint.h>
#include "uthash/utarray.h"

typedef struct StrokePoint
{
    float x, y;
    float width; // 宽度（类似半径）
    uint32_t color;
    float pressure;
    float tilt;
    float ori;
    uint64_t time;
    float view_speed; // viewport-width / second, supplied by the App
} StrokePoint;

_Static_assert(offsetof(StrokePoint, width) == 8, "StrokePoint width offset must be 8");
_Static_assert(offsetof(StrokePoint, color) == 12, "StrokePoint color offset must be 12");
_Static_assert(offsetof(StrokePoint, pressure) == 16, "StrokePoint pressure offset must be 16");
_Static_assert(offsetof(StrokePoint, tilt) == 20, "StrokePoint tilt offset must be 20");
_Static_assert(offsetof(StrokePoint, ori) == 24, "StrokePoint ori offset must be 24");
_Static_assert(offsetof(StrokePoint, time) == 32, "StrokePoint time offset must be 32");
_Static_assert(offsetof(StrokePoint, view_speed) == 40, "StrokePoint view_speed offset must be 40");
_Static_assert(sizeof(StrokePoint) == 48, "StrokePoint size must be 48");

extern const UT_icd strokepoint_icd;