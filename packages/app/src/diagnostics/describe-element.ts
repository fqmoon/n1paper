// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * Short, layout-independent identity for a DOM node, for diagnostics only.
 *
 * A synthesised pointer's origin is only visible as "which element was the
 * target, and which element is under these coordinates". Tag, id and the first
 * class names separate a Button from the Canvas without needing a screenshot.
 */

const DESCRIPTION_MAX_CHARS = 64;

export function describeElement(node: EventTarget | null | undefined): string {
  if (!node) return 'null';
  if (typeof Element !== 'undefined' && node instanceof Element) {
    const classes = typeof node.className === 'string'
      ? node.className.split(/\s+/).filter((name) => name.length > 0).slice(0, 2)
      : [];
    const expanded = node.getAttribute('aria-expanded');
    const text = `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}`
      + `${classes.length > 0 ? `.${classes.join('.')}` : ''}`
      + `${expanded === null ? '' : `[aria-expanded=${expanded}]`}`;
    return text.length > DESCRIPTION_MAX_CHARS ? `${text.slice(0, DESCRIPTION_MAX_CHARS)}…` : text;
  }
  if (typeof Document !== 'undefined' && node instanceof Document) return '#document';
  if (typeof Window !== 'undefined' && node instanceof Window) return '#window';
  return 'non-element';
}
