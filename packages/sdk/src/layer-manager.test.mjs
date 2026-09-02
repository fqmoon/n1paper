// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import { LayerManager } from './layer-manager.ts';

function createLayer(id) {
  return { id, destroyed: 0, destroy() { this.destroyed += 1; } };
}

test('LayerManager 创建具有唯一稳定 ID 的初始集合并封装其可变数组', () => {
  let nextId = 0;
  const manager = new LayerManager((id) => createLayer(id), () => `layer-${nextId++}`);

  manager.createInitial(2);
  const snapshot = manager.entries;
  snapshot.pop();

  expect(manager.entries.map((entry) => entry.id)).toEqual(['layer-0', 'layer-1']);
  expect(manager.activeId).toBe('layer-0');
  expect(manager.activeIndex).toBe(0);
  expect(() => manager.createInitial()).toThrow(/already been initialized/);
});

test('LayerManager 从完整条目构造并按存在的当前 ID 选择图层', () => {
  const first = createLayer('first');
  const second = createLayer('second');
  const manager = LayerManager.fromEntries(
    (id) => createLayer(id),
    [{ id: 'first', layer: first }, { id: 'second', layer: second }],
    'second',
  );

  expect(manager.entries.map((entry) => entry.id)).toEqual(['first', 'second']);
  expect(manager.activeId).toBe('second');
  expect(manager.activeLayer).toBe(second);

  manager.destroy();
  expect(first.destroyed).toBe(1);
  expect(second.destroyed).toBe(1);
  expect(manager.entries).toEqual([]);
});

test('LayerManager 从完整条目构造时在当前 ID 不存在时回退首层', () => {
  const first = createLayer('first');
  const manager = LayerManager.fromEntries((id) => createLayer(id), [{ id: 'first', layer: first }], 'missing');

  expect(manager.activeId).toBe('first');
  manager.destroy();
});

test('LayerManager 拒绝无效条目而不接管其资源', () => {
  const first = createLayer('first');
  const second = createLayer('second');

  expect(() => LayerManager.fromEntries((id) => createLayer(id), [])).toThrow(/at least one/);
  expect(() => LayerManager.fromEntries((id) => createLayer(id), [
    { id: 'same', layer: first },
    { id: 'same', layer: second },
  ])).toThrow(/unique/);
  expect(first.destroyed).toBe(0);
  expect(second.destroyed).toBe(0);
  expect(() => LayerManager.fromEntries((id) => createLayer(id), [
    { id: 'first', layer: first },
    { id: 'second', layer: first },
  ])).toThrow(/instances/);

  first.destroy();
  second.destroy();
});

test('LayerManager 拒绝无效当前层', () => {
  const manager = new LayerManager((id) => createLayer(id), () => 'created');

  expect(() => manager.createInitial(0)).toThrow(/at least one/);
  manager.createInitial(1);
  expect(() => manager.setActiveId('missing')).toThrow(/Invalid layer ID/);
  expect(() => manager.setActiveIndex(1)).toThrow(/Invalid layer index/);
  manager.destroy();
});
