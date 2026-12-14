// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { X } from 'lucide-react';
import { Fragment } from 'react';

import {
  DialogBody,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogRoot,
  DialogTitle,
  type DialogFinalFocus,
} from '@/components/dialog/Dialog';
import type { PrimaryPanModifier } from '@/input/canvas-input';
import { t } from '@/i18n/i18n';
import { settingLabel } from '@/settings/setting-labels';

import { guideIntents, tokenText, type GuideInput } from './input-guide-catalog';
import styles from './input-guide-panel.module.css';

export interface InputGuidePanelProps {
  open: boolean;
  /** Which primary modifier the Canvas uses for pan on this platform. */
  primary: PrimaryPanModifier;
  /** Where focus goes on close; entries pass themselves, keyed openings leave it to the primitive. */
  finalFocus?: DialogFinalFocus;
  onOpenChange(open: boolean): void;
}

/** Every way to express one intent or one of its labelled blocks. */
function Inputs({ inputs }: { inputs: readonly GuideInput[] }) {
  return <div className={styles.inputs} data-slot="guide-inputs">
    {inputs.map((input) => <span key={input.keys.map(tokenText).join('+')} className={styles.input} data-slot="guide-input">
      <span className={styles.keys}>
        {input.keys.map((key, keyIndex) => <Fragment key={`${keyIndex}-${tokenText(key)}`}>
          {keyIndex > 0 && <span className={styles.separator} aria-hidden="true">+</span>}
          <kbd className={styles.key}>{tokenText(key)}</kbd>
        </Fragment>)}
      </span>
      {/* Only the inputs a switch can change carry the switch's name, and the
          position that switch has to be in; "no switch" is the norm and does
          not need saying. */}
      {input.setting && <span className={styles.marker} data-slot="guide-marker">
        {t('guide.settingMarker', settingLabel(input.setting.name), input.setting.on)}
      </span>}
    </span>)}
  </div>;
}

/**
 * A read-only manual of how this build reads input: intent on the left, the ways
 * to express it on the right. Its only entry is the app menu in the
 * Sidebar header, next to the release notes: both describe the build rather than
 * the Paper in front of the reader.
 *
 * It is a manual, not an explanation: two columns, no sentences. The intent
 * carries all the wording an input needs — 平移 and 缩放 are intents of their
 * own rather than blocks inside a broader one, so the reader never has to look
 * two labels up to know what a key does.
 *
 * It describes capability, not current state — it never reads a setting, so an
 * input whose behaviour a switch can change only names that switch and the
 * position it needs. Do not "fix" those lines by removing them when the switch
 * is in the other position; the guide does not know which position it is in.
 * The same gesture can appear under two intents. Where a switch decides what it
 * does, the two lines carry opposite positions: a single-finger drag writes
 * while finger drawing is on and pans while it is off. Where the gesture simply
 * does both, it is listed in both columns with no marker at all: two fingers
 * pan and zoom at once, and no switch changes that.
 *
 * The shell is the release notes' shape — a fixed title row with the close
 * button, one scrolling body, no footer — so the two neighbouring surfaces do
 * not remeasure each other. Padding sits on the rows, which keeps the body's
 * scrollbar against the dialog edge.
 */
export function InputGuidePanel({ finalFocus, onOpenChange, open, primary }: InputGuidePanelProps) {
  return <DialogRoot open={open} onOpenChange={onOpenChange}>
    <DialogContent finalFocus={finalFocus} centered className={styles.popup} aria-label={t('appMenu.inputGuide')}>
      <DialogHeader className={styles.header}>
        <DialogTitle>{t('appMenu.inputGuide')}</DialogTitle>
        <DialogClose aria-label={t('inputGuide.close')}>
          <X size={18} aria-hidden="true" />
        </DialogClose>
      </DialogHeader>
      <DialogBody className={styles.body} role="region" aria-label={t('inputGuide.body')} tabIndex={0}>
        {guideIntents(primary).map((intent) => <section key={intent.name} className={styles.intent} data-slot="guide-intent">
          <h3 className={styles.intentName} data-slot="guide-intent-name">{t(intent.name)}</h3>
          <Inputs inputs={intent.inputs} />
        </section>)}
      </DialogBody>
    </DialogContent>
  </DialogRoot>;
}
