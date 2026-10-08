// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';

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

test('LayerManager 初始构造失败时尝试释放所有候选，并保留构造错误', () => {
  const created = [];
  const creationError = new Error('candidate creation failed');
  const cleanupError = new Error('candidate cleanup failed');
  let nextId = 0;
  const manager = new LayerManager((id) => {
    if (created.length === 3) throw creationError;
    const layer = createLayer(id);
    if (created.length === 2) layer.destroy = () => { layer.destroyed += 1; throw cleanupError; };
    created.push(layer);
    return layer;
  }, () => `layer-${nextId++}`);
  const report = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(() => manager.createInitial(4)).toThrow(creationError);
    expect(created.map((layer) => layer.destroyed)).toEqual([1, 1, 1]);
    expect(manager.entries).toEqual([]);
    expect(manager.activeId).toBeNull();
    expect(report).toHaveBeenCalledWith('Failed to release initial Layer candidate', cleanupError);
    expect(() => manager.destroy()).not.toThrow();
    expect(created.map((layer) => layer.destroyed)).toEqual([1, 1, 1]);
  } finally {
    report.mockRestore();
  }
});

test('LayerManager 从完整条目构造时默认启用省略 enabled 的旧式条目', () => {
  const first = createLayer('first');
  const manager = LayerManager.fromEntries((id) => createLayer(id), [{ id: 'first', layer: first }]);

  expect(manager.entries).toEqual([{ id: 'first', layer: first, enabled: true, stateChangedAtUs: 0 }]);
  manager.destroy();
});

test('LayerManager 从完整条目构造时按存在的当前 ID 选择图层', () => {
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

test('LayerManager 清理某层失败仍释放其他层，并且不重复接管已释放资源', () => {
  const first = createLayer('first');
  const second = createLayer('second');
  const failure = new Error('first cleanup failed');
  first.destroy = () => { first.destroyed += 1; throw failure; };
  const manager = LayerManager.fromEntries((id) => createLayer(id), [
    { id: 'first', layer: first }, { id: 'second', layer: second },
  ]);

  expect(() => manager.destroy()).toThrow(failure);
  expect(first.destroyed).toBe(1);
  expect(second.destroyed).toBe(1);
  expect(manager.entries).toEqual([]);
  expect(manager.activeId).toBeNull();
  expect(() => manager.destroy()).not.toThrow();
  expect(first.destroyed).toBe(1);
  expect(second.destroyed).toBe(1);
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
    { id: 'undefined-enabled', layer: first, enabled: undefined },
  ])).toThrow(/enabled must be a boolean/);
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

test('LayerManager 支持受控插入、删除和重排，并维护当前层', () => {
  let nextId = 0;
  const manager = new LayerManager((id) => createLayer(id), () => `layer-${nextId++}`);
  manager.createInitial(2);
  const [first, second] = manager.layers;

  const middle = manager.add(1);
  expect(manager.ids).toEqual(['layer-0', 'layer-2', 'layer-1']);
  expect(manager.activeId).toBe('layer-0');
  expect(() => manager.add(-1)).toThrow(/Invalid layer index/);

  manager.setActiveId(middle.id);
  const removed = manager.remove(middle.id);
  expect(removed.layer).toBe(middle.layer);
  expect(manager.ids).toEqual(['layer-0', 'layer-1']);
  expect(manager.activeId).toBe('layer-1');

  expect(manager.move('layer-1', 0)).toBe(true);
  expect(manager.layers).toEqual([second, first]);
  expect(manager.move('layer-1', 0)).toBe(false);
  expect(() => manager.move('missing', 0)).toThrow(/Invalid layer ID/);
  expect(() => manager.move('layer-1', 2)).toThrow(/Invalid layer index/);

  manager.remove('layer-0');
  expect(() => manager.remove('layer-1')).toThrow(/at least one/);
  manager.destroy();
});

test('LayerManager 只接管合法的已构造 Layer，失败时不销毁候选或改变顺序', () => {
  const manager = new LayerManager((id) => createLayer(id), () => 'initial');
  manager.createInitial(1);
  const first = manager.entries[0];
  const candidate = createLayer('copy');
  const entry = { id: 'copy', layer: candidate, enabled: false };

  for (const invalid of [-1, 2, 1.5, NaN, Infinity]) {
    expect(() => manager.insert(entry, invalid)).toThrow(/Invalid layer index/);
  }
  expect(() => manager.insert({ ...entry, id: first.id }, 1)).toThrow(/unique/);
  expect(() => manager.insert({ ...entry, layer: first.layer }, 1)).toThrow(/instances/);
  expect(() => manager.insert({ ...entry, enabled: undefined }, 1)).toThrow(/boolean/);
  expect(manager.entries).toEqual([first]);
  expect(candidate.destroyed).toBe(0);

  const inserted = manager.insert(entry, 1);
  entry.enabled = true;
  expect(inserted).toEqual({ id: 'copy', layer: candidate, enabled: false, stateChangedAtUs: 0 });
  expect(manager.entries[1].enabled).toBe(false);
  expect(manager.activeId).toBe(first.id);
  manager.destroy();
  expect(candidate.destroyed).toBe(1);
});

test('LayerManager 拒绝无效当前层', () => {
  const manager = new LayerManager((id) => createLayer(id), () => 'created');

  expect(() => manager.createInitial(0)).toThrow(/at least one/);
  manager.createInitial(1);
  expect(() => manager.setActiveId('missing')).toThrow(/Invalid layer ID/);
  manager.destroy();
});


test('激活时间只随状态变化更新，重排跟随实例，删除激活层更新替代层', () => {
  const manager = LayerManager.fromEntries(createLayer, ['a', 'b', 'c'].map((id) => ({ id, layer: createLayer(id) })));
  expect(manager.entries.map((entry) => entry.stateChangedAtUs)).toEqual([0, 0, 0]);
  manager.setActiveId('b', 123456);
  expect(manager.entries.map((entry) => entry.stateChangedAtUs)).toEqual([123456, 123456, 0]);
  manager.setActiveId('b', 999999);
  manager.move('b', 0);
  expect(manager.entries.map((entry) => [entry.id, entry.stateChangedAtUs])).toEqual([
    ['b', 123456], ['a', 123456], ['c', 0],
  ]);
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    manager.remove('b');
    expect(manager.activeId).toBe('a');
    expect(manager.entries.map((entry) => entry.stateChangedAtUs)).toEqual([1000000, 0]);
    const restored = LayerManager.fromEntries(createLayer, manager.entries, 'a');
    expect(restored.entries.map((entry) => entry.stateChangedAtUs)).toEqual([0, 0]);
  } finally { now.mockRestore(); }
});
