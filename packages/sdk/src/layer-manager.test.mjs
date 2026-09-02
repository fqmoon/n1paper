// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import { LayerManager } from './layer-manager.ts';

function createLayer(id) {
  return { id, destroyed: 0, destroy() { this.destroyed += 1; } };
}

test('LayerManager 创建初始集合并封装其可变数组', () => {
  let nextId = 0;
  const manager = new LayerManager(() => createLayer(nextId++));

  manager.createInitial(2);
  const snapshot = manager.layers;
  snapshot.pop();

  expect(manager.layers.map((layer) => layer.id)).toEqual([0, 1]);
  expect(manager.activeIndex).toBe(0);
  expect(manager.activeLayer?.id).toBe(0);
});

test('LayerManager 替换集合后释放旧资源并保持有效当前层', () => {
  const manager = new LayerManager(() => createLayer('created'));
  const first = createLayer('first');
  const second = createLayer('second');
  const replacement = createLayer('replacement');

  manager.replace([first, second]);
  manager.setActiveIndex(1);
  manager.replace([replacement]);

  expect(first.destroyed).toBe(1);
  expect(second.destroyed).toBe(1);
  expect(manager.activeIndex).toBe(0);
  expect(manager.activeLayer).toBe(replacement);

  manager.destroy();
  expect(replacement.destroyed).toBe(1);
  expect(manager.layers).toEqual([]);
});

test('LayerManager 拒绝空集合和无效当前层', () => {
  const manager = new LayerManager(() => createLayer('created'));

  expect(() => manager.createInitial(0)).toThrow(/at least one/);
  expect(() => manager.replace([])).toThrow(/at least one/);
  manager.createInitial(1);
  expect(() => manager.setActiveIndex(1)).toThrow(/Invalid layer index/);
});
