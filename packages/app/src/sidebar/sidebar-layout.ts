// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export type SidebarId = 'paper' | 'layer';
export type SidebarMode = 'dock' | 'overlay' | 'hidden';

export interface SidebarSpace {
  width: number;
  paper: number;
  layer: number;
  canvas: number;
}

export interface SidebarLayout {
  /** User intent, in activation order. Resizing never removes entries. */
  open: SidebarId[];
  /** Current Dock admission order, independent of left/right position. */
  docks: SidebarId[];
  space: SidebarSpace;
}

export function allocateSidebars(open: SidebarId[], previousDocks: SidebarId[], space: SidebarSpace): SidebarLayout {
  const priority = [...previousDocks.filter((id) => open.includes(id)), ...open.filter((id) => !previousDocks.includes(id))];
  let remaining = space.width;
  const docks = priority.filter((id) => {
    if (remaining - space[id] < space.canvas) return false;
    remaining -= space[id];
    return true;
  });
  return { open, docks, space };
}

export function sidebarMode(layout: SidebarLayout, id: SidebarId): SidebarMode {
  if (layout.docks.includes(id)) return 'dock';
  const overlay = layout.open.filter((panel) => !layout.docks.includes(panel)).at(-1);
  return overlay === id ? 'overlay' : 'hidden';
}

export function setSidebarOpen(layout: SidebarLayout, id: SidebarId, open: boolean): SidebarLayout {
  const requested = layout.open.filter((panel) => panel !== id);
  if (open) requested.push(id);
  let next = allocateSidebars(requested, layout.docks, layout.space);
  // An explicit Overlay activation replaces the other Overlay's user intent.
  // A resize only reallocates; it never enters this branch.
  if (open && sidebarMode(next, id) === 'overlay') {
    next = allocateSidebars(requested.filter((panel) => panel === id || next.docks.includes(panel)), next.docks, next.space);
  }
  return next;
}
