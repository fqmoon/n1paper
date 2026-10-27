// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Collapsible } from '@base-ui/react/collapsible';
import clsx from 'clsx';

import { Button } from '../button/Button';
import styles from './Collapse.module.css';

/**
 * A collapsible section: a heading that opens and closes the content below it.
 * The primitive owns the open state wiring, the expanded/controls semantics and
 * the panel lifecycle, so callers only decide what the heading says and whether
 * the content stays mounted.
 *
 * The default heading is transparent in both states and only answers pointer
 * hover, because an open section is not a selected value. Callers that place the
 * heading inside a shared row pass their own element through `render`.
 */
const CollapseRoot = Collapsible.Root;

/** Keeps the panel unmounted while collapsed unless the caller asks otherwise. */
const CollapsePanel = Collapsible.Panel;

interface CollapseToggleProps extends Omit<Collapsible.Trigger.Props, 'render'> {
  /** Element used instead of the default heading button, for example a row action. */
  render?: Collapsible.Trigger.Props['render'];
  className?: string;
}

function CollapseToggle({ className, render, ...props }: CollapseToggleProps) {
  return <Collapsible.Trigger
    {...props}
    type="button"
    className={render ? className : clsx(styles.toggle, className)}
    render={render ?? <Button variant="disclosure" size="stretch" />}
  />;
}

export { CollapsePanel, CollapseRoot, CollapseToggle };
export type { CollapseToggleProps };
