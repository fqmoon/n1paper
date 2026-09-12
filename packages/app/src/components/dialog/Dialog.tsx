// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useOverlayStackLayer } from './OverlayStack';

export interface DialogContentProps extends DialogPrimitive.Popup.Props {
  /** Whether this content belongs to an open dialog. */
  open: boolean;
  /** Class applied to the backdrop rendered with the popup. */
  backdropClassName?: string;
  /** Optional data slot marker for the backdrop. */
  backdropDataSlot?: string;
}

/**
 * Common portal content for modal dialogs. Base UI still owns the popup,
 * backdrop, focus trap, and dismissal behavior; this wrapper only supplies
 * the app-level paired stacking layers.
 */
export function DialogContent({ open, backdropClassName, backdropDataSlot, className, style, ...props }: DialogContentProps) {
  const layer = useOverlayStackLayer(open);
  const popupStyle: DialogPrimitive.Popup.Props['style'] = typeof style === 'function'
    ? (state) => ({
      ...style(state),
      zIndex: layer?.popup,
    })
    : { ...style, zIndex: layer?.popup };

  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop data-slot={backdropDataSlot} className={backdropClassName} style={{ zIndex: layer?.backdrop }} />
      <DialogPrimitive.Popup className={className} style={popupStyle} {...props} />
    </DialogPrimitive.Portal>
  );
}
