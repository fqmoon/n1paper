// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import clsx from 'clsx';
import type { ComponentProps, ReactNode } from 'react';

import { Button, type ButtonProps } from '../button/Button';
import styles from './ListItemRow.module.css';

interface ListItemRowProps extends ComponentProps<'div'> {
  menu?: ReactNode;
  actions?: ReactNode;
}

/** Presentation only: callers own selection, editing, menus and their actions. */
export function ListItemRow({ className, children, menu, actions, ...props }: ListItemRowProps) {
  return <div className={clsx(styles.row, className)} {...props}>
    {children}
    {menu && <span className={styles.menu}>{menu}</span>}
    {actions && <span className={styles.actions}>{actions}</span>}
  </div>;
}

export function ListItemRowButton({ className, ...props }: Omit<ButtonProps, 'variant'>) {
  return <Button variant="ghost" className={clsx(styles.main, className)} {...props} />;
}

export function ListItemRowLabel({ className, ...props }: ComponentProps<'span'>) {
  return <span className={clsx(styles.label, className)} {...props} />;
}
