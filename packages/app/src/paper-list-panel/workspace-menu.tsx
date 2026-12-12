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

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        aria-label="Workspace 菜单"
        render={(
          <Button type="button" variant="ghost" size="icon" className={styles.workspaceMenuButton} disabled={disabled} />
        )}
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label="Workspace 操作">
        <DropdownMenuItem disabled={disabled} onClick={onCreateLogoPaper}>
          <PenLineIcon />
          新建 Logo Paper
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} onClick={() => fileInput.current?.click()}>
          <UploadIcon />
          导入 Paper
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
          导出工作区
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} variant="destructive" onClick={() => setClearDialogOpen(true)}>
          <Trash2Icon />
          清空工作区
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
            <AlertDialogTitle>清空工作区？</AlertDialogTitle>
            <AlertDialogDescription>
              所有 Paper 将被永久删除。请输入“清空工作区”以确认。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            aria-label="确认清空工作区"
            value={clearConfirmation}
            onChange={(event) => setClearConfirmation(event.target.value)}
          />
          <AlertDialogFooter>
            <AlertDialogCancel label="取消" onClick={closeClearDialog} />
            <AlertDialogAction
              label="确认"
              variant="destructive"
              disabled={disabled || clearConfirmation !== '清空工作区'}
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
