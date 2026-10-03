// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#pragma once
#include <stdint.h>
#include <stdbool.h>

typedef struct Timeline {
    uint32_t pos;          // undo/redo 当前位置
    uint32_t end;          // 已提交的最大位置
    uint32_t gesture_pos;  // 已实际命中的擦除手势位置, 0 = 尚无有效擦除
} Timeline;

void Timeline_init(Timeline *tl);
void Timeline_clear(Timeline *tl);
uint32_t timeline_visible_pos(const Timeline *tl);
bool timeline_stroke_is_visible(const Timeline *tl, uint32_t created_at, uint32_t erased_at);
bool timeline_stroke_is_stale(const Timeline *tl, uint32_t created_at);
