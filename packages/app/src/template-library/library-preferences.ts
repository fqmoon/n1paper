// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { getDefaultStorage, type AppSettingsStorage } from '../settings/app-settings';
import { DEFAULT_PREVIEW_TIER, isPreviewTier, type PreviewTier } from './preview-tiers';

/**
 * The three groups the library can present. They are directory sources, not a
 * user-defined taxonomy, and their order is fixed.
 */
export type TemplateLibraryGroup = 'user' | 'system' | 'experimental';

export const TEMPLATE_LIBRARY_GROUPS: readonly TemplateLibraryGroup[] = Object.freeze(['user', 'system', 'experimental']);

/** Only the experimental group starts collapsed: stable presets stay in view. */
export const DEFAULT_COLLAPSED_GROUPS: readonly TemplateLibraryGroup[] = Object.freeze(['experimental']);

/**
 * Where the library was last scrolled to. A card anchor keeps the first fully
 * visible card at the same offset; a group anchor is used when no card is
 * fully visible, so restoring degrades to the section heading and then to the
 * top instead of jumping to an unrelated place.
 */
export type TemplateLibraryScrollAnchor =
  | { readonly kind: 'card'; readonly uuid: string; readonly group: TemplateLibraryGroup; readonly offset: number }
  | { readonly kind: 'group'; readonly group: TemplateLibraryGroup; readonly offset: number };

export const COLLAPSED_GROUPS_STORAGE_KEY = 'n1paper.app.template-library-collapsed-groups';
export const SCROLL_ANCHOR_STORAGE_KEY = 'n1paper.app.template-library-scroll-anchor';
export const PREVIEW_TIER_STORAGE_KEY = 'n1paper.app.template-library-preview-tier';

function isTemplateLibraryGroup(value: unknown): value is TemplateLibraryGroup {
  return typeof value === 'string' && (TEMPLATE_LIBRARY_GROUPS as readonly string[]).includes(value);
}

function isFiniteOffset(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function parseCollapsedGroups(value: unknown): TemplateLibraryGroup[] {
  if (!Array.isArray(value)) return [...DEFAULT_COLLAPSED_GROUPS];
  const groups: TemplateLibraryGroup[] = [];
  for (const entry of value) {
    if (!isTemplateLibraryGroup(entry)) return [...DEFAULT_COLLAPSED_GROUPS];
    if (!groups.includes(entry)) groups.push(entry);
  }
  return groups;
}

function parseAnchor(value: unknown): TemplateLibraryScrollAnchor | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.kind === 'card'
    && typeof record.uuid === 'string' && record.uuid !== ''
    && isTemplateLibraryGroup(record.group)
    && isFiniteOffset(record.offset)) {
    return { kind: 'card', uuid: record.uuid, group: record.group, offset: record.offset };
  }
  if (record.kind === 'group' && isTemplateLibraryGroup(record.group) && isFiniteOffset(record.offset)) {
    return { kind: 'group', group: record.group, offset: record.offset };
  }
  return null;
}

function readJson(storage: AppSettingsStorage | null, key: string): unknown {
  if (!storage) return undefined;
  try {
    const raw = storage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function writeJson(storage: AppSettingsStorage | null, key: string, value: unknown): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // A preference storage failure must not break template-library interaction.
  }
}

export function loadCollapsedGroups(storage: AppSettingsStorage | null = getDefaultStorage()): TemplateLibraryGroup[] {
  const value = readJson(storage, COLLAPSED_GROUPS_STORAGE_KEY);
  return value === undefined ? [...DEFAULT_COLLAPSED_GROUPS] : parseCollapsedGroups(value);
}

export function saveCollapsedGroups(
  groups: Iterable<TemplateLibraryGroup>,
  storage: AppSettingsStorage | null = getDefaultStorage(),
): void {
  const value = Array.from(groups);
  for (const group of value) {
    if (!isTemplateLibraryGroup(group)) return;
  }
  writeJson(storage, COLLAPSED_GROUPS_STORAGE_KEY, value);
}

export function loadScrollAnchor(storage: AppSettingsStorage | null = getDefaultStorage()): TemplateLibraryScrollAnchor | null {
  const value = readJson(storage, SCROLL_ANCHOR_STORAGE_KEY);
  return value === undefined ? null : parseAnchor(value);
}

export function saveScrollAnchor(
  anchor: TemplateLibraryScrollAnchor,
  storage: AppSettingsStorage | null = getDefaultStorage(),
): void {
  if (parseAnchor(anchor) === null) return;
  writeJson(storage, SCROLL_ANCHOR_STORAGE_KEY, anchor);
}

export function loadPreviewTier(storage: AppSettingsStorage | null = getDefaultStorage()): PreviewTier {
  if (!storage) return DEFAULT_PREVIEW_TIER;
  try {
    const value = storage.getItem(PREVIEW_TIER_STORAGE_KEY);
    return isPreviewTier(value) ? value : DEFAULT_PREVIEW_TIER;
  } catch {
    return DEFAULT_PREVIEW_TIER;
  }
}

export function savePreviewTier(tier: PreviewTier, storage: AppSettingsStorage | null = getDefaultStorage()): void {
  if (!storage || !isPreviewTier(tier)) return;
  try {
    // The tier is a single value, so it is stored as plain text like the other
    // App settings rather than encoded as JSON.
    storage.setItem(PREVIEW_TIER_STORAGE_KEY, tier);
  } catch {
    // A preference storage failure must not break template-library interaction.
  }
}
