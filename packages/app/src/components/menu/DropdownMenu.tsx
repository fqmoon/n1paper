// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import clsx from 'clsx';
import { Children } from 'react';

import styles from './DropdownMenu.module.css';
import { useOverlayStackLayer } from '@/components/overlay/OverlayStack';

function DropdownMenu(props: MenuPrimitive.Root.Props) {
  return <MenuPrimitive.Root data-slot="dropdown-menu" {...props} />;
}

function DropdownMenuTrigger(props: MenuPrimitive.Trigger.Props) {
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

type DropdownMenuContentProps = MenuPrimitive.Popup.Props & Pick<MenuPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset'>;

function DropdownMenuContent(props: DropdownMenuContentProps) {
  return (
    <MenuPrimitive.Portal>
      <DropdownMenuPositionedContent {...props} />
    </MenuPrimitive.Portal>
  );
}

function DropdownMenuPositionedContent({
  align = 'start',
  alignOffset = 0,
  side = 'bottom',
  sideOffset = 4,
  className,
  ...props
}: DropdownMenuContentProps) {
  const layer = useOverlayStackLayer(true);
  return (
    <MenuPrimitive.Positioner
      className={styles.positioner}
      style={layer ? { zIndex: layer.popup } : undefined}
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
    >
      <MenuPrimitive.Popup data-slot="dropdown-menu-content" className={clsx(styles.popup, className)} {...props} />
    </MenuPrimitive.Positioner>
  );
}

function DropdownMenuItem({ className, variant = 'default', children, ...props }: MenuPrimitive.Item.Props & { variant?: 'default' | 'destructive' }) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-variant={variant}
      className={clsx(styles.item, className)}
      {...props}
    >
      {Children.map(children, (child) => typeof child === 'string' || typeof child === 'number'
        ? <span className={styles.label}>{child}</span>
        : child)}
    </MenuPrimitive.Item>
  );
}

export { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger };
