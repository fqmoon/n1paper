// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createRoot } from 'react-dom/client';

export interface PaperListItem {
  id: string;
  name: string;
}

interface PaperListProps {
  papers: PaperListItem[];
  currentPaperId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

function PaperList({ papers, currentPaperId, onSelect, onCreate }: PaperListProps) {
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

export function mountPaperList(
  root: HTMLElement,
  callbacks: Pick<PaperListProps, 'onSelect' | 'onCreate'>,
) {
  const reactRoot = createRoot(root);
  return {
    render(papers: PaperListItem[], currentPaperId: string | null) {
      reactRoot.render(
        <PaperList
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
