// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createRoot } from 'react-dom/client';

export interface PaperListItem {
  id: string;
  name: string;
}

interface PaperListPanelProps {
  papers: PaperListItem[];
  currentPaperId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

function PaperListPanel({ papers, currentPaperId, onSelect, onCreate }: PaperListPanelProps) {
  return (
    <>
      <button className="create-paper-btn" type="button" onClick={onCreate}>+ 新建</button>
      <div className="paper-list" aria-label="Paper 列表">
        {papers.map((paper) => {
          const active = paper.id === currentPaperId;
          return (
            <button
              key={paper.id}
              type="button"
              className={`paper-list-item${active ? ' active' : ''}`}
              aria-current={active ? 'true' : undefined}
              onClick={() => onSelect(paper.id)}
            >
              {paper.name}
            </button>
          );
        })}
      </div>
    </>
  );
}

export function mountPaperListPanel(
  root: HTMLElement,
  callbacks: Pick<PaperListPanelProps, 'onSelect' | 'onCreate'>,
) {
  const reactRoot = createRoot(root);
  return {
    render(papers: PaperListItem[], currentPaperId: string | null) {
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
