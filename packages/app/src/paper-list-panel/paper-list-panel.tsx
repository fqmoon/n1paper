// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useState } from 'react';
import { Plus } from 'lucide-react';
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
import { t } from '@/i18n/i18n';
import { PaperListItem } from './paper-list-item';
import { WorkspaceMenu } from './workspace-menu';
import styles from './PaperListPanel.module.css';

import type { PaperListEntry } from '../paper-workspace/contracts';

export interface PaperListPanelProps {
  actionsDisabled?: boolean;
  navigationDisabled?: boolean;
  papers: PaperListEntry[];
  currentPaperId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onCreateLogoPaper: () => void;
  onImport: (file: File) => void;
  onClearWorkspace: () => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onMoveToTop: (id: string) => void;
  onExport: (id: string, name: string) => void;
  onExportWorkspace: () => Promise<void>;
  onDelete: (id: string) => void;
}

export function PaperListPanel({
  actionsDisabled = false,
  navigationDisabled = false,
  papers,
  currentPaperId,
  onSelect,
  onCreate,
  onCreateLogoPaper,
  onImport,
  onClearWorkspace,
  onRename,
  onDuplicate,
  onMoveToTop,
  onExport,
  onExportWorkspace,
  onDelete,
}: PaperListPanelProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [editingPaperId, setEditingPaperId] = useState<string | null>(null);
  const [paperToDelete, setPaperToDelete] = useState<PaperListEntry | null>(null);

  return (
    <>
      <div className={styles.headerActions}>
        <Button className={styles.createButton} type="button" disabled={navigationDisabled} onClick={onCreate}>
          <Plus data-icon="inline-start" />
          {t('paper.create')}
        </Button>
        <WorkspaceMenu
          disabled={actionsDisabled}
          onCreateLogoPaper={onCreateLogoPaper}
          onImport={onImport}
          onClearWorkspace={onClearWorkspace}
          onExportWorkspace={onExportWorkspace}
        />
      </div>
      <div className={styles.list} aria-label={t('paper.list.label')}>
        {papers.map((paper) => (
          <PaperListItem
            key={paper.id}
            actionsDisabled={actionsDisabled}
            navigationDisabled={navigationDisabled}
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
            onMoveToTop={() => onMoveToTop(paper.id)}
            onDuplicate={() => {
              setOpenMenuId(null);
              onDuplicate(paper.id);
            }}
            onExport={() => onExport(paper.id, paper.name)}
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
            <AlertDialogTitle>{t('paper.delete.title', paperToDelete?.name ?? '')}</AlertDialogTitle>
            <AlertDialogDescription>{t('common.irreversible')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel label={t('common.cancel')} />
            <AlertDialogAction
              label={t('common.confirm')}
              variant="destructive"
              onClick={() => {
                if (paperToDelete) onDelete(paperToDelete.id);
                setPaperToDelete(null);
              }}
            />
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
