// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Input } from '@/components/input/Input';
import { t } from '@/i18n/i18n';
import { ListItemRow, ListItemRowButton, ListItemRowLabel } from '@/components/list-item-row/ListItemRow';
import type { PaperListEntry } from '../paper-workspace/contracts';
import { PaperListItemMenu } from './paper-list-item-menu';
import styles from './PaperListPanel.module.css';

interface PaperListItemProps {
  actionsDisabled?: boolean;
  navigationDisabled?: boolean;
  paper: PaperListEntry;
  active: boolean;
  editing: boolean;
  menuOpen: boolean;
  onSelect: () => void;
  onMenuOpenChange: (open: boolean) => void;
  onEdit: () => void;
  onEditCancel: () => void;
  onRename: (name: string) => void;
  onDuplicate: () => void;
  onMoveToTop: () => void;
  onExport: () => void;
  onDelete: () => void;
}

export function PaperListItem({
  actionsDisabled = false,
  navigationDisabled = false,
  paper,
  active,
  editing,
  menuOpen,
  onSelect,
  onMenuOpenChange,
  onEdit,
  onEditCancel,
  onRename,
  onDuplicate,
  onMoveToTop,
  onExport,
  onDelete,
}: PaperListItemProps) {
  const [draftName, setDraftName] = useState(paper.name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) return;
    setDraftName(paper.name);
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing, paper.name]);

  const submitRename = () => {
    const name = draftName.trim();
    if (name) onRename(name);
    else queueMicrotask(() => inputRef.current?.focus());
  };

  return (
    <ListItemRow
      className={clsx(styles.row, active && styles.selected)}
      menu={<PaperListItemMenu
        disabled={actionsDisabled}
        paperName={paper.name}
        open={menuOpen}
        onOpenChange={onMenuOpenChange}
        onRename={onEdit}
        onDuplicate={onDuplicate}
        onMoveToTop={onMoveToTop}
        onExport={onExport}
        onDelete={onDelete}
      />}
    >
      {editing ? (
        <Input
          ref={inputRef}
          className={styles.nameInput}
          disabled={actionsDisabled}
          aria-label={t('paper.item.renameField', paper.name)}
          aria-invalid={draftName.trim() ? undefined : 'true'}
          value={draftName}
          onChange={(event) => setDraftName(event.target.value)}
          onBlur={submitRename}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submitRename();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              onEditCancel();
            }
          }}
        />
      ) : (
        <ListItemRowButton
          type="button"
          disabled={navigationDisabled}
          data-paper-id={paper.id}
          aria-current={active ? 'true' : undefined}
          onClick={onSelect}
        >
          <ListItemRowLabel>{paper.name}</ListItemRowLabel>
        </ListItemRowButton>
      )}
    </ListItemRow>
  );
}
