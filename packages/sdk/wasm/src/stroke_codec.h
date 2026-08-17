// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#pragma once

#include "sd.h"

int32_t stroke_codec_measure_points(const StrokeContext *ctx, uint32_t *out_byte_length);
int32_t stroke_codec_measure_strokes(const StrokeContext *ctx, uint32_t *out_byte_length);
int32_t stroke_codec_encode(const StrokeContext *ctx, uint8_t *points_data, uint32_t points_capacity,
                            uint8_t *strokes_data, uint32_t strokes_capacity);
int32_t stroke_codec_decode(StrokeContext *dst, uint32_t timeline_pos, uint32_t timeline_end,
                            const uint8_t *points_data, uint32_t points_byte_length, uint32_t points_count,
                            uint32_t points_stride, const uint8_t *strokes_data, uint32_t strokes_byte_length,
                            uint32_t strokes_count, uint32_t strokes_stride);
