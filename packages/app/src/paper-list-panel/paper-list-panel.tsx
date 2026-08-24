// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PlusIcon } from 'lucide-react';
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
import { Button } from '@/components/button/Button';
import { PaperListItem } from './paper-list-item';
import styles from './PaperListPanel.module.css';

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
  const [paperToDelete, setPaperToDelete] = useState<PaperListEntry | null>(null);

  return (
    <>
      <Button className={styles.createButton} type="button" onClick={onCreate}>
        <PlusIcon data-icon="inline-start" />
        新建
      </Button>
      <div className={styles.list} aria-label="Paper 列表">
        {papers.map((paper) => (
          <PaperListItem
            key={paper.id}
            paper={paper}
            active={paper.id === currentPaperId}
            editing={paper.id === editingPaperId}
            menuOpen={paper.id === openMenuId}
            onSelect={() => onSelect(paper.id)}
            onMenuOpenChange={(open) => setOpenMenuId(open ? paper.id : null)}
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
              setPaperToDelete(paper);
            }}
          />
        ))}
      </div>
      <AlertDialog
        open={paperToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPaperToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除“{paperToDelete?.name}”？</AlertDialogTitle>
            <AlertDialogDescription>此操作无法撤销。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (paperToDelete) onDelete(paperToDelete.id);
                setPaperToDelete(null);
              }}
            >
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
