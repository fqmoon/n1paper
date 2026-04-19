#pragma once
#include "uthash/utarray.h"
#include "cglm/cglm.h"
#include <stdint.h>
#include <stdbool.h>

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

typedef struct Stroke
{
    UT_array points;
    vec2 aabb[2];
} Stroke;

void Stroke_init(Stroke *stroke);
void Stroke_destroy(Stroke *stroke);
void Stroke_copy(Stroke *dst, const Stroke *src);

void Stroke_add_point(Stroke *stroke, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time);

const vec2 *Stroke_get_aabb(const Stroke *stroke);

void stroke_utarray_init(void *elt);
void stroke_utarray_dtor(void *elt);
void stroke_utarray_copy(void *dst, const void *src);
