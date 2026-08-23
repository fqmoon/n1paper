// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useRef, useState } from 'react';
import type { PaperListEntry } from './paper-list-panel';
import { PaperListItemMenu } from './paper-list-item-menu';

interface PaperListItemProps {
  paper: PaperListEntry;
  active: boolean;
  editing: boolean;
  menuOpen: boolean;
  onSelect: () => void;
  onMenuToggle: () => void;
  onMenuClose: () => void;
  onEdit: () => void;
  onEditCancel: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
}

export function PaperListItem({
  paper,
  active,
  editing,
  menuOpen,
  onSelect,
  onMenuToggle,
  onMenuClose,
  onEdit,
  onEditCancel,
  onRename,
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
    <div className={`paper-list-row${active ? ' active' : ''}`}>
      {editing ? (
        <input
          ref={inputRef}
          className="paper-list-name-input"
          aria-label={`重命名 ${paper.name}`}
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
        <button
          type="button"
          className="paper-list-item"
          aria-current={active ? 'true' : undefined}
          onClick={onSelect}
        >
          {paper.name}
        </button>
      )}
      <PaperListItemMenu
        paperName={paper.name}
        open={menuOpen}
        onToggle={onMenuToggle}
        onClose={onMenuClose}
        onRename={onEdit}
        onDelete={onDelete}
      />
    </div>
  );
}
