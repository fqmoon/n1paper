// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Checks the two package changelogs: their shape, and that the newest version in
// the file is exactly the version in the package's manifest. The second rule is
// the point of the whole script: a version bump without a changelog entry (or an
// entry for a version that was never released) fails here instead of riding along
// until the next publish.
//
// Usage: node scripts/check-changelog.mjs

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

const packages = [
    // The App panel prints these lines as plain text, so inline Markdown would
    // reach the reader as raw punctuation. The SDK file is read on npm and
    // GitHub, which both render it, so it keeps its Markdown.
    { name: 'n1paper-app', dir: 'packages/app', groups: ['新增', '改进', '修复', '破坏性变化'], inlineTextOnly: true },
    { name: 'n1paper', dir: 'packages/sdk', groups: ['Added', 'Changed', 'Fixed', 'Breaking'] },
];

const VERSION_HEADING = /^##\s+([0-9A-Za-z.+-]+)\s+\((\d{4}-\d{2}-\d{2})\)$/;
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const GROUP_HEADING = /^###\s+(.*\S)$/;
const LIST_ITEM = /^-\s+\S/;
const LINK = /\]\(([^)\s]+)\)/;
const UNRELEASED = /未发布|unreleased/i;
const INLINE_MARKDOWN = /\*\*|~~|`|\[[^\]]*\]\([^)]*\)|\[[^\]]+\]\[[^\]]*\]|(?:^|\s)__|(?:^|\s)_[^_\s][^_]*_|\*[^*\s][^*]*\*/;

const primaryFile = 'CHANGELOG.md';

class Problems {
    constructor(file) {
        this.file = file;
        this.entries = [];
    }

    add(line, message) {
        this.entries.push(line ? `${this.file}:${line} ${message}` : `${this.file} ${message}`);
    }
}

/** Splits a semver string; returns null for anything a release tool would not produce. */
function parseVersion(version) {
    const match = String(version).match(SEMVER);
    if (!match) return null;
    return {
        numbers: [Number(match[1]), Number(match[2]), Number(match[3])],
        prerelease: match[4] ? match[4].split('.') : [],
    };
}

function comparePrerelease(left, right) {
    if (!left.length && !right.length) return 0;
    if (!left.length) return 1;
    if (!right.length) return -1;
    for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
        const a = left[i];
        const b = right[i];
        if (a === undefined) return -1;
        if (b === undefined) return 1;
        const aNumeric = /^\d+$/.test(a);
        const bNumeric = /^\d+$/.test(b);
        if (aNumeric && bNumeric) {
            if (Number(a) !== Number(b)) return Number(a) - Number(b);
            continue;
        }
        // Numeric identifiers rank below alphanumeric ones, as semver requires.
        if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
        if (a !== b) return a < b ? -1 : 1;
    }
    return 0;
}

function compareVersions(a, b) {
    const left = parseVersion(a);
    const right = parseVersion(b);
    if (!left || !right) return 0;
    for (let i = 0; i < 3; i += 1) {
        if (left.numbers[i] !== right.numbers[i]) return left.numbers[i] - right.numbers[i];
    }
    return comparePrerelease(left.prerelease, right.prerelease);
}

function isRealDate(text) {
    const [year, month, day] = text.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Splits the document into version sections, recording shape problems as it goes. */
function parseDocument(text, problems, inlineTextOnly = false) {
    const versions = [];
    let current = null;
    let group = null;

    text.split('\n').forEach((raw, index) => {
        const line = index + 1;
        const trimmed = raw.trim();
        if (!trimmed) return;

        const link = trimmed.match(LINK);
        if (link && !/^https?:\/\//.test(link[1])) {
            // The same text is read on GitHub and inside the App panel, which is
            // served from a sub path: a relative target breaks in one of them.
            problems.add(line, `relative link "${link[1]}"; use an absolute URL or drop the link`);
        }

        const versionMatch = trimmed.match(VERSION_HEADING);
        if (versionMatch) {
            current = { version: versionMatch[1], date: versionMatch[2], line, groups: [] };
            versions.push(current);
            group = null;
            if (!parseVersion(current.version)) {
                problems.add(line, `"${current.version}" is not a semver version`);
            }
            if (!isRealDate(current.date)) problems.add(line, `not a real date: ${current.date}`);
            return;
        }

        if (trimmed.startsWith('## ')) {
            problems.add(line, UNRELEASED.test(trimmed)
                ? 'an unreleased section is not allowed; the heading must be "## <version> (<YYYY-MM-DD>)"'
                : `bad version heading "${trimmed}"; expected "## <version> (<YYYY-MM-DD>)"`);
            current = null;
            group = null;
            return;
        }

        if (!current) {
            if (trimmed.startsWith('### ')) problems.add(line, 'group heading appears before any version heading');
            return;
        }

        const groupMatch = trimmed.match(GROUP_HEADING);
        if (groupMatch) {
            group = { name: groupMatch[1], line, items: 0 };
            current.groups.push(group);
            return;
        }

        if (!group) {
            problems.add(line, 'line belongs to no group; entries go under a "### " heading');
            return;
        }

        if (LIST_ITEM.test(trimmed)) {
            group.items += 1;
            if (inlineTextOnly && INLINE_MARKDOWN.test(trimmed.replace(/^-\s+/, ''))) {
                problems.add(line, 'the App panel shows entries as plain text; drop the inline Markdown (write plain text, a bare URL is fine)');
            }
            return;
        }

        // A wrapped entry is one change spread over two lines, which the panel
        // cannot rejoin into a single item.
        problems.add(line, 'only single-line "- " entries are allowed inside a group');
    });

    return versions;
}

function checkShape(versions, problems) {
    versions.forEach((current, index) => {
        const previous = versions[index - 1];
        if (previous && compareVersions(previous.version, current.version) <= 0) {
            problems.add(current.line, `version order: ${current.version} follows ${previous.version}; newest first, no repeats`);
        }
        if (!current.groups.length) problems.add(current.line, `version ${current.version} has no groups`);
    });
}

function checkGroups(versions, allowed, problems) {
    versions.forEach((current) => {
        const seen = new Set();
        current.groups.forEach((group) => {
            if (!allowed.includes(group.name)) {
                problems.add(group.line, `unknown group "${group.name}"; allowed: ${allowed.join(' / ')}`);
            }
            if (seen.has(group.name)) problems.add(group.line, `group "${group.name}" repeats within ${current.version}`);
            seen.add(group.name);
            if (!group.items) problems.add(group.line, `group "${group.name}" is empty; drop it instead of writing "none"`);
        });
    });
}

async function readManifestVersion(dir, problems) {
    let manifest;
    try {
        manifest = JSON.parse(await readFile(path.join(root, dir, 'package.json'), 'utf8'));
    } catch (error) {
        problems.add(0, `${dir}/package.json could not be read: ${error.message}`);
        return undefined;
    }
    if (!manifest.version) {
        problems.add(0, `${dir}/package.json has no version`);
        return undefined;
    }
    if (!parseVersion(manifest.version)) {
        problems.add(0, `${dir}/package.json version "${manifest.version}" is not semver`);
        return undefined;
    }
    return manifest.version;
}

async function checkPackage(entry) {
    const problems = new Problems(`${entry.dir}/${primaryFile}`);
    const version = await readManifestVersion(entry.dir, problems);

    let text;
    try {
        text = await readFile(path.join(root, entry.dir, primaryFile), 'utf8');
    } catch {
        problems.add(0, `missing ${primaryFile}; every package keeps this file, even with a single version section`);
        return { problems, version };
    }

    const versions = parseDocument(text, problems, entry.inlineTextOnly === true);
    checkShape(versions, problems);
    checkGroups(versions, entry.groups, problems);

    if (version) {
        const newest = versions[0];
        if (!newest) {
            problems.add(0, `no version section at all, while the manifest says ${version}`);
        } else if (compareVersions(newest.version, version) !== 0) {
            problems.add(newest.line, compareVersions(newest.version, version) < 0
                ? `newest section is ${newest.version} but the manifest says ${version}: the version was bumped without a changelog entry`
                : `newest section is ${newest.version} but the manifest still says ${version}: that version was never released`);
        }
    }

    return { problems, version };
}

const collected = [];
const summary = [];
for (const entry of packages) {
    const { problems, version } = await checkPackage(entry);
    collected.push(problems);
    summary.push(`${entry.name}@${version ?? '?'}`);
}

const failures = collected.flatMap((problems) => problems.entries);
if (failures.length) {
    for (const failure of failures) console.error(failure);
    console.error(`\n${failures.length} problem(s).`);
    process.exit(1);
}

console.log(`changelog ok: ${summary.join(', ')}`);
