// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#pragma once

#include <stdbool.h>
#include <stdint.h>

struct StrokeContext;

#define SD_SPATIAL_INVALID_NODE UINT32_MAX
#define SD_SPATIAL_SEGMENT_LEAF_SIZE 16u
#define SD_SPATIAL_STROKE_LEAF_SIZE 4u

typedef struct
{
    uint32_t stroke_index;
    uint32_t first_point_index;
} SdSegment;

/*
 * The 48-byte layout intentionally matches a WGSL storage struct with a
 * vec4f bounds, f32 max_radius, four u32 fields, and tail padding.
 */
typedef struct
{
    float min_x;
    float min_y;
    float max_x;
    float max_y;
    float max_radius;
    uint32_t left;
    uint32_t right;
    uint32_t begin;
    uint32_t count;
    uint32_t _padding[3];
} SdBvhNode;

typedef struct
{
    SdSegment *segments;
    uint32_t segment_count;
    uint32_t segment_capacity;

    SdBvhNode *segment_bvh_nodes;
    uint32_t segment_bvh_node_count;
    uint32_t segment_bvh_node_capacity;

    SdBvhNode *stroke_bvh_nodes;
    uint32_t stroke_bvh_node_count;
    uint32_t stroke_bvh_node_capacity;

    uint32_t *stroke_leaf_indices;
    uint32_t stroke_leaf_index_count;
    uint32_t stroke_leaf_index_capacity;

    uint32_t *stroke_segment_roots;
    uint32_t stroke_segment_root_count;
    uint32_t stroke_segment_root_capacity;

    uint32_t stroke_bvh_root;
    /* Complete history prefix represented by the current BVH. */
    uint32_t indexed_stroke_count;
    uint32_t generation;
    bool available;

    /* Internal test hook for the optional-index failure path. */
    bool force_allocation_failure;
} SpatialIndex;

void SpatialIndex_init(SpatialIndex *index);
void SpatialIndex_deinit(SpatialIndex *index);
void SpatialIndex_clear(SpatialIndex *index);
void SpatialIndex_invalidate(SpatialIndex *index);
bool SpatialIndex_rebuild(SpatialIndex *index, const struct StrokeContext *ctx);
