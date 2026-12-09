// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { PanelLeftClose, PanelLeftOpen, Settings } from 'lucide-react';

import { Button } from '@/components/button/Button';

import { AppMenu } from './app-menu';
import { useWorkspaceSidebar } from './workspace-layout';
export { SIDEBAR_STATE_STORAGE_KEY } from './workspace-layout';

type FocusTarget = 'close' | 'toggle' | null;

export interface SidebarProps {
  children?: ReactNode;
  canvas: HTMLCanvasElement;
  documentTarget?: Document;
  onOpenReleaseNotes(origin?: HTMLElement | null): void;
  onOpenSettings(origin?: HTMLElement | null): void;
  onOpenInputGuide(origin?: HTMLElement | null): void;
  triggerRoot: HTMLElement;
}

export function Sidebar({
  children,
  canvas,
  documentTarget = document,
  onOpenReleaseNotes,
  onOpenSettings,
  onOpenInputGuide,
  triggerRoot,
}: SidebarProps) {
  const { mode, setOpen } = useWorkspaceSidebar('paper');
  const [focusTarget, setFocusTarget] = useState<FocusTarget>(null);
  // The header menu is portalled out of the aside, so it would outlive a closing
  // Sidebar as an ownerless popup. Keep its state where the close paths are.
  const [menuOpen, setMenuOpen] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLElement>(null);
  const toggleButton = useRef<HTMLButtonElement>(null);
  const isOpen = mode !== 'hidden';

  const toggle = () => {
    const nextOpen = !isOpen;
    setOpen(nextOpen);
    setFocusTarget(nextOpen ? 'close' : 'toggle');
  };

  const close = () => {
    setMenuOpen(false);
    if (!isOpen) return;
    setOpen(false);
    setFocusTarget('toggle');
  };

  // Layout can hide the Sidebar without going through `close` (two open
  // sidebars, then the window narrows and Paper yields its place). The menu would
  // otherwise survive as a popup whose trigger just became inert.
  useEffect(() => {
    if (!isOpen) setMenuOpen(false);
  }, [isOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // The menu handles Escape itself and returns focus to its trigger. This
      // listener must not read the same press as a request to close the whole
      // Sidebar, so it stands down while the menu is open — including on the
      // render where the popup is still dismissing.
      if (menuOpen) return;
      if (event.key !== 'Escape' || event.defaultPrevented || mode !== 'overlay') return;
      event.preventDefault();
      close();
    };
    documentTarget.addEventListener('keydown', onKeyDown);
    return () => documentTarget.removeEventListener('keydown', onKeyDown);
  }, [documentTarget, isOpen, menuOpen, mode]);

  useEffect(() => {
    const onCanvasPointerDown = (event: PointerEvent) => {
      // Only reachable because the menu is non-modal: a modal menu would put a
      // full-viewport backdrop here and absorb this press.
      setMenuOpen(false);
      if (mode !== 'overlay') return;
      close();
      // Canceling a mouse side-button pointerdown suppresses the mouseup that
      // the App must cancel to prevent browser back/forward navigation.
      if (event.pointerType !== 'mouse' || (event.button !== 3 && event.button !== 4)) event.preventDefault();
      event.stopImmediatePropagation();
    };
    canvas.addEventListener('pointerdown', onCanvasPointerDown, { capture: true });
    return () => canvas.removeEventListener('pointerdown', onCanvasPointerDown, { capture: true });
  }, [canvas, isOpen, mode]);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    element.setAttribute('aria-hidden', String(!isOpen));
    element.inert = !isOpen;
  }, [isOpen]);

  useLayoutEffect(() => {
    if (focusTarget === 'close') closeButton.current?.focus();
    if (focusTarget === 'toggle') toggleButton.current?.focus();
    if (focusTarget) setFocusTarget(null);
  }, [focusTarget]);

  return (
    <>
      <aside ref={root} id="sidebar" className="sidebar" data-mode={mode} aria-label="工作区侧栏">
        <div className="sidebar-header">
          {/* The wordmark carries its information menu: the menu describes this
              build, so it belongs to the name, not to the Workspace shown below
              it. Name and icon are one trigger, not a title with a button beside
              it, so the whole header item presses the same way. */}
          <AppMenu
            open={menuOpen}
            onOpenChange={setMenuOpen}
            onOpenReleaseNotes={onOpenReleaseNotes}
            onOpenInputGuide={onOpenInputGuide}
          />
          <Button
            className="sidebar-header-close"
            variant="outline"
            size="icon"
            ref={closeButton}
            type="button"
            aria-label="关闭侧栏"
            onClick={close}
          >
            <PanelLeftClose aria-hidden="true" />
          </Button>
        </div>
        <div className="sidebar-content">{children}</div>
        <div className="sidebar-footer">
          <a
            href="https://github.com/fqmoon/n1paper"
            target="_blank"
            rel="noreferrer"
            aria-label="在 GitHub 查看 -1paper 仓库"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.18-3.37-1.18-.46-1.15-1.11-1.46-1.11-1.46-.91-.61.07-.6.07-.6 1 .07 1.54 1.03 1.54 1.03.9 1.53 2.35 1.09 2.92.83.09-.65.35-1.09.64-1.34-2.22-.25-4.56-1.1-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02A9.6 9.6 0 0 1 12 6.8c.85 0 1.7.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.85-2.35 4.69-4.58 4.94.36.31.68.91.68 1.84v2.73c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" fill="currentColor" />
            </svg>
          </a>
          {/* Settings keeps the direct entry: one press, no menu in between.
              `currentTarget` rather than the event itself — the host checks
              `origin.isConnected` to decide where focus returns, and an event
              object silently fails that check. */}
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label="打开设置"
            onClick={(event) => onOpenSettings(event.currentTarget)}
          >
            <Settings aria-hidden="true" />
          </Button>
        </div>
      </aside>
      {createPortal(
        <Button
          variant="outline"
          size="icon"
          ref={toggleButton}
          className="sidebar-toggle"
          type="button"
          aria-controls="sidebar"
          aria-expanded={isOpen}
          aria-label={isOpen ? '收起侧栏' : '打开侧栏'}
          hidden={isOpen}
          onClick={toggle}
        >
          <PanelLeftOpen aria-hidden="true" />
        </Button>,
        triggerRoot,
      )}
    </>
  );
}
