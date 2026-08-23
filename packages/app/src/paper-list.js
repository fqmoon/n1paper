// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * @typedef {object} PaperListItem
 * @property {string} id
 * @property {string} name
 */

/** Render and dispatch actions from the Workspace Paper list. */
export class PaperList {
  /**
   * @param {object} options
   * @param {HTMLElement} options.root
   * @param {HTMLButtonElement} options.createButton
   * @param {(id: string) => void} options.onSelect
   * @param {() => void} options.onCreate
   */
  constructor({ root, createButton, onSelect, onCreate }) {
    /** @type {HTMLElement} */
    this._root = root;
    /** @type {HTMLButtonElement} */
    this._createButton = createButton;
    /** @type {(id: string) => void} */
    this._onSelect = onSelect;
    /** @type {() => void} */
    this._onCreate = onCreate;
    /** @type {(event: MouseEvent) => void} */
    this._handleClick = (event) => {
      const button = event.target instanceof Element
        ? event.target.closest('[data-paper-id]')
        : null;
      if (button instanceof HTMLElement && this._root.contains(button)) {
        this._onSelect(button.dataset.paperId);
      }
    };
    /** @type {() => void} */
    this._handleCreate = () => this._onCreate();
    root.addEventListener('click', this._handleClick);
    createButton.addEventListener('click', this._handleCreate);
  }

  /**
   * @param {PaperListItem[]} papers
   * @param {string | null} currentPaperId
   * @returns {void}
   */
  render(papers, currentPaperId) {
    const fragment = document.createDocumentFragment();
    for (const paper of papers) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'paper-list-item';
      button.dataset.paperId = paper.id;
      button.textContent = paper.name;
      const active = paper.id === currentPaperId;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'true');
      fragment.append(button);
    }
    this._root.replaceChildren(fragment);
  }

  /** @returns {void} */
  destroy() {
    this._root.removeEventListener('click', this._handleClick);
    this._createButton.removeEventListener('click', this._handleCreate);
  }
}
