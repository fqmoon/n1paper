// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import clsx from 'clsx';
import { LoaderCircle } from 'lucide-react';
import type { ComponentProps, MouseEvent } from 'react';

import { Button, type ButtonSize, type ButtonVariant } from '@/components/button/Button';
import { useOverlayStackLayer } from '@/components/overlay/OverlayStack';
import styles from './Dialog.module.css';

/**
 * The single dialog entry point for app views. Base UI still owns modality,
 * focus and dismissal; the wrapper only keeps features off the primitive import.
 */
const DialogRoot = DialogPrimitive.Root;

/** Focus target accepted by `finalFocus`, for feature props that restore focus. */
export type DialogFinalFocus = DialogPrimitive.Popup.Props['finalFocus'];

/** Restarts the shared visual feedback when a dialog refuses dismissal. */
export function indicateInvalidDialogDismissal(popup: HTMLElement | null) {
  if (!popup) return;
  popup.classList.remove(styles.invalidDismissal);
  void popup.offsetWidth;
  popup.classList.add(styles.invalidDismissal);
}

/** Keeps Base UI's class name state callback working when components add shell classes. */
export function composeClassName<State>(base: string, className: string | ((state: State) => string | undefined) | undefined) {
  return typeof className === 'function'
    ? (state: State) => clsx(base, className(state))
    : clsx(base, className);
}

export interface DialogContentProps extends DialogPrimitive.Popup.Props {
  /**
   * Backdrop treatment. Every dialog except the Shader Editor dims the page.
   * A transparent backdrop still owns outside presses.
   */
  backdropTone?: 'scrim' | 'transparent';
  /** Class applied to the backdrop rendered with the popup. */
  backdropClassName?: string;
  /** Optional data slot marker for the backdrop. */
  backdropDataSlot?: string;
  /** Handles backdrop clicks with the primitive's current state, including during exit. */
  onBackdropClick?: (event: MouseEvent<HTMLDivElement>, state: DialogPrimitive.Backdrop.State) => void;
  /** Centers the popup in the viewport and applies the shared dialog transition. */
  centered?: boolean;
}

/**
 * Common portal content for modal dialogs. Base UI still owns the popup,
 * backdrop, focus trap, and dismissal behavior; this wrapper supplies the
 * app-level paired stacking layers and the shared shell.
 */
function DialogContent(props: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPortalContent {...props} />
    </DialogPrimitive.Portal>
  );
}

// With the portal's default keepMounted=false, this component stays mounted
// through the exit animation and releases its layer pair when the portal unmounts.
function DialogPortalContent({
  backdropTone = 'scrim',
  backdropClassName,
  backdropDataSlot,
  onBackdropClick,
  centered = false,
  className,
  style,
  ...props
}: DialogContentProps) {
  const layer = useOverlayStackLayer(true);
  const popupStyle: DialogPrimitive.Popup.Props['style'] = typeof style === 'function'
    ? (state) => ({
      ...style(state),
      zIndex: layer?.popup,
    })
    : { ...style, zIndex: layer?.popup };

  return (
    <>
      <DialogPrimitive.Backdrop
        // Base UI omits nested backdrops by default; every modal needs its own
        // stack layer to block pointer input to the parent dialog.
        forceRender
        data-slot={backdropDataSlot}
        render={(backdropProps, state) => (
          <div {...backdropProps} onClick={(event) => onBackdropClick?.(event, state)} />
        )}
        className={clsx(styles.backdrop, backdropTone === 'scrim' && styles.backdropScrim, backdropClassName)}
        style={{ zIndex: layer?.backdrop }}
      />
      <DialogPrimitive.Popup
        className={composeClassName<DialogPrimitive.Popup.State>(
          clsx(styles.popup, centered && styles.centered),
          className,
        )}
        style={popupStyle}
        {...props}
      />
    </>
  );
}

/**
 * Title row. Dialogs without a header close button keep their own title region
 * and only reuse `DialogTitle`/`DialogDescription`.
 */
function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="dialog-header" className={clsx(styles.header, className)} {...props} />;
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={composeClassName<DialogPrimitive.Title.State>(styles.title, className)}
      {...props}
    />
  );
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={composeClassName<DialogPrimitive.Description.State>(styles.description, className)}
      {...props}
    />
  );
}

/** Scrolling or flexible region between the header and the footer. */
function DialogBody({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="dialog-body" className={clsx(styles.body, className)} {...props} />;
}

function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="dialog-footer" className={clsx(styles.footer, className)} {...props} />;
}

/** A cancel/confirm pair whose columns share the larger button's intrinsic width. */
function DialogActions({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="dialog-actions" className={clsx(styles.actions, className)} {...props} />;
}

interface DialogActionButtonProps extends Omit<ComponentProps<typeof Button>, 'children' | 'size'> {
  kind: 'cancel' | 'confirm';
  /** The button's words. Copy belongs to the business; this layer only sizes and styles it. */
  label: string;
  busy?: boolean;
}

/** Action label sizing shared by ordinary and alert dialogs. */
function DialogActionButton({ kind, label, busy = false, disabled, variant = kind === 'cancel' ? 'outline' : 'default', ...props }: DialogActionButtonProps) {
  return <Button {...props} variant={variant} size="default" disabled={disabled || busy} aria-busy={busy || undefined}>
    {busy && <LoaderCircle className={styles.actionSpinner} aria-hidden="true" />}
    {label}
  </Button>;
}

function DialogCancel({ label, ...props }: Omit<DialogPrimitive.Close.Props, 'children'> & { label: string }) {
  return <DialogPrimitive.Close data-slot="dialog-cancel" render={<DialogActionButton kind="cancel" label={label} />} {...props} />;
}

export interface DialogCloseProps extends DialogPrimitive.Close.Props {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/**
 * Close affordance that goes through `onOpenChange`, so a dialog that rejects
 * dismissal (for example an unapplied Shader draft) still cancels it.
 */
function DialogClose({ variant = 'ghost', size = 'icon', className, ...props }: DialogCloseProps) {
  return (
    <DialogPrimitive.Close
      data-slot="dialog-close"
      render={<Button type="button" variant={variant} size={size} className={className} />}
      {...props}
    />
  );
}

export {
  DialogActionButton,
  DialogActions,
  DialogBody,
  DialogCancel,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
};
