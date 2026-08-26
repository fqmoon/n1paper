// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { EllipsisIcon, UploadIcon } from 'lucide-react';
import { useRef } from 'react';
import { Button } from '@/components/button/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/menu/DropdownMenu';
import styles from './PaperListPanel.module.css';

interface WorkspaceMenuProps {
  onImport: (file: File) => void;
}

export function WorkspaceMenu({ onImport }: WorkspaceMenuProps) {
  const fileInput = useRef<HTMLInputElement>(null);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Workspace 菜单"
        render={(
          <Button type="button" variant="ghost" size="icon" className={styles.workspaceMenuButton} />
        )}
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label="Workspace 操作">
        <DropdownMenuItem onClick={() => fileInput.current?.click()}>
          <UploadIcon />
          导入 Paper...
        </DropdownMenuItem>
      </DropdownMenuContent>
      <input
        ref={fileInput}
        type="file"
        accept=".n1paper"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) onImport(file);
          event.currentTarget.value = '';
        }}
      />
    </DropdownMenu>
  );
}
