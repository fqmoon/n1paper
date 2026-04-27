#pragma once
#include "stroke_point.h"
#include "uthash/utarray.h"
#include "cglm/cglm.h"
#include <stdint.h>
#include <stdbool.h>

typedef struct Stroke
{
    uint32_t point_idx;
    uint32_t point_count;
    vec2 aabb[2];
} Stroke;

extern const UT_icd stroke_icd;

void Stroke_init(Stroke *stroke);
void Stroke_destroy(Stroke *stroke);
void Stroke_copy(Stroke *dst, const Stroke *src);

void Stroke_add_point(Stroke *stroke, float x, float y, float width);

uint32_t Stroke_get_point_idx(const Stroke *stroke);
uint32_t Stroke_get_point_count(const Stroke *stroke);
const vec2 *Stroke_get_aabb(const Stroke *stroke);

void stroke_utarray_init(void *elt);
void stroke_utarray_dtor(void *elt);
void stroke_utarray_copy(void *dst, const void *src);
