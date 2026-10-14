// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import styles from './invalid-input-feedback.module.css';

export function shakeInvalidInput(input: HTMLInputElement): void {
  input.classList.remove(styles.shake);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // Flush the removal so another failed confirmation restarts the CSS animation.
  void input.offsetWidth;
  input.classList.add(styles.shake);
}
