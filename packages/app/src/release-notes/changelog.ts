// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// `packages/app/CHANGELOG.md` is the single source of the change text and
// `packages/app/CHANGELOG.en.md` its aligned English mirror; both have the same
// shape, and `scripts/check-changelog.mjs` is the contract that keeps it stable:
// version headings, four known group names, one line per item, no relative
// links. That is why this is a line splitter, not a Markdown renderer — the
// document only has to be read back the way the gate forced it to be written.

export interface ReleaseGroup {
    readonly name: string;
    readonly items: readonly string[];
}

export interface Release {
    readonly version: string;
    readonly date: string;
    readonly groups: readonly ReleaseGroup[];
}

const VERSION_HEADING = /^##\s+(\S+)\s+\(([^)]+)\)$/;
const GROUP_HEADING = /^###\s+(\S.*)$/;
const ITEM = /^-\s+(\S.*)$/;

/**
 * Reads the newest release section. Everything before the first version
 * heading — SPDX comments and the document preamble — is skipped, because its
 * bullet list is prose about the document, not an entry of the first release.
 * Parsing stops at the next version heading; older releases are not collected.
 */
export function parseLatestRelease(text: string): Release | null {
    let release: Release | null = null;
    let groups: ReleaseGroup[] = [];
    let group: string[] | null = null;

    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (!line) continue;

        const version = line.match(VERSION_HEADING);
        if (version) {
            if (release) break;
            release = { version: version[1]!, date: version[2]!, groups };
            continue;
        }

        // A malformed or unreleased `##` heading ends the section rather than
        // folding later text into it; the gate reports the shape problem.
        if (line.startsWith('## ') || line.startsWith('##\t')) {
            if (release) break;
            continue;
        }

        if (!release) continue;

        const heading = line.match(GROUP_HEADING);
        if (heading) {
            const items: string[] = [];
            groups.push({ name: heading[1]!, items });
            group = items;
            continue;
        }

        const item = line.match(ITEM);
        if (item && group) group.push(item[1]!);
    }

    return release;
}
