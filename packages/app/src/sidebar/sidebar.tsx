// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { PanelLeftClose, PanelLeftOpen, Settings } from 'lucide-react';

import { Button } from '@/components/button/Button';
import { t } from '@/i18n/i18n';

import { AppMenu } from './app-menu';
import { GitHubMark, GITHUB_REPOSITORY_URL } from './github-mark';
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
      // While a menu is open its own layer takes this press, so the path below
      // only runs when nothing is over the Canvas. The menu is cleared here
      // anyway: the Sidebar owns it, and every close path has to take it down.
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
      <aside ref={root} id="sidebar" className="sidebar" data-mode={mode} aria-label={t('sidebar.label')}>
        <div className="sidebar-header">
          {/* The wordmark carries its app menu: the menu describes this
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
            aria-label={t('sidebar.close')}
            onClick={close}
          >
            <PanelLeftClose aria-hidden="true" />
          </Button>
        </div>
        <div className="sidebar-content">{children}</div>
        <div className="sidebar-footer">
          <a
            href={GITHUB_REPOSITORY_URL}
            target="_blank"
            rel="noreferrer"
            aria-label={t('sidebar.repository')}
          >
            <GitHubMark />
          </a>
          {/* Settings keeps the direct entry: one press, no menu in between.
              `currentTarget` rather than the event itself — the host checks
              `origin.isConnected` to decide where focus returns, and an event
              object silently fails that check. */}
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label={t('sidebar.openSettings')}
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
          aria-label={t('sidebar.toggle', isOpen)}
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
