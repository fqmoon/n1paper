// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog';
import clsx from 'clsx';
import { createContext, useContext, useState } from 'react';
import type * as React from 'react';

import { DialogContent } from './Dialog';

import { Button } from '@/components/button/Button';
import styles from './AlertDialog.module.css';

const AlertDialogOpenContext = createContext(false);

function AlertDialog({ open, defaultOpen = false, onOpenChange, children, ...props }: AlertDialogPrimitive.Root.Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const currentOpen = open ?? uncontrolledOpen;
  const handleOpenChange: AlertDialogPrimitive.Root.Props['onOpenChange'] = (nextOpen, details) => {
    if (open === undefined) setUncontrolledOpen(nextOpen);
    onOpenChange?.(nextOpen, details);
  };

  return (
    <AlertDialogOpenContext.Provider value={currentOpen}>
      <AlertDialogPrimitive.Root
        data-slot="alert-dialog"
        {...props}
        open={open}
        defaultOpen={defaultOpen}
        onOpenChange={handleOpenChange}
      >
        {children}
      </AlertDialogPrimitive.Root>
    </AlertDialogOpenContext.Provider>
  );
}

interface AlertDialogContentProps extends AlertDialogPrimitive.Popup.Props {
  open?: boolean;
}

function AlertDialogContent({ open, className, ...props }: AlertDialogContentProps) {
  const contextOpen = useContext(AlertDialogOpenContext);
  const currentOpen = open ?? contextOpen;
  return (
    <DialogContent
      open={currentOpen}
      backdropClassName={styles.backdrop}
      backdropDataSlot="alert-dialog-overlay"
      data-slot="alert-dialog-content"
      className={clsx(styles.popup, className)}
      {...props}
    />
  );
}

function AlertDialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="alert-dialog-header" className={clsx(styles.header, className)} {...props} />;
}

function AlertDialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="alert-dialog-footer" className={clsx(styles.footer, className)} {...props} />;
}

function AlertDialogTitle(props: AlertDialogPrimitive.Title.Props) {
  return <AlertDialogPrimitive.Title data-slot="alert-dialog-title" className={styles.title} {...props} />;
}

function AlertDialogDescription(props: AlertDialogPrimitive.Description.Props) {
  return <AlertDialogPrimitive.Description data-slot="alert-dialog-description" className={styles.description} {...props} />;
}

function AlertDialogAction({ className, ...props }: React.ComponentProps<typeof Button>) {
  return <Button data-slot="alert-dialog-action" className={clsx(styles.action, className)} {...props} />;
}

function AlertDialogCancel({ className, variant = 'outline', ...props }: AlertDialogPrimitive.Close.Props & Pick<React.ComponentProps<typeof Button>, 'variant'>) {
  return <AlertDialogPrimitive.Close data-slot="alert-dialog-cancel" render={<Button className={className} variant={variant} />} {...props} />;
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
