// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { initLocale, t } from '@/i18n/i18n';

import { ShaderParameterRecoveryNotice, type ShaderParameterWarningGroup } from './shader-parameter-recovery-notice';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const GROUPS: readonly ShaderParameterWarningGroup[] = [
  {
    layerNumber: 0,
    warnings: [
      { layerId: 'layer-1', code: 'invalid-value', parameterName: 'n1_param_width', message: 'Expected a number but received a string.' },
      { layerId: 'layer-1', code: 'invalid-values', parameterName: null, message: 'Saved shader parameter values must be an object.' },
    ],
  },
  {
    layerNumber: 2,
    warnings: [
      { layerId: 'layer-3', code: 'unknown-parameter', parameterName: 'n1_param_color', message: 'Saved parameter is not declared by this shader.' },
    ],
  },
];

function mount(groups: readonly ShaderParameterWarningGroup[] = GROUPS) {
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);

  function Harness() {
    const [expanded, setExpanded] = useState(false);
    return <ShaderParameterRecoveryNotice
      groups={groups}
      expanded={expanded}
      onToggleDetails={() => setExpanded((current) => !current)}
      onDismiss={vi.fn()}
    />;
  }

  act(() => root.render(<Harness />));
  const notice = () => document.querySelector<HTMLElement>('[data-slot="paper-shader-parameter-warning"]');
  return {
    notice,
    destroy: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('英文界面下参数恢复提示按英文取词，两个计数各自选词形', () => {
  try {
    // The language is a startup parameter: setting it here is the path a reload takes.
    initLocale(null, ['en-US']);
    const panel = mount();
    try {
      const notice = panel.notice()!;
      expect(notice.textContent).toContain('(2 Layers, 3 items)');
      expect(notice.querySelector('button[aria-label="Close the Shader parameter recovery notice"]')).not.toBeNull();
      expect(notice.querySelector<HTMLButtonElement>('button[aria-expanded]')?.textContent).toBe('Show details');
      expect(notice.querySelector('ul')?.getAttribute('aria-label')).toBe('Shader parameter recovery details');

      act(() => notice.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
      const details = notice.querySelector('ul')!;
      expect(details.hidden).toBe(false);
      const lines = Array.from(details.querySelectorAll('li > ul > li')).map((item) => item.textContent);
      // The action and the parameter name stay emphasised elements; only the
      // punctuation between them comes from the dictionary.
      expect(lines[0]).toBe('Default applied n1_param_width: The saved value is invalid. (Expected a number but received a string.)');
      expect(lines[1]).toBe('Group reset to defaults The saved set of parameters was invalid.');
      expect(lines[2]).toBe('Ignored n1_param_color: This Shader does not declare that parameter.');
      expect(details.textContent).not.toMatch(/[\u3400-\u9fff]/);
    } finally {
      panel.destroy();
    }
  } finally {
    initLocale(null, ['zh-CN']);
  }
});

test('英文界面下单条报告用单数，中文界面逐字不变', () => {
  const single = [{ layerNumber: 0, warnings: [GROUPS[0].warnings[0]] }];
  try {
    initLocale(null, ['en-US']);
    const english = mount(single);
    try {
      expect(english.notice()!.textContent).toContain('(1 Layer, 1 item)');
    } finally {
      english.destroy();
    }
  } finally {
    initLocale(null, ['zh-CN']);
  }

  const chinese = mount(single);
  try {
    expect(chinese.notice()!.textContent)
      .toContain('部分图层保存的 Shader 参数无法恢复，已忽略无效项或改用默认值（1 个图层，共 1 项）。');
    expect(chinese.notice()!.querySelector<HTMLButtonElement>('button[aria-expanded]')?.textContent).toBe('查看详情');
  } finally {
    chinese.destroy();
  }
});

test('列表拼接的分隔符归消息，调用点只交出条目', () => {
  // Chinese keeps its own separator; English needs a comma and a final "and".
  expect(t('notice.shaderVersion.body', ['A', 'B', 'C']))
    .toBe('此 Paper 的 A、B、C 版本不兼容当前 Shader API，已保留源码并使用默认渲染。');
  expect(t('notice.shaderFallback.body', [1, 2]))
    .toBe('此 Paper 的 Layer 1、2 的 Shader 无法编译，已使用默认渲染。');
  try {
    initLocale(null, ['en-US']);
    expect(t('notice.shaderVersion.body', ['A', 'B', 'C']))
      .toBe('Shader API version mismatch in this Paper: A, B and C. The source is kept and the default rendering is in use.');
    expect(t('notice.shaderFallback.body', [1, 2]))
      .toBe('The Shader failed to compile for Layers 1 and 2. The default rendering is in use.');
    // One item is not a list: no separator, no "and".
    expect(t('notice.shaderFallback.body', [1]))
      .toBe('The Shader failed to compile for Layer 1. The default rendering is in use.');
  } finally {
    initLocale(null, ['zh-CN']);
  }
});
