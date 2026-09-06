// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import { createBrushMaterial } from './brush-material.ts';

function createOwner() {
  return {
    assertAlive: vi.fn(),
    isStrokeActive: () => false,
    prepareShaderSource: vi.fn(async (source) => ({ source })),
    commitShaderSource: vi.fn(),
    onMaterialChange: vi.fn(),
  };
}

test('定义事务原子提交 shader、schema、metadata，并归一化现有 values', async () => {
  const owner = createOwner();
  const material = createBrushMaterial(owner);
  await material.updateDefinition({
    shaderSource: 'first shader',
    schema: {
      amount: { type: 'f32', default: 0.5, min: 0, max: 1 },
      mode: { type: 'enum', default: 'soft', options: ['soft', 'hard'] },
      enabled: { type: 'bool', default: true },
      tint: { type: 'color', default: [1, 1, 1, 1] },
    },
    metadata: { name: 'First' },
  });
  material.setValues({ amount: 0.9, mode: 'hard', enabled: false, tint: [0.5, 0.5, 0.5, 1] });

  await material.updateDefinition({
    schema: {
      amount: { type: 'f32', default: 0.5, min: 0, max: 0.6 },
      mode: { type: 'enum', default: 'soft', options: ['soft'] },
      added: { type: 'i32', default: 2, min: 1, max: 3 },
    },
    metadata: { name: 'Second' },
  });

  expect(material.getShaderSource()).toBe('first shader');
  expect(material.getValues()).toEqual({ amount: 0.6, mode: 'soft', added: 2 });
  expect(material.getMetadata()).toEqual({ name: 'Second' });
  expect(owner.onMaterialChange).toHaveBeenCalledTimes(3);
});

test('失败的 shader candidate 不提交任何 definition 字段', async () => {
  const owner = createOwner();
  const material = createBrushMaterial(owner);
  await material.updateDefinition({ schema: { amount: { type: 'f32', default: 1 } }, metadata: { name: 'old' } });
  owner.prepareShaderSource.mockRejectedValueOnce(new Error('bad shader'));

  await expect(material.updateDefinition({
    shaderSource: 'bad shader',
    schema: { enabled: { type: 'bool', default: true } },
    metadata: { name: 'new' },
  })).rejects.toThrow('bad shader');

  expect(material.getSchema()).toEqual({ amount: { type: 'f32', default: 1 } });
  expect(material.getValues()).toEqual({ amount: 1 });
  expect(material.getMetadata()).toEqual({ name: 'old' });
  expect(material.getShaderSource()).not.toBe('bad shader');
});

test('schema、values、metadata getter 返回独立快照，且无变化不通知', async () => {
  const owner = createOwner();
  const material = createBrushMaterial(owner);
  const schema = { tint: { type: 'color', default: [1, 1, 1, 1] } };
  await material.setSchema(schema);
  material.setValues({ tint: [0.2, 0.3, 0.4, 1] });
  await material.setMetadata({ tags: ['one'] });
  owner.onMaterialChange.mockClear();

  const values = material.getValues();
  values.tint[0] = 0;
  const metadata = material.getMetadata();
  metadata.tags.push('two');
  await material.updateDefinition({ schema: structuredClone(material.getSchema()), metadata: structuredClone(material.getMetadata()) });
  material.setValues(material.getValues());

  expect(material.getValues()).toEqual({ tint: [0.2, 0.3, 0.4, 1] });
  expect(material.getMetadata()).toEqual({ tags: ['one'] });
  expect(owner.onMaterialChange).not.toHaveBeenCalled();
});
