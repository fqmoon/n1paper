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
        aria-label={`${paperName} 的菜单`}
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
      <DropdownMenuContent align="end" aria-label={`${paperName} 操作`}>
        <DropdownMenuItem disabled={disabled} onClick={onRename}>
          <PencilIcon />
          重命名
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} onClick={onDuplicate}>
          <CopyIcon />
          创建副本
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} onClick={onMoveToTop}>
          <ArrowUpToLineIcon />
          置顶
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} onClick={onExport}>
          <DownloadIcon />
          导出
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} variant="destructive" onClick={onDelete}>
          <TrashIcon />
          删除
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
