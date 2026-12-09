// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { X } from 'lucide-react';
import { useEffect } from 'react';

import { DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogRoot, DialogTitle, type DialogFinalFocus } from '@/components/dialog/Dialog';
import { ExternalLinkMark } from '@/components/external-link/ExternalLinkMark';

import type { Release } from './changelog';
import { markVersionSeen } from './previous-version';
import styles from './release-notes-panel.module.css';

const RELEASE_NOTES_TITLE = '版本说明';

/** The whole history, which this panel deliberately does not try to hold. */
export const CHANGELOG_URL = 'https://github.com/fqmoon/n1paper/blob/master/packages/app/CHANGELOG.md';

export interface ReleaseNotesPanelProps {
  open: boolean;
  /** The newest release, or null when the document could not be read. */
  release: Release | null;
  /** Named as "之前用的是 …"; null when there is nothing valid to name. */
  previousVersion: string | null;
  /** Where focus goes on close; the launch announcement leaves it to the primitive. */
  finalFocus?: DialogFinalFocus;
  onOpenChange(open: boolean): void;
}

/**
 * The one surface that shows what this build changed. It has two entries — the
 * launch announcement and the standing one in the Sidebar header's information
 * menu — which share this path and the single "already seen" write below; the
 * panel must never grow a second content path.
 *
 * Opening the panel is what records the shown version, and the write lives here
 * rather than in the host, so "已读" has exactly one place that can do it.
 */
export function ReleaseNotesPanel({ finalFocus, open, release, previousVersion, onOpenChange }: ReleaseNotesPanelProps) {
  useEffect(() => {
    if (open) markVersionSeen();
  }, [open]);

  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogContent finalFocus={finalFocus} centered className={styles.popup} aria-label={RELEASE_NOTES_TITLE}>
        <DialogHeader className={styles.header}>
          <div className={styles.titleGroup}>
            <DialogTitle>{RELEASE_NOTES_TITLE}</DialogTitle>
            {release && <span className={styles.release}>
              <span className={styles.version}>{release.version}</span>
              <span>·</span>
              <span>{release.date}</span>
            </span>}
          </div>
          <DialogClose aria-label={`关闭${RELEASE_NOTES_TITLE}`}>
            <X size={18} aria-hidden="true" />
          </DialogClose>
        </DialogHeader>
        <DialogBody className={styles.body} role="region" aria-label={`${RELEASE_NOTES_TITLE}内容`} tabIndex={0}>
          {release
            ? release.groups.map((group) => <section key={group.name} className={styles.group}>
              <h3 className={styles.groupTitle}>{group.name}</h3>
              <ul className={styles.items}>
                {group.items.map((item, index) => <li key={`${group.name}-${index}`} className={styles.item}>{item}</li>)}
              </ul>
            </section>)
            : <p className={styles.empty}>这一版的更新记录没有读到。</p>}
        </DialogBody>
        <DialogFooter className={styles.footer}>
          {previousVersion !== null && <span className={styles.previous}>之前用的是 {previousVersion}</span>}
          <a className={styles.link} href={CHANGELOG_URL} target="_blank" rel="noreferrer">
            查看全部更新记录
            <ExternalLinkMark />
          </a>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}
