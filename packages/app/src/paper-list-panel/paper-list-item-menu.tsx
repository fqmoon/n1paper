// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { ArrowUpToLineIcon, CopyIcon, DownloadIcon, EllipsisIcon, PencilIcon, TrashIcon } from 'lucide-react';
import { Button } from '@/components/button/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/menu/DropdownMenu';
import { t } from '@/i18n/i18n';
import styles from './PaperListPanel.module.css';

interface PaperListItemMenuProps {
  disabled?: boolean;
  paperName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRename: () => void;
  onDuplicate: () => void;
  onMoveToTop: () => void;
  onExport: () => void;
  onDelete: () => void;
}

export function PaperListItemMenu({
  disabled = false,
  paperName,
  open,
  onOpenChange,
  onRename,
  onDuplicate,
  onMoveToTop,
  onExport,
  onDelete,
}: PaperListItemMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        disabled={disabled}
        aria-label={t('paper.item.menuAria', paperName)}
        render={(
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={styles.menuButton}
            disabled={disabled}
          />
        )}
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label={t('paper.item.actionsAria', paperName)}>
        <DropdownMenuItem disabled={disabled} onClick={onRename}>
          <PencilIcon />
          {t('common.rename')}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} onClick={onDuplicate}>
          <CopyIcon />
          {t('paper.item.duplicate')}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} onClick={onMoveToTop}>
          <ArrowUpToLineIcon />
          {t('paper.item.moveToTop')}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} onClick={onExport}>
          <DownloadIcon />
          {t('paper.item.export')}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} variant="destructive" onClick={onDelete}>
          <TrashIcon />
          {t('common.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
