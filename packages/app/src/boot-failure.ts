// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { WebGPUUnavailableError, type WebGPUUnavailableReason } from 'n1paper';

import { t, tList } from './i18n/i18n';
import type { ListMessageKey, TextMessageKey } from './i18n/messages';

/**
 * Everything the static boot overlay knows how to explain. The three WebGPU
 * reasons come from the SDK, which is the only place that can tell them apart;
 * `device-lost` is a startup loss reported by the App runtime, and `unknown`
 * covers everything else that can stop the first frame.
 */
export type BootFailureKind = WebGPUUnavailableReason | 'device-lost' | 'unknown';

export interface BootFailure {
  kind: BootFailureKind;
  /** The raw technical sentence, shown verbatim under the explanation. */
  detail: string;
}

export interface BootFailureCopy {
  title: string;
  /** What went wrong, in terms of what the reader sees: nothing draws. */
  lead: string;
  /** What this particular failure lets the reader do about it. */
  steps: readonly string[];
  /** Browser versions that unlock WebGPU. Only a too-old browser can be fixed this way. */
  versions?: readonly string[];
}

/**
 * Where each failure's sentences live in the message tables. A table of keys
 * rather than of sentences: the words are in `messages.ts`, so a missing
 * translation is a compile error instead of a Chinese paragraph in an English
 * page.
 *
 * Each entry answers one question — "is this something I can fix here?" — and
 * the three WebGPU entries must stay distinct: a supported browser on a machine
 * without a GPU looks like "the site is broken" unless the page says otherwise.
 */
const BOOT_FAILURE_COPY_KEYS = {
  'insecure-context': {
    title: 'boot.failure.insecureContext.title',
    lead: 'boot.failure.insecureContext.lead',
    steps: 'boot.failure.insecureContext.steps',
  },
  'no-navigator-gpu': {
    title: 'boot.failure.noNavigatorGpu.title',
    lead: 'boot.failure.noNavigatorGpu.lead',
    steps: 'boot.failure.noNavigatorGpu.steps',
  },
  'no-adapter': {
    title: 'boot.failure.noAdapter.title',
    lead: 'boot.failure.noAdapter.lead',
    steps: 'boot.failure.noAdapter.steps',
  },
  'device-lost': {
    title: 'boot.failure.deviceLost.title',
    lead: 'boot.failure.deviceLost.lead',
    steps: 'boot.failure.deviceLost.steps',
  },
  unknown: {
    title: 'boot.failure.unknown.title',
    lead: 'boot.failure.unknown.lead',
    steps: 'boot.failure.unknown.steps',
  },
} as const satisfies Record<BootFailureKind, { title: TextMessageKey; lead: TextMessageKey; steps: ListMessageKey }>;

/** The copy for one failure, in the language this page load resolved. */
export function bootFailureCopy(kind: BootFailureKind): BootFailureCopy {
  const keys = BOOT_FAILURE_COPY_KEYS[kind];
  const copy: BootFailureCopy = { title: t(keys.title), lead: t(keys.lead), steps: tList(keys.steps) };
  // Only a browser without WebGPU can be fixed by upgrading it, so only that
  // reason carries a version list.
  return kind === 'no-navigator-gpu'
    ? { ...copy, versions: tList('boot.failure.noNavigatorGpu.versions') }
    : copy;
}

/** Turn any thrown value into the message the failure page quotes. */
export function describeBootError(caught: unknown): string {
  if (caught instanceof Error && caught.message) return caught.message;
  if (typeof caught === 'string' && caught) return caught;
  return t('boot.error.startFailed');
}

/**
 * Map a startup throw to the kind of page to show. Only the SDK's typed error
 * carries a reason; anything else is `unknown` with its message preserved, so a
 * bug report still quotes the original text.
 */
export function classifyBootFailure(caught: unknown): BootFailure {
  if (caught instanceof WebGPUUnavailableError) {
    return { kind: caught.reason, detail: caught.message };
  }
  return { kind: 'unknown', detail: describeBootError(caught) };
}
