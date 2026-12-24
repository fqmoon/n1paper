// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import clsx from 'clsx';
import { Children, useEffect, useState } from 'react';

import styles from './DropdownMenu.module.css';
import { useOverlayStackLayer } from '@/components/overlay/OverlayStack';
import { mergeCollisionPadding, useSafeAreaCollisionPadding } from '@/components/overlay/safe-area-collision';

function DropdownMenu(props: MenuPrimitive.Root.Props) {
  return <MenuPrimitive.Root data-slot="dropdown-menu" {...props} />;
}

function DropdownMenuTrigger(props: MenuPrimitive.Trigger.Props) {
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

type DropdownMenuContentProps = MenuPrimitive.Popup.Props & Pick<MenuPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset' | 'collisionPadding'>;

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
  collisionPadding,
  className,
  ...props
}: DropdownMenuContentProps) {
  const layer = useOverlayStackLayer(true);
  const safeAreaPadding = useSafeAreaCollisionPadding();
  return (
    <MenuPrimitive.Positioner
      className={styles.positioner}
      style={layer ? { zIndex: layer.popup } : undefined}
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      collisionPadding={mergeCollisionPadding(collisionPadding, safeAreaPadding)}
    >
      <MenuPrimitive.Popup data-slot="dropdown-menu-content" className={clsx(styles.popup, className)} {...props} />
    </MenuPrimitive.Positioner>
  );
}

function DropdownMenuItem({
  className, variant = 'default', children, disabled = false,
  onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onPointerLeave,
  onLostPointerCapture, onBlur, ...props
}: MenuPrimitive.Item.Props & { variant?: 'default' | 'destructive' }) {
  // Observe presses without changing Base UI activation or native touch scrolling.
  const [pressing, setPressing] = useState(false);
  useEffect(() => { if (disabled) setPressing(false); }, [disabled]);

  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-variant={variant}
      data-pressing={pressing && !disabled ? '' : undefined}
      className={clsx(styles.item, className)}
      {...props}
      disabled={disabled}
      onPointerDown={(event) => {
        if (!disabled && event.isPrimary && event.button === 0) setPressing(true);
        onPointerDown?.(event);
      }}
      onPointerMove={(event) => {
        if (pressing && event.isPrimary) {
          const rect = event.currentTarget.getBoundingClientRect();
          if (event.clientX < rect.left || event.clientX >= rect.right
            || event.clientY < rect.top || event.clientY >= rect.bottom) setPressing(false);
        }
        onPointerMove?.(event);
      }}
      onPointerUp={(event) => {
        if (event.isPrimary) setPressing(false);
        onPointerUp?.(event);
      }}
      onPointerCancel={(event) => {
        if (event.isPrimary) setPressing(false);
        onPointerCancel?.(event);
      }}
      onPointerLeave={(event) => {
        if (event.isPrimary) setPressing(false);
        onPointerLeave?.(event);
      }}
      onLostPointerCapture={(event) => {
        setPressing(false);
        onLostPointerCapture?.(event);
      }}
      onBlur={(event) => {
        setPressing(false);
        onBlur?.(event);
      }}
    >
      {Children.map(children, (child) => typeof child === 'string' || typeof child === 'number'
        ? <span className={styles.label}>{child}</span>
        : child)}
    </MenuPrimitive.Item>
  );
}

export { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger };
