// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useId, useLayoutEffect, useRef } from 'react';

interface PaperListItemMenuProps {
  paperName: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onRename: () => void;
  onDelete: () => void;
}

export function PaperListItemMenu({
  paperName,
  open,
  onToggle,
  onClose,
  onRename,
  onDelete,
}: PaperListItemMenuProps) {
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!open || !buttonRef.current || !menuRef.current) return;
    const buttonRect = buttonRef.current.getBoundingClientRect();
    const menuRect = menuRef.current.getBoundingClientRect();
    const gap = 4;
    const top = buttonRect.bottom + gap + menuRect.height <= window.innerHeight
      ? buttonRect.bottom + gap
      : buttonRect.top - menuRect.height - gap;
    menuRef.current.style.top = `${Math.max(gap, top)}px`;
    menuRef.current.style.left = `${Math.max(gap, buttonRect.right - menuRect.width)}px`;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    firstItemRef.current?.focus();
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  return (
    <div ref={rootRef} className="paper-list-item-menu-root">
      <button
        ref={buttonRef}
        type="button"
        className="paper-list-menu-button"
        aria-label={`${paperName} 的菜单`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={onToggle}
      >
        ⋯
      </button>
      {open && (
        <div ref={menuRef} id={menuId} className="paper-list-item-menu" role="menu" aria-label={`${paperName} 操作`}>
          <button ref={firstItemRef} type="button" role="menuitem" onClick={onRename}>重命名</button>
          <button type="button" className="danger" role="menuitem" onClick={onDelete}>删除</button>
        </div>
      )}
    </div>
  );
}
