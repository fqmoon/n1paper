// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import clsx from 'clsx';
import { XIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';

import { Button } from '../button/Button';
import { useOverlayStackLayer } from '../overlay/OverlayStack';
import { mergeCollisionPadding, useSafeAreaCollisionPadding } from '../overlay/safe-area-collision';
import styles from './Popover.module.css';

/**
 * Where a popover may sit relative to the app's own surfaces:
 * - `tool`: pinned to the tool layer above the canvas, below modal dialogs.
 * - `stack`: joins the shared overlay stack so it stays above its owning dialog.
 * - `local`: stays inside a container that manages its own stacking (e.g. a Dialog).
 */
export type PopoverLayer = 'tool' | 'stack' | 'local';

const TOOL_LAYER_Z_INDEX = 400;
const LOCAL_LAYER_Z_INDEX = 1;
/** Keeps a stacked popover above plain tool panels when no provider is present. */
const STACK_LAYER_FALLBACK_Z_INDEX = 450;

function composeClassName<State>(base: string, className: string | ((state: State) => string | undefined) | undefined) {
  return typeof className === 'function'
    ? (state: State) => clsx(base, className(state))
    : clsx(base, className);
}

export type PopoverRootProps<Payload = unknown> = PopoverPrimitive.Root.Props<Payload>;
export type PopoverRootActions = PopoverPrimitive.Root.Actions;
export type PopoverTriggerProps<Payload = unknown> = PopoverPrimitive.Trigger.Props<Payload>;

/** Groups a trigger and its content; Base UI keeps open state, cancel, and imperative actions. */
function PopoverRoot<Payload = unknown>(props: PopoverRootProps<Payload>) {
  return <PopoverPrimitive.Root {...props} />;
}

function PopoverTrigger<Payload = unknown>(props: PopoverTriggerProps<Payload>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

type PopoverPositionerProps = Pick<PopoverPrimitive.Positioner.Props,
  'anchor' | 'align' | 'alignOffset' | 'side' | 'sideOffset' | 'collisionPadding' | 'collisionBoundary' | 'collisionAvoidance' | 'sticky' | 'positionMethod'>;

export interface PopoverContentProps extends PopoverPrimitive.Popup.Props, PopoverPositionerProps {
  layer?: PopoverLayer;
  /** Parent element for the portal; omit to append to the document body. */
  container?: PopoverPrimitive.Portal.Props['container'];
  portalClassName?: string;
  positionerClassName?: string;
}

interface PopoverPositionerPropsWithLayer extends PopoverPositionerProps {
  layer: PopoverLayer;
  className?: string;
  children: ReactNode;
}

// Rendered inside the portal so a stacked layer stays registered until the exit
// animation unmounts the portal, not just until `open` turns false.
function PopoverPositioner({ layer, className, children, ...props }: PopoverPositionerPropsWithLayer) {
  const stackLayer = useOverlayStackLayer(layer === 'stack');
  const zIndex = layer === 'stack'
    ? stackLayer?.popup ?? STACK_LAYER_FALLBACK_Z_INDEX
    : layer === 'local' ? LOCAL_LAYER_Z_INDEX : TOOL_LAYER_Z_INDEX;
  return (
    <PopoverPrimitive.Positioner className={clsx(styles.positioner, className)} style={{ zIndex }} {...props}>
      {children}
    </PopoverPrimitive.Positioner>
  );
}

/** Portal, positioning, stacking, and the shared popup shell around the popup content. */
function PopoverContent({
  layer = 'tool',
  container,
  portalClassName,
  positionerClassName,
  anchor,
  align,
  alignOffset,
  side,
  sideOffset,
  collisionPadding,
  collisionBoundary,
  collisionAvoidance,
  sticky,
  positionMethod,
  className,
  ...props
}: PopoverContentProps) {
  const safeAreaPadding = useSafeAreaCollisionPadding();
  return (
    <PopoverPrimitive.Portal container={container} className={portalClassName}>
      <PopoverPositioner
        layer={layer}
        className={positionerClassName}
        anchor={anchor}
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={mergeCollisionPadding(collisionPadding, safeAreaPadding)}
        collisionBoundary={collisionBoundary}
        collisionAvoidance={collisionAvoidance}
        sticky={sticky}
        positionMethod={positionMethod}
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={composeClassName<PopoverPrimitive.Popup.State>(styles.popup, className)}
          {...props}
        />
      </PopoverPositioner>
    </PopoverPrimitive.Portal>
  );
}

function PopoverHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="popover-header" className={clsx(styles.header, className)} {...props} />;
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  return (
    <PopoverPrimitive.Title
      data-slot="popover-title"
      className={composeClassName<PopoverPrimitive.Title.State>(styles.title, className)}
      {...props}
    />
  );
}

function PopoverDescription({ className, ...props }: PopoverPrimitive.Description.Props) {
  return (
    <PopoverPrimitive.Description
      data-slot="popover-description"
      className={composeClassName<PopoverPrimitive.Description.State>(styles.description, className)}
      {...props}
    />
  );
}

function PopoverClose({ className, children, ...props }: PopoverPrimitive.Close.Props) {
  return (
    <PopoverPrimitive.Close
      data-slot="popover-close"
      render={<Button variant="ghost" size="icon" />}
      className={composeClassName<PopoverPrimitive.Close.State>(styles.close, className)}
      {...props}
    >
      {children ?? <XIcon size={16} aria-hidden="true" />}
    </PopoverPrimitive.Close>
  );
}

function PopoverDivider({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="popover-divider" aria-hidden="true" className={clsx(styles.divider, className)} {...props} />;
}

function PopoverActions({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="popover-actions" className={clsx(styles.actions, className)} {...props} />;
}

export {
  PopoverActions,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverDivider,
  PopoverHeader,
  PopoverRoot,
  PopoverTitle,
  PopoverTrigger,
};
