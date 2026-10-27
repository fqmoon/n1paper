// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { TemplateLibraryGroup, TemplateLibraryScrollAnchor } from './library-preferences';

const CARD_SELECTOR = '[data-template-uuid]';
const GROUP_SELECTOR = '[data-group-id]';

function groupOf(element: Element): TemplateLibraryGroup | null {
  const group = element.closest<HTMLElement>(GROUP_SELECTOR)?.dataset.groupId;
  return (group as TemplateLibraryGroup | undefined) ?? null;
}

function cardElement(container: HTMLElement, uuid: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`${CARD_SELECTOR}[data-template-uuid="${CSS.escape(uuid)}"]`);
}

function groupElement(container: HTMLElement, group: TemplateLibraryGroup): HTMLElement | null {
  return container.querySelector<HTMLElement>(`${GROUP_SELECTOR}[data-group-id="${group}"]`);
}

/**
 * The reading position is the first fully visible card, or, when no card is
 * fully visible, the group whose heading the viewport is inside. Recording an
 * element and its offset keeps the position meaningful after content is added,
 * removed or re-measured, which a raw scroll offset cannot do.
 */
export function readScrollAnchor(container: HTMLElement): TemplateLibraryScrollAnchor | null {
  const bounds = container.getBoundingClientRect();
  for (const card of container.querySelectorAll<HTMLElement>(CARD_SELECTOR)) {
    const rect = card.getBoundingClientRect();
    const uuid = card.dataset.templateUuid;
    const group = groupOf(card);
    if (!uuid || !group) continue;
    if (rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1) {
      return { kind: 'card', uuid, group, offset: rect.top - bounds.top };
    }
  }
  for (const element of container.querySelectorAll<HTMLElement>(GROUP_SELECTOR)) {
    const group = element.dataset.groupId as TemplateLibraryGroup | undefined;
    const rect = element.getBoundingClientRect();
    // The first section whose bottom edge is still inside the container is the
    // one the reader is in, even if its heading has scrolled above the edge.
    if (group && rect.bottom <= bounds.bottom + 1) {
      return { kind: 'group', group, offset: rect.top - bounds.top };
    }
  }
  return null;
}

/**
 * Restore a recorded anchor, falling back from a missing card to its group and
 * from a missing group to the top.
 */
export function applyScrollAnchor(container: HTMLElement, anchor: TemplateLibraryScrollAnchor | null): void {
  if (!anchor) {
    container.scrollTop = 0;
    return;
  }
  const target = (anchor.kind === 'card' ? cardElement(container, anchor.uuid) : null)
    ?? groupElement(container, anchor.group);
  if (!target) {
    container.scrollTop = 0;
    return;
  }
  const offset = target.getBoundingClientRect().top - container.getBoundingClientRect().top;
  container.scrollTop += offset - anchor.offset;
}
