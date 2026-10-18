// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import clsx from 'clsx';
import type { ComponentProps } from 'react';

import styles from './Switch.module.css';

/** A native checkbox exposed as a switch; the owner still controls `checked` and `onChange`. */
export type SwitchProps = Omit<ComponentProps<'input'>, 'type' | 'role'>;

export function Switch({ className, ...props }: SwitchProps) {
  return (
    <input
      {...props}
      data-slot="switch"
      type="checkbox"
      role="switch"
      className={clsx(styles.switch, className)}
    />
  );
}
