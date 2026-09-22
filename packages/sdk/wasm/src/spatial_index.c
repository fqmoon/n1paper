// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#include "spatial_index.h"
#include "stroke.h"
#include "stroke_context.h"
#include "stroke_point.h"
#include <limits.h>
#include <math.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>

typedef struct
{
    uint32_t stroke_index;
    SdBvhNode bounds;
} StrokeBuildItem;

_Static_assert(sizeof(SdSegment) == 8, "SdSegment layout changed");
_Static_assert(sizeof(SdBvhNode) == 48, "SdBvhNode must match WGSL storage stride");

static void release_data(SpatialIndex *index)
{
    free(index->segments);
    free(index->segment_bvh_nodes);
    free(index->stroke_bvh_nodes);
    free(index->stroke_leaf_indices);
    free(index->stroke_segment_roots);
    index->segments = NULL;
    index->segment_bvh_nodes = NULL;
    index->stroke_bvh_nodes = NULL;
    index->stroke_leaf_indices = NULL;
    index->stroke_segment_roots = NULL;
    index->segment_count = 0;
    index->segment_capacity = 0;
    index->segment_bvh_node_count = 0;
    index->segment_bvh_node_capacity = 0;
    index->stroke_bvh_node_count = 0;
    index->stroke_bvh_node_capacity = 0;
    index->stroke_leaf_index_count = 0;
    index->stroke_leaf_index_capacity = 0;
    index->stroke_segment_root_count = 0;
    index->stroke_segment_root_capacity = 0;
    index->stroke_bvh_root = SD_SPATIAL_INVALID_NODE;
}

void SpatialIndex_init(SpatialIndex *index)
{
    if (!index)
        return;
    memset(index, 0, sizeof(*index));
    index->stroke_bvh_root = SD_SPATIAL_INVALID_NODE;
    index->available = true;
}

void SpatialIndex_deinit(SpatialIndex *index)
{
    if (!index)
        return;
    release_data(index);
    index->available = false;
}

void SpatialIndex_clear(SpatialIndex *index)
{
    if (!index)
        return;
    release_data(index);
    index->available = true;
    index->generation++;
}

void SpatialIndex_invalidate(SpatialIndex *index)
{
    if (!index)
        return;
    if (index->available || index->segment_count || index->stroke_bvh_node_count)
    {
        release_data(index);
        index->generation++;
    }
    index->available = false;
}

static bool reserve_array(SpatialIndex *index, void **data, uint32_t *capacity, uint32_t needed, size_t element_size)
{
    if (needed <= *capacity)
        return true;
    if (index->force_allocation_failure || element_size == 0 || needed > SIZE_MAX / element_size)
        return false;

    uint32_t next_capacity = *capacity ? *capacity : 8u;
    while (next_capacity < needed)
    {
        if (next_capacity > UINT32_MAX / 2u)
        {
            next_capacity = needed;
            break;
        }
        next_capacity *= 2u;
    }
    if (next_capacity > SIZE_MAX / element_size)
        return false;

    void *next = realloc(*data, (size_t)next_capacity * element_size);
    if (!next)
        return false;
    *data = next;
    *capacity = next_capacity;
    return true;
}

static bool append_segment(SpatialIndex *index, SdSegment segment)
{
    if (!reserve_array(index, (void **)&index->segments, &index->segment_capacity,
            index->segment_count + 1u, sizeof(*index->segments)))
        return false;
    index->segments[index->segment_count++] = segment;
    return true;
}

static bool append_node(SpatialIndex *index, SdBvhNode **nodes, uint32_t *count, uint32_t *capacity, uint32_t *out_index)
{
    if (!reserve_array(index, (void **)nodes, capacity, *count + 1u, sizeof(**nodes)))
        return false;
    *out_index = (*count)++;
    memset(&(*nodes)[*out_index], 0, sizeof(**nodes));
    (*nodes)[*out_index].left = SD_SPATIAL_INVALID_NODE;
    (*nodes)[*out_index].right = SD_SPATIAL_INVALID_NODE;
    return true;
}

static bool append_stroke_leaf_index(SpatialIndex *index, uint32_t stroke_index)
{
    if (!reserve_array(index, (void **)&index->stroke_leaf_indices, &index->stroke_leaf_index_capacity,
            index->stroke_leaf_index_count + 1u, sizeof(*index->stroke_leaf_indices)))
        return false;
    index->stroke_leaf_indices[index->stroke_leaf_index_count++] = stroke_index;
    return true;
}

static float safe_radius(float radius)
{
    return isfinite(radius) && radius > 0.0f ? radius : 0.0f;
}

static void node_from_segment(const StrokeContext *ctx, const SdSegment *segment, SdBvhNode *node)
{
    const StrokePoint *first = StrokeContext_get_point_at(ctx, segment->first_point_index);
    const StrokePoint *second = StrokeContext_get_point_at(ctx, segment->first_point_index + 1u);
    node->min_x = fminf(first->x, second->x);
    node->min_y = fminf(first->y, second->y);
    node->max_x = fmaxf(first->x, second->x);
    node->max_y = fmaxf(first->y, second->y);
    node->max_reference_radius = fmaxf(safe_radius(first->reference_radius), safe_radius(second->reference_radius));
}

