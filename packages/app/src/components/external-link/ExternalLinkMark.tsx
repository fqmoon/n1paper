// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { ArrowUpRight } from 'lucide-react';

import styles from './ExternalLinkMark.module.css';

/**
 * The mark that ends a text link which leaves the app.
 *
 * It says one thing only — the press opens somewhere else — so it belongs after
 * the words, never instead of them. An icon-only entry names its destination by
 * the icon itself and gets no mark: an arrow there would describe the press that
 * the icon already implies.
 *
 * It is sized against the label it follows, so the same mark sits correctly in a
 * 0.8rem footer link and in a 0.875rem menu row. The menu's icon grid applies to
 * the leading icon only, so a mark after the words keeps this size instead of
 * being stretched to the row icon.
 *
 * Decorative: the destination is already in the words next to it.
 */
export function ExternalLinkMark() {
  return <ArrowUpRight className={styles.mark} aria-hidden="true" />;
}
