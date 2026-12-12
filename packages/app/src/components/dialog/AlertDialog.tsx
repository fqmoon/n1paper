// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog';
import type { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import clsx from 'clsx';
import { useCallback, useRef } from 'react';
import type * as React from 'react';

import { composeClassName, DialogActionButton, DialogActions, DialogContent, indicateInvalidDialogDismissal } from './Dialog';

import { Button } from '@/components/button/Button';
import dialogStyles from './Dialog.module.css';
import styles from './AlertDialog.module.css';

const AlertDialog = AlertDialogPrimitive.Root;

function AlertDialogContent({ className, ref, ...props }: AlertDialogPrimitive.Popup.Props) {
  const popupRef = useRef<HTMLDivElement | null>(null);
  const setPopupRef = useCallback((popup: HTMLDivElement | null) => {
    popupRef.current = popup;
    const cleanup = typeof ref === 'function' ? ref(popup) : undefined;
    if (ref && typeof ref !== 'function') ref.current = popup;
    return () => {
      popupRef.current = null;
      if (typeof cleanup === 'function') cleanup();
      else if (typeof ref === 'function') ref(null);
      else if (ref) ref.current = null;
    };
  }, [ref]);
  return (
    <DialogContent
      ref={setPopupRef}
      onBackdropClick={(event, state) => {
        if (state.open && event.button === 0 && event.target === event.currentTarget) {
          indicateInvalidDialogDismissal(popupRef.current);
        }
      }}
      centered
      backdropDataSlot="alert-dialog-overlay"
      data-slot="alert-dialog-content"
      className={composeClassName<DialogPrimitive.Popup.State>(styles.popup, className)}
      {...props}
    />
  );
}

/**
 * Confirmation title region. It stacks the title over the description instead
 * of the dialog header row, which only exists to hold a close button.
 */
function AlertDialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="alert-dialog-header" className={clsx(styles.header, className)} {...props} />;
}

function AlertDialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <DialogActions data-slot="alert-dialog-footer" className={className} {...props} />;
}

function AlertDialogTitle({ className, ...props }: AlertDialogPrimitive.Title.Props) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={composeClassName<DialogPrimitive.Title.State>(dialogStyles.title, className)}
      {...props}
    />
  );
}

function AlertDialogDescription({ className, ...props }: AlertDialogPrimitive.Description.Props) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={composeClassName<DialogPrimitive.Description.State>(dialogStyles.description, className)}
      {...props}
    />
  );
}

function AlertDialogAction(props: Omit<React.ComponentProps<typeof DialogActionButton>, 'kind'>) {
  return <DialogActionButton data-slot="alert-dialog-action" {...props} kind="confirm" />;
}

function AlertDialogCancel({ variant = 'outline', label, ...props }: Omit<AlertDialogPrimitive.Close.Props, 'children'> & Pick<React.ComponentProps<typeof Button>, 'variant'> & { label: string }) {
  return <AlertDialogPrimitive.Close data-slot="alert-dialog-cancel" render={<DialogActionButton kind="cancel" variant={variant} label={label} />} {...props} />;
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
};
