// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PaperListItem } from './paper-list-item';

export interface PaperListEntry {
  id: string;
  name: string;
}

interface PaperListPanelProps {
  papers: PaperListEntry[];
  currentPaperId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}

function PaperListPanel({
  papers,
  currentPaperId,
  onSelect,
  onCreate,
  onRename,
  onDelete,
}: PaperListPanelProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [editingPaperId, setEditingPaperId] = useState<string | null>(null);

  return (
    <>
      <button className="create-paper-btn" type="button" onClick={onCreate}>+ 新建</button>
      <div className="paper-list" aria-label="Paper 列表">
        {papers.map((paper) => (
          <PaperListItem
            key={paper.id}
            paper={paper}
            active={paper.id === currentPaperId}
            editing={paper.id === editingPaperId}
            menuOpen={paper.id === openMenuId}
            onSelect={() => onSelect(paper.id)}
            onMenuToggle={() => setOpenMenuId(openMenuId === paper.id ? null : paper.id)}
            onMenuClose={() => setOpenMenuId(null)}
            onEdit={() => {
              setOpenMenuId(null);
              setEditingPaperId(paper.id);
            }}
            onEditCancel={() => setEditingPaperId(null)}
            onRename={(name) => {
              setEditingPaperId(null);
              onRename(paper.id, name);
            }}
            onDelete={() => {
              setOpenMenuId(null);
              if (confirm(`确定删除“${paper.name}”吗？此操作无法撤销。`)) onDelete(paper.id);
            }}
          />
        ))}
      </div>
    </>
  );
}

export function mountPaperListPanel(
  root: HTMLElement,
  callbacks: Pick<PaperListPanelProps, 'onSelect' | 'onCreate' | 'onRename' | 'onDelete'>,
) {
  const reactRoot = createRoot(root);
  return {
    render(papers: PaperListEntry[], currentPaperId: string | null) {
      reactRoot.render(
        <PaperListPanel
          papers={papers}
          currentPaperId={currentPaperId}
          {...callbacks}
        />,
      );
    },
    destroy() {
      reactRoot.unmount();
    },
  };
}
