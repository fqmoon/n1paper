// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * The declared preview box sizes. Nothing here is measured: the tier is a
 * statement of intent, and both the card and the render target are derived
 * from it. See `docs/adr/0011-template-library-card-size.md` for the
 * derivation of these numbers and the narrowest-layout column counts.
 */
export type PreviewTier = 'small' | 'medium' | 'large';

/** The preview box's CSS size. The card adds its own fixed chrome around it. */
export interface DeclaredPreviewSize {
  readonly cssWidth: number;
  readonly cssHeight: number;
}

/** Preview aspect ratio. Changing it is a new visual decision, not a setting. */
export const PREVIEW_ASPECT_RATIO = 4 / 3;

export const PREVIEW_TIERS: readonly PreviewTier[] = Object.freeze(['small', 'medium', 'large']);

/**
 * Small keeps two columns at the 360 CSS px support floor, medium and large
 * stay in one column. The heights are exact 4:3 partners of the widths.
 */
export const PREVIEW_TIER_SIZES: Readonly<Record<PreviewTier, DeclaredPreviewSize>> = Object.freeze({
  small: Object.freeze({ cssWidth: 108, cssHeight: 81 }),
  medium: Object.freeze({ cssWidth: 168, cssHeight: 126 }),
  large: Object.freeze({ cssWidth: 252, cssHeight: 189 }),
});

export const DEFAULT_PREVIEW_TIER: PreviewTier = 'medium';

export function isPreviewTier(value: unknown): value is PreviewTier {
  return typeof value === 'string' && (PREVIEW_TIERS as readonly string[]).includes(value);
}

export function declaredPreviewSize(tier: PreviewTier): DeclaredPreviewSize {
  return PREVIEW_TIER_SIZES[tier];
}
