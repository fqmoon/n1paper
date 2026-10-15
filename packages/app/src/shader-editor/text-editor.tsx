// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useCallback, useEffect, useLayoutEffect, useRef, type ChangeEvent, type CSSProperties } from 'react';

import styles from './text-editor.module.css';

export interface TextEditorProps {
  /** Controlled source text. The editor keeps no second copy of it. */
  value: string;
  onValueChange(value: string): void;
  disabled?: boolean;
  /** Accessible name of the underlying textarea. */
  ariaLabel: string;
  /** Extra layout class supplied by the host when the default flex sizing is not enough. */
  className?: string;
}

/** Count logical source lines the way a textarea normalizes line breaks. */
function countLines(value: string) {
  return value.split(/\r\n|\r|\n/).length;
}

/**
 * A source text editor with a line-number gutter and wrapping turned off.
 * The textarea stays the only input and the only scroll source; the gutter is a
 * read-only mirror that follows the textarea's real scroll offset and height.
 */
export function TextEditor({ value, onValueChange, disabled = false, ariaLabel, className }: TextEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const gutterContentRef = useRef<HTMLDivElement>(null);

  // Scroll offset and gutter height are DOM display details, so they are written
  // straight to the elements instead of becoming React state on every scroll.
  const syncGutter = useCallback(() => {
    const textarea = textareaRef.current;
    const gutter = gutterRef.current;
    const content = gutterContentRef.current;
    if (!textarea || !gutter || !content) return;
    // A hidden pane reports a zero height; keep the last usable height so the
    // preserved scroll position is not overwritten while the pane is collapsed.
    const height = textarea.clientHeight;
    if (height > 0) gutter.style.height = `${height}px`;
    content.style.transform = `translateY(${-textarea.scrollTop}px)`;
  }, []);

  useLayoutEffect(syncGutter);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return undefined;
    textarea.addEventListener('scroll', syncGutter, { passive: true });
    // The observer covers textarea resizing, the appearance of the horizontal
    // scrollbar, and the pane becoming visible again after a mobile page switch.
    const observer = new ResizeObserver(syncGutter);
    observer.observe(textarea);
    return () => {
      textarea.removeEventListener('scroll', syncGutter);
      observer.disconnect();
    };
  }, [syncGutter]);

  const lineCount = countLines(value);
  const lineNumbers = Array.from({ length: lineCount }, (_, index) => index + 1).join('\n');
  const gutterStyle: CSSProperties = { width: `calc(${String(lineCount).length}ch + 1rem)` };

  return (
    <div className={className ? `${styles.editor} ${className}` : styles.editor} data-slot="text-editor">
      <div
        className={styles.gutter}
        data-slot="text-editor-gutter"
        aria-hidden="true"
        ref={gutterRef}
        style={gutterStyle}
      >
        {/* One pre-formatted block keeps the browser's line layout identical to the textarea's. */}
        <div className={styles.gutterContent} ref={gutterContentRef}>{lineNumbers}</div>
      </div>
      <textarea
        className={styles.textarea}
        data-slot="text-editor-input"
        aria-label={ariaLabel}
        value={value}
        wrap="off"
        spellCheck={false}
        disabled={disabled}
        ref={textareaRef}
        onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onValueChange(event.target.value)}
      />
    </div>
  );
}
