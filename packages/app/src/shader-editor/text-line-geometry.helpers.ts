// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * Test-only geometry helpers. They read the browser's real line layout with
 * Range rects instead of multiplying the computed line-height, because
 * LayoutUnit rounding makes `index * line-height` drift from the laid-out text.
 */

/** One client rect per rendered line of a pre-formatted, single-text-node element. */
export function lineRect(container: HTMLElement, index: number): DOMRect {
  const textNode = container.firstChild;
  if (!textNode || textNode.nodeType !== Node.TEXT_NODE) throw new Error('line geometry requires a single text node');
  const lines = (textNode.textContent ?? '').split('\n');
  if (index < 0 || index >= lines.length) throw new Error(`line ${index} is out of range`);
  const start = lines.slice(0, index).reduce((offset, line) => offset + line.length + 1, 0);
  const range = document.createRange();
  range.setStart(textNode, start);
  range.setEnd(textNode, start + lines[index].length);
  return range.getBoundingClientRect();
}

/** The gutter's single pre-formatted number block. */
export function gutterContent(gutter: HTMLElement): HTMLElement {
  return gutter.firstElementChild as HTMLElement;
}

/**
 * Real-layout check shared by component and window tests: the number block must
 * occupy the same rendered height as the textarea's source text, and the gutter
 * must be translated by exactly the textarea's current scroll offset.
 */
export function expectGutterTracksTextarea(textarea: HTMLTextAreaElement, gutter: HTMLElement) {
  const content = gutterContent(gutter);
  const gutterRect = gutter.getBoundingClientRect();
  // scrollHeight is clamped to the client height for short sources, so compare
  // against the greater of the gutter content and the textarea viewport.
  const textareaContent = Math.max(content.scrollHeight, textarea.clientHeight);
  if (Math.abs(textareaContent - textarea.scrollHeight) > 1) {
    throw new Error(`gutter height ${content.scrollHeight}px differs from textarea content ${textarea.scrollHeight}px`);
  }
  if (Math.abs(gutterRect.height - textarea.clientHeight) > 1) {
    throw new Error(`gutter height ${gutterRect.height}px differs from textarea client height ${textarea.clientHeight}px`);
  }
  const offset = content.getBoundingClientRect().top - (gutterRect.top - textarea.scrollTop);
  if (Math.abs(offset) > 1) throw new Error(`gutter scroll offset is off by ${offset}px`);
}
