// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * The repository behind this build. Both places that lead out to it read the
 * address from here: the footer link and the App menu entry. Two copies of a URL
 * is one copy too many — the second one is the one nobody updates.
 */
export const GITHUB_REPOSITORY_URL = 'https://github.com/fqmoon/n1paper';

/**
 * The GitHub mark. Lucide dropped brand icons, so this is the path drawn by hand
 * rather than a `lucide-react` import; keeping it in one component stops the two
 * call sites from drifting apart. Decorative: every caller names the destination
 * in its own label or text.
 */
export function GitHubMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.18-3.37-1.18-.46-1.15-1.11-1.46-1.11-1.46-.91-.61.07-.6.07-.6 1 .07 1.54 1.03 1.54 1.03.9 1.53 2.35 1.09 2.92.83.09-.65.35-1.09.64-1.34-2.22-.25-4.56-1.1-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02A9.6 9.6 0 0 1 12 6.8c.85 0 1.7.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.85-2.35 4.69-4.58 4.94.36.31.68.91.68 1.84v2.73c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" fill="currentColor" />
    </svg>
  );
}