static void merge_nodes(SdBvhNode *parent, const SdBvhNode *left, const SdBvhNode *right)
{
    parent->min_x = fminf(left->min_x, right->min_x);
    parent->min_y = fminf(left->min_y, right->min_y);
    parent->max_x = fmaxf(left->max_x, right->max_x);
    parent->max_y = fmaxf(left->max_y, right->max_y);
    parent->max_reference_radius = fmaxf(left->max_reference_radius, right->max_reference_radius);
}

static bool build_segment_node(SpatialIndex *index, const StrokeContext *ctx, uint32_t begin, uint32_t count, uint32_t *out_root)
{
    uint32_t node_index;
    if (!append_node(index, &index->segment_bvh_nodes, &index->segment_bvh_node_count,
            &index->segment_bvh_node_capacity, &node_index))
        return false;

    SdBvhNode *node = &index->segment_bvh_nodes[node_index];
    if (count <= SD_SPATIAL_SEGMENT_LEAF_SIZE)
    {
        node->begin = begin;
        node->count = count;
        node_from_segment(ctx, &index->segments[begin], node);
        for (uint32_t i = 1; i < count; i++)
        {
            SdBvhNode segment_node = {0};
            node_from_segment(ctx, &index->segments[begin + i], &segment_node);
            merge_nodes(node, node, &segment_node);
        }
        *out_root = node_index;
        return true;
    }

    const uint32_t left_count = count / 2u;
    const uint32_t right_count = count - left_count;
    uint32_t left, right;
    if (!build_segment_node(index, ctx, begin, left_count, &left)
        || !build_segment_node(index, ctx, begin + left_count, right_count, &right))
        return false;

    node = &index->segment_bvh_nodes[node_index];
    node->left = left;
    node->right = right;
    merge_nodes(node, &index->segment_bvh_nodes[left], &index->segment_bvh_nodes[right]);
    *out_root = node_index;
    return true;
}

static float item_center(const StrokeBuildItem *item, uint32_t axis)
{
    return axis == 0u
        ? (item->bounds.min_x + item->bounds.max_x) * 0.5f
        : (item->bounds.min_y + item->bounds.max_y) * 0.5f;
}

static uint32_t split_axis(const StrokeBuildItem *items, uint32_t begin, uint32_t count)
{
    float min_x = item_center(&items[begin], 0u), max_x = min_x;
    float min_y = item_center(&items[begin], 1u), max_y = min_y;
    for (uint32_t i = 1; i < count; i++)
    {
        const float center_x = item_center(&items[begin + i], 0u);
        const float center_y = item_center(&items[begin + i], 1u);
        min_x = fminf(min_x, center_x);
        max_x = fmaxf(max_x, center_x);
        min_y = fminf(min_y, center_y);
        max_y = fmaxf(max_y, center_y);
    }
    return max_x - min_x >= max_y - min_y ? 0u : 1u;
}

static void sort_items_by_axis(StrokeBuildItem *items, int32_t low, int32_t high, uint32_t axis)
{
    while (low < high)
    {
        int32_t i = low, j = high;
        const float pivot = item_center(&items[low + (high - low) / 2], axis);
        while (i <= j)
        {
            while (item_center(&items[i], axis) < pivot)
                i++;
            while (item_center(&items[j], axis) > pivot)
                j--;
            if (i <= j)
            {
                StrokeBuildItem tmp = items[i];
                items[i] = items[j];
                items[j] = tmp;
                i++;
                j--;
            }
        }
        if (j - low < high - i)
        {
            if (low < j)
                sort_items_by_axis(items, low, j, axis);
            low = i;
        }
        else
        {
            if (i < high)
                sort_items_by_axis(items, i, high, axis);
            high = j;
        }
    }
}

