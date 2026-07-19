// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#pragma once

#include <stdint.h>
#include "uthash/utarray.h"

typedef struct StrokePoint
{
    float x, y, z;
    float width; // 宽度（类似半径）
    uint32_t color;
    float pressure;
    float tilt;
    float ori;
    uint64_t time;
} StrokePoint;

extern const UT_icd strokepoint_icd;