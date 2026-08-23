// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export const NARROW_MEDIA_QUERY = '(max-width: 899px)';
export const SIDEBAR_STATE_STORAGE_KEY = 'n1paper.app.sidebar-open';

function getLocalStorage(windowTarget) {
  try {
    return windowTarget.localStorage;
  } catch {
    return null;
  }
}

function readStoredOpen(storage) {
  if (!storage) return null;
  try {
    const value = storage.getItem(SIDEBAR_STATE_STORAGE_KEY);
    if (value === 'true') return true;
    if (value === 'false') return false;
  } catch {
    // Fall back to the mode-specific default when storage is unavailable.
  }
  return null;
}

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
    storage,
  }) {
    this._root = root;
    this._sidebar = sidebar;
    this._toggle = toggle;
    this._closeButton = closeButton;
    this._canvas = canvas;
    this._documentTarget = documentTarget;
    this._mediaQueryList = mediaQueryList;
    this._mode = mediaQueryList.matches ? 'narrow' : 'wide';
    this._storage = storage === undefined ? getLocalStorage(windowTarget) : storage;
    this._wideOpen = readStoredOpen(this._storage) ?? true;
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
    return this._mode === 'wide' ? this._wideOpen : this._narrowOpen;
  }

  _setOpen(open) {
    if (this._mode === 'wide') {
      if (this._wideOpen === open) return;
      this._wideOpen = open;
      try {
        this._storage?.setItem(SIDEBAR_STATE_STORAGE_KEY, String(open));
      } catch {
        // Storage failures must not prevent the sidebar from changing state.
      }
    } else {
      if (this._narrowOpen === open) return;
      this._narrowOpen = open;
    }
    this._render();
  }

  _toggleSidebar() {
    const open = !this.isOpen;
    this._setOpen(open);
    (open ? this._closeButton : this._toggle).focus();
  }

  _closeSidebar() {
    if (this.isOpen) this._setOpen(false);
  }

  _onKeyDown(event) {
    if (event.key !== 'Escape' || this._mode !== 'narrow' || !this.isOpen) return;
    event.preventDefault();
    this._closeSidebar();
    this._toggle.focus();
  }

  _onMediaChange(event) {
    const nextMode = event.matches ? 'narrow' : 'wide';
    if (nextMode === this._mode) return;
    this._mode = nextMode;
    if (nextMode === 'narrow') this._narrowOpen = false;
    this._renderWithoutTransition();
  }

  _onCanvasPointerDown(event) {
    if (this._mode !== 'narrow' || !this.isOpen) return;
    this._closeSidebar();
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  _renderWithoutTransition() {
    const previousTransition = this._sidebar.style.getPropertyValue('transition');
    const previousPriority = this._sidebar.style.getPropertyPriority('transition');
    this._sidebar.style.setProperty('transition', 'none');
    try {
      this._render();
      void this._sidebar.offsetWidth;
    } finally {
      if (previousTransition) this._sidebar.style.setProperty('transition', previousTransition, previousPriority);
      else this._sidebar.style.removeProperty('transition');
    }
  }

  _render() {
    const open = this.isOpen;
    this._root.classList.toggle('sidebar-open', open);
    this._root.classList.toggle('sidebar-collapsed', !open);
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
