// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { ReactNode } from 'react';
import { useRef } from 'react';

import { HelpPopover, type HelpPopoverProps } from '../help/HelpPopover';

export interface FieldHelp {
  /** Accessible name of the help chip and its popup. */
  label: string;
  content: ReactNode;
  container?: HelpPopoverProps['container'];
  disabled?: boolean;
}

export interface FieldLabelProps {
  /** Stable id for `aria-labelledby` or `aria-describedby`; omit for standalone titles. */
  id?: string;
  children: ReactNode;
  className?: string;
  title?: string;
  /** Present only when an adjacent help chip is offered; clicking the text then clicks that chip. */
  help?: FieldHelp;
}

/**
 * Non-interactive control text with an optional help chip. Clicking the text never
 * activates an associated control: it only forwards to the help chip when one exists.
 */
export function FieldLabel({ id, children, className, title, help }: FieldLabelProps) {
  const helpTriggerRef = useRef<HTMLButtonElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const text = (
    <span
      ref={textRef}
      id={id}
      className={className}
      title={title}
      onClick={help ? () => { helpTriggerRef.current?.click(); } : undefined}
    >
      {children}
    </span>
  );
  if (!help) return text;
  return <>
    {text}
    <HelpPopover
      triggerRef={helpTriggerRef}
      label={help.label}
      container={help.container}
      disabled={help.disabled}
      ignoreOutsidePress={(event) => event.target instanceof Node && textRef.current?.contains(event.target) === true}
    >
      {help.content}
    </HelpPopover>
  </>;
}
