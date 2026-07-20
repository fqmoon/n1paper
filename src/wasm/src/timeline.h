// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#pragma once
#include <stdint.h>
#include <stdbool.h>

#define TIMELINE_NONE 0

typedef struct {
    uint32_t pos;          // undo/redo 当前位置
    uint32_t end;          // 已提交的最大位置
    uint32_t gesture_pos;  // 擦除手势预占位, 0 = 无活跃手势
} Timeline;

static inline uint32_t timeline_visible_pos(const Timeline *tl) {
    return tl->gesture_pos ? tl->gesture_pos : tl->pos;
}

static inline bool timeline_stroke_is_visible(uint32_t created_at, uint32_t erased_at, uint32_t pos) {
    if (created_at == TIMELINE_NONE)
        return false;
    return created_at <= pos && (erased_at == TIMELINE_NONE || erased_at > pos);
}
