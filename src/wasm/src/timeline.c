// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#include "timeline.h"

void Timeline_init(Timeline *tl)
{
    tl->pos = 0;
    tl->end = 0;
    tl->gesture_pos = 0;
}

void Timeline_clear(Timeline *tl)
{
    Timeline_init(tl);
}

uint32_t timeline_visible_pos(const Timeline *tl)
{
    return tl->gesture_pos ? tl->gesture_pos : tl->pos;
}

bool timeline_stroke_is_visible(const Timeline *tl, uint32_t created_at, uint32_t erased_at)
{
    uint32_t pos = timeline_visible_pos(tl);
    return created_at <= pos && erased_at > pos;
}

bool timeline_stroke_is_stale(const Timeline *tl, uint32_t created_at)
{
    return tl->pos < tl->end && created_at > tl->pos && created_at <= tl->end;
}
