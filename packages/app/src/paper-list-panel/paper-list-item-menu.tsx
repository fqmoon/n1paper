// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { ArrowUpToLineIcon, DownloadIcon, EllipsisIcon, PencilIcon, TrashIcon } from 'lucide-react';
import { Button } from '@/components/button/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/menu/DropdownMenu';
import styles from './PaperListPanel.module.css';

interface PaperListItemMenuProps {
  paperName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRename: () => void;
  onMoveToTop: () => void;
  onExport: () => void;
  onDelete: () => void;
}

export function PaperListItemMenu({
  paperName,
  open,
  onOpenChange,
  onRename,
  onMoveToTop,
  onExport,
  onDelete,
}: PaperListItemMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        aria-label={`${paperName} 的菜单`}
        render={(
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={styles.menuButton}
          />
        )}
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label={`${paperName} 操作`}>
        <DropdownMenuItem onClick={onRename}>
          <PencilIcon />
          重命名
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onMoveToTop}>
          <ArrowUpToLineIcon />
          置顶
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onExport}>
          <DownloadIcon />
          导出
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onClick={onDelete}>
          <TrashIcon />
          删除
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
