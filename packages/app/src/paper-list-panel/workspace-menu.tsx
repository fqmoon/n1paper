// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { DownloadIcon, EllipsisIcon, PenLineIcon, Trash2Icon, UploadIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/button/Button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/dialog/AlertDialog';
import { Input } from '@/components/input/Input';
import { t } from '@/i18n/i18n';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/menu/DropdownMenu';
import styles from './PaperListPanel.module.css';

interface WorkspaceMenuProps {
  disabled?: boolean;
  onCreateLogoPaper: () => void;
  onImport: (file: File) => void;
  onClearWorkspace: () => void;
  onExportWorkspace: () => Promise<void>;
}

export function WorkspaceMenu({ disabled = false, onCreateLogoPaper, onImport, onClearWorkspace, onExportWorkspace }: WorkspaceMenuProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [clearConfirmation, setClearConfirmation] = useState('');
  const [exporting, setExporting] = useState(false);

  const closeClearDialog = () => {
    setClearDialogOpen(false);
    setClearConfirmation('');
  };

  // The word the dialog quotes and the word the confirm button compares against
  // come from one key: a translation cannot change one and leave the other.
  const confirmationToken = t('workspace.clearConfirm.token');

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        aria-label={t('workspace.menu.label')}
        render={(
          <Button type="button" variant="ghost" size="icon" className={styles.workspaceMenuButton} disabled={disabled} />
        )}
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label={t('workspace.menu.actionsLabel')}>
        <DropdownMenuItem disabled={disabled} onClick={onCreateLogoPaper}>
          <PenLineIcon />
          {t('workspace.newLogoPaper')}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} onClick={() => fileInput.current?.click()}>
          <UploadIcon />
          {t('workspace.import')}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={disabled || exporting}
          onClick={async () => {
            if (exporting) return;
            setExporting(true);
            try {
              await onExportWorkspace();
            } finally {
              setExporting(false);
            }
          }}
        >
          <DownloadIcon />
          {t('workspace.export')}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} variant="destructive" onClick={() => setClearDialogOpen(true)}>
          <Trash2Icon />
          {t('workspace.clear')}
        </DropdownMenuItem>
      </DropdownMenuContent>
      {/* Native file selection needs FileList and an OS picker; the shared Input serves editable text. */}
      <input
        ref={fileInput}
        disabled={disabled}
        type="file"
        accept=".n1paper"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) onImport(file);
          event.currentTarget.value = '';
        }}
      />
      <AlertDialog
        open={clearDialogOpen}
        onOpenChange={(open) => {
          if (!open) closeClearDialog();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('workspace.clearConfirm.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('workspace.clearConfirm.description', confirmationToken)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            aria-label={t('workspace.clearConfirm.field')}
            value={clearConfirmation}
            onChange={(event) => setClearConfirmation(event.target.value)}
          />
          <AlertDialogFooter>
            <AlertDialogCancel label={t('common.cancel')} onClick={closeClearDialog} />
            <AlertDialogAction
              label={t('common.confirm')}
              variant="destructive"
              disabled={disabled || clearConfirmation !== confirmationToken}
              onClick={() => {
                onClearWorkspace();
                closeClearDialog();
              }}
            />
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DropdownMenu>
  );
}
