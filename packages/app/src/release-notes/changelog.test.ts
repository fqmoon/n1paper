// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import CHANGELOG_EN_SOURCE from '../../CHANGELOG.en.md?raw';
import CHANGELOG_SOURCE from '../../CHANGELOG.md?raw';
import { APP_VERSION } from '../app-version';
import { latestReleaseFor, resolveRelease } from './app-changelog';
import { parseLatestRelease, type Release } from './changelog';

const DOCUMENT = `[//]: # (SPDX-License-Identifier: MIT)

# 版本说明

只记使用者可观察的变化。

- 本文件里的版本号属于这个笔记应用本身。
- 文稿容器版本 0.1。

## 0.2.0 (2026-02-02)

### 新增
- 第一条。
- 第二条，带 \`行内标记\` 也原样保留。

### 修复
- 修好了。

## 0.1.0 (2026-01-01)

### 新增
- 更早的一版。
`;

test('reads the newest release and stops at the next version heading', () => {
  expect(parseLatestRelease(DOCUMENT)).toEqual({
    version: '0.2.0',
    date: '2026-02-02',
    groups: [
      { name: '新增', items: ['第一条。', '第二条，带 `行内标记` 也原样保留。'] },
      { name: '修复', items: ['修好了。'] },
    ],
  });
});

test('skips the preamble bullets instead of reading them as items', () => {
  const parsed = parseLatestRelease(DOCUMENT);
  expect(parsed?.groups.flatMap((group) => group.items)).not.toContain('本文件里的版本号属于这个笔记应用本身。');
});

test('returns null when there is no version heading', () => {
  expect(parseLatestRelease('# 版本说明\n\n只记使用者可观察的变化。\n')).toBeNull();
  expect(parseLatestRelease('')).toBeNull();
});

test('ends the section at an unusable heading instead of folding later text into it', () => {
  const parsed = parseLatestRelease('## 0.2.0 (2026-02-02)\n\n### 新增\n- 一条。\n\n## 未发布\n\n- 不该出现。\n');
  expect(parsed?.groups.flatMap((group) => group.items)).toEqual(['一条。']);
});

test('keeps items that appear before any group out of the result', () => {
  const parsed = parseLatestRelease('## 0.2.0 (2026-02-02)\n\n- 没有分组的条目。\n\n### 新增\n- 有分组的条目。\n');
  expect(parsed?.groups).toEqual([{ name: '新增', items: ['有分组的条目。'] }]);
});

test('the shipped changelogs parse as the running build version, in both languages', () => {
  const sources = { 'zh-CN': CHANGELOG_SOURCE, en: CHANGELOG_EN_SOURCE } as const;
  for (const locale of ['zh-CN', 'en'] as const) {
    const shipped = latestReleaseFor(locale);
    expect(shipped).not.toBeNull();
    expect(shipped!.version).toBe(APP_VERSION);
    expect(shipped!.groups.length).toBeGreaterThan(0);
    for (const group of shipped!.groups) expect(group.items.length).toBeGreaterThan(0);

    // Every "- " line of the newest section must survive the split. A silently
    // dropped entry would still leave the version and the other entries intact,
    // so this is the assertion that actually notices a parser drift.
    const newestSection = sources[locale].split(/^## /m)[1] ?? '';
    const writtenItems = newestSection.split('\n').filter((line) => line.trim().startsWith('- ')).length;
    const parsedItems = shipped!.groups.reduce((total, group) => total + group.items.length, 0);
    expect(writtenItems).toBeGreaterThan(0);
    expect(parsedItems).toBe(writtenItems);
  }
});

test('a language whose copy cannot be read falls back to English, and nothing readable shows nothing', () => {
  const english: Release = { version: '1.0.0', date: '2026-01-01', groups: [{ name: 'Added', items: ['One line.'] }] };
  const chinese: Release = { ...english, version: '0.9.0', groups: [{ name: '新增', items: ['一条。'] }] };
  expect(resolveRelease('zh-CN', { en: english })).toBe(english);
  expect(resolveRelease('en', { 'zh-CN': chinese })).toBeNull();
  expect(resolveRelease('en', { en: null })).toBeNull();
});