static bool build_stroke_node(SpatialIndex *index, StrokeBuildItem *items, uint32_t begin, uint32_t count, uint32_t *out_root)
{
    uint32_t node_index;
    if (!append_node(index, &index->stroke_bvh_nodes, &index->stroke_bvh_node_count,
            &index->stroke_bvh_node_capacity, &node_index))
        return false;

    SdBvhNode *node = &index->stroke_bvh_nodes[node_index];
    if (count <= SD_SPATIAL_STROKE_LEAF_SIZE)
    {
        node->begin = index->stroke_leaf_index_count;
        node->count = count;
        node->min_x = items[begin].bounds.min_x;
        node->min_y = items[begin].bounds.min_y;
        node->max_x = items[begin].bounds.max_x;
        node->max_y = items[begin].bounds.max_y;
        node->max_reference_radius = items[begin].bounds.max_reference_radius;
        for (uint32_t i = 0; i < count; i++)
        {
            if (!append_stroke_leaf_index(index, items[begin + i].stroke_index))
                return false;
            if (i > 0)
                merge_nodes(node, node, &items[begin + i].bounds);
        }
        *out_root = node_index;
        return true;
    }

    const uint32_t axis = split_axis(items, begin, count);
    sort_items_by_axis(items, (int32_t)begin, (int32_t)(begin + count - 1u), axis);
    const uint32_t left_count = count / 2u;
    const uint32_t right_count = count - left_count;
    uint32_t left, right;
    if (!build_stroke_node(index, items, begin, left_count, &left)
        || !build_stroke_node(index, items, begin + left_count, right_count, &right))
        return false;

    node = &index->stroke_bvh_nodes[node_index];
    node->left = left;
    node->right = right;
    merge_nodes(node, &index->stroke_bvh_nodes[left], &index->stroke_bvh_nodes[right]);
    *out_root = node_index;
    return true;
}

static bool allocate_roots(SpatialIndex *index, uint32_t stroke_count)
{
    if (stroke_count == 0)
        return true;
    if (!reserve_array(index, (void **)&index->stroke_segment_roots, &index->stroke_segment_root_capacity,
            stroke_count, sizeof(*index->stroke_segment_roots)))
        return false;
    index->stroke_segment_root_count = stroke_count;
    for (uint32_t i = 0; i < stroke_count; i++)
        index->stroke_segment_roots[i] = SD_SPATIAL_INVALID_NODE;
    return true;
}

bool SpatialIndex_rebuild(SpatialIndex *index, const StrokeContext *ctx)
{
    if (!index || !ctx)
        return false;

    const uint32_t next_generation = index->generation + 1u;
    SpatialIndex replacement;
    SpatialIndex_init(&replacement);
    replacement.force_allocation_failure = index->force_allocation_failure;

    const uint32_t stroke_count = StrokeContext_get_stroke_count(ctx);
    bool ok = allocate_roots(&replacement, stroke_count);
    uint32_t indexed_stroke_count = 0;
    for (uint32_t stroke_index = 0; ok && stroke_index < stroke_count; stroke_index++)
    {
        const Stroke *stroke = StrokeContext_get_stroke_at(ctx, stroke_index);
        if (!stroke || stroke->point_count == 0)
            continue;
        indexed_stroke_count++;
        if (stroke->point_count < 2)
            continue;

        const uint32_t segment_begin = replacement.segment_count;
        const uint32_t segment_count = stroke->point_count - 1u;
        for (uint32_t point_offset = 0; point_offset < segment_count; point_offset++)
        {
            ok = append_segment(&replacement, (SdSegment){
                .stroke_index = stroke_index,
                .first_point_index = stroke->point_idx + point_offset,
            });
            if (!ok)
                break;
        }
        if (ok)
            ok = build_segment_node(&replacement, ctx, segment_begin, segment_count,
                &replacement.stroke_segment_roots[stroke_index]);
    }

    StrokeBuildItem *items = NULL;
    if (ok && indexed_stroke_count > 0)
    {
        if (replacement.force_allocation_failure || indexed_stroke_count > SIZE_MAX / sizeof(*items))
            ok = false;
        else
            items = malloc((size_t)indexed_stroke_count * sizeof(*items));
        if (!items)
            ok = false;
    }

    uint32_t item_count = 0;
    for (uint32_t stroke_index = 0; ok && stroke_index < stroke_count; stroke_index++)
    {
        const Stroke *stroke = StrokeContext_get_stroke_at(ctx, stroke_index);
        if (!stroke || stroke->point_count == 0)
            continue;
        StrokeBuildItem *item = &items[item_count++];
        item->stroke_index = stroke_index;
        if (stroke->point_count == 1)
        {
            const StrokePoint *point = StrokeContext_get_point_at(ctx, stroke->point_idx);
            item->bounds.min_x = point->x;
            item->bounds.min_y = point->y;
            item->bounds.max_x = point->x;
            item->bounds.max_y = point->y;
            item->bounds.max_reference_radius = safe_radius(point->reference_radius);
        }
        else
        {
            const uint32_t root = replacement.stroke_segment_roots[stroke_index];
            if (root == SD_SPATIAL_INVALID_NODE || root >= replacement.segment_bvh_node_count)
            {
                ok = false;
                break;
            }
            item->bounds = replacement.segment_bvh_nodes[root];
        }
    }

    if (ok && item_count > 0)
        ok = build_stroke_node(&replacement, items, 0, item_count, &replacement.stroke_bvh_root);
    free(items);

    if (!ok)
    {
        SpatialIndex_deinit(&replacement);
        release_data(index);
        index->available = false;
        index->generation = next_generation;
        return false;
    }

    release_data(index);
    replacement.generation = next_generation;
    replacement.force_allocation_failure = index->force_allocation_failure;
    *index = replacement;
    return true;
}
