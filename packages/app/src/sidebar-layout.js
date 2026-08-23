// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export const NARROW_MEDIA_QUERY = '(max-width: 899px)';

/** Manage the App sidebar without changing the SDK or Paper view state. */
export class SidebarLayout {
  constructor({
    root,
    sidebar,
    toggle,
    closeButton,
    canvas,
    windowTarget = window,
    documentTarget = document,
    mediaQueryList = windowTarget.matchMedia(NARROW_MEDIA_QUERY),
  }) {
    this._root = root;
    this._sidebar = sidebar;
    this._toggle = toggle;
    this._closeButton = closeButton;
    this._canvas = canvas;
    this._documentTarget = documentTarget;
    this._mediaQueryList = mediaQueryList;
    this._mode = mediaQueryList.matches ? 'narrow' : 'wide';
    this._wideOpen = true;
    this._narrowOpen = false;

    this._listeners = {
      toggle: () => this._toggleSidebar(),
      close: () => {
        this._closeSidebar();
        this._toggle.focus();
      },
      keydown: (event) => this._onKeyDown(event),
      mediaChange: (event) => this._onMediaChange(event),
      canvasPointerDown: (event) => this._onCanvasPointerDown(event),
    };

    toggle.addEventListener('click', this._listeners.toggle);
    closeButton.addEventListener('click', this._listeners.close);
    documentTarget.addEventListener('keydown', this._listeners.keydown);
    mediaQueryList.addEventListener('change', this._listeners.mediaChange);
    canvas.addEventListener('pointerdown', this._listeners.canvasPointerDown, { capture: true });
    this._render();
  }

  get mode() {
    return this._mode;
  }

  get isOpen() {
    return this._isOpen();
  }

  _isOpen() {
    return this._mode === 'wide' ? this._wideOpen : this._narrowOpen;
  }

  _setOpen(open) {
    if (this._mode === 'wide') this._wideOpen = open;
    else this._narrowOpen = open;
    this._render();
  }

  _toggleSidebar() {
    const open = !this._isOpen();
    this._setOpen(open);
    (open ? this._closeButton : this._toggle).focus();
  }

  _closeSidebar() {
    if (this._isOpen()) this._setOpen(false);
  }

  _onKeyDown(event) {
    if (event.key !== 'Escape' || this._mode !== 'narrow' || !this._narrowOpen) return;
    event.preventDefault();
    this._closeSidebar();
    this._toggle.focus();
  }

  _onMediaChange(event) {
    const nextMode = event.matches ? 'narrow' : 'wide';
    if (nextMode === this._mode) return;
    this._mode = nextMode;
    if (nextMode === 'narrow') this._narrowOpen = false;
    this._render();
  }

  _onCanvasPointerDown(event) {
    if (this._mode !== 'narrow' || !this._narrowOpen) return;
    this._closeSidebar();
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  _render() {
    const open = this._isOpen();
    this._root.classList.toggle('sidebar-open', open);
    this._root.classList.toggle('sidebar-collapsed', this._mode === 'wide' && !open);
    this._root.dataset.layoutMode = this._mode;
    this._root.dataset.sidebarOpen = String(open);
    this._sidebar.setAttribute('aria-hidden', String(!open));
    this._sidebar.inert = !open;
    this._toggle.hidden = open;
    this._toggle.setAttribute('aria-expanded', String(open));
    this._toggle.setAttribute('aria-label', open ? '收起侧栏' : '打开侧栏');
    this._closeButton.disabled = !open;
  }

  destroy() {
    this._toggle.removeEventListener('click', this._listeners.toggle);
    this._closeButton.removeEventListener('click', this._listeners.close);
    this._documentTarget.removeEventListener('keydown', this._listeners.keydown);
    this._mediaQueryList.removeEventListener('change', this._listeners.mediaChange);
    this._canvas.removeEventListener('pointerdown', this._listeners.canvasPointerDown, { capture: true });
  }
}
