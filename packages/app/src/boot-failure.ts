// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { WebGPUUnavailableError, type WebGPUUnavailableReason } from 'n1paper';

/**
 * Everything the static boot overlay knows how to explain. The three WebGPU
 * reasons come from the SDK, which is the only place that can tell them apart;
 * `device-lost` is a startup loss reported by the App runtime, and `unknown`
 * covers everything else that can stop the first frame.
 */
export type BootFailureKind = WebGPUUnavailableReason | 'device-lost' | 'unknown';

export interface BootFailure {
  kind: BootFailureKind;
  /** The raw technical sentence, shown verbatim under the explanation. */
  detail: string;
}

export interface BootFailureCopy {
  title: string;
  /** What went wrong, in terms of what the reader sees: nothing draws. */
  lead: string;
  /** What this particular failure lets the reader do about it. */
  steps: readonly string[];
  /** Browser versions that unlock WebGPU. Only a too-old browser can be fixed this way. */
  versions?: readonly string[];
}

/**
 * The only copy for failed startup. Each entry answers one question — "is this
 * something I can fix here?" — and the three WebGPU entries must stay distinct:
 * a supported browser on a machine without a GPU looks like "the site is broken"
 * unless the page says otherwise.
 */
export const BOOT_FAILURE_COPY: Record<BootFailureKind, BootFailureCopy> = {
  'insecure-context': {
    title: '这个地址不是 HTTPS',
    lead: 'WebGPU 只在安全上下文里可用。浏览器在 http:// 下不会把它交给页面，所以这里什么都画不出来。',
    steps: [
      '用 https:// 打开本站。',
      '本地开发请用 http://localhost 或 http://127.0.0.1，这两个地址也算安全上下文。',
    ],
  },
  'no-navigator-gpu': {
    title: '这个浏览器没有 WebGPU',
    lead: '-1paper 把每一层都当作一段 WGSL Shader 在 GPU 上运行。浏览器不提供 WebGPU，就没有东西可以画，这不是加载慢。',
    versions: [
      'Chrome / Edge 113 及以上（Windows、macOS、ChromeOS）',
      'Chrome 144 及以上（Linux，需要 Intel Gen12 及更新的显卡）',
      'Chrome 121 及以上（Android 12 及以上）',
      'Safari 26 及以上（macOS 26、iOS 26）',
      'Firefox 141 及以上（仅 Windows）',
    ],
    steps: [
      '如果是在微信、QQ、飞书或 IDE 的内置预览里打开的，把这个地址复制到桌面版 Chrome 或 Edge。',
      '如果之前关掉过 WebGPU 相关的实验开关，重新打开后刷新页面。',
    ],
  },
  'no-adapter': {
    title: '这台机器没有可用的 GPU',
    lead: '浏览器支持 WebGPU，但没有找到能用的显卡。这多半不是浏览器版本的问题，而是这台机器没把 GPU 交出来。',
    steps: [
      '打开 chrome://gpu，看 WebGPU 一行是不是 Hardware accelerated。',
      'Chrome 设置 → 系统 → 打开「使用硬件加速模式」，然后重启浏览器。',
      '虚拟机、远程桌面和云主机默认没有 GPU 直通，换一台物理机再试。',
      'Linux 需要可用的 Vulkan 驱动，vulkaninfo 能列出设备才算有。',
    ],
  },
  'device-lost': {
    title: 'GPU 设备在启动时丢失',
    lead: '显卡驱动被重置了。已经存下的文稿不会被覆盖，重新加载可以再试一次。',
    steps: [
      '先关掉其他占用显卡的页面或程序，再点重试。',
      '如果每次都丢失，更新显卡驱动。',
    ],
  },
  unknown: {
    title: '应用没能启动',
    lead: '启动过程中出现了未预期的错误，第一帧还没画出来。刷新一次通常能排掉偶发问题。',
    steps: [
      '刷新页面再试一次。',
      '如果每次都失败，把下面那行技术信息一起贴进 issue。',
    ],
  },
};

/** Turn any thrown value into the message the failure page quotes. */
export function describeBootError(caught: unknown): string {
  if (caught instanceof Error && caught.message) return caught.message;
  if (typeof caught === 'string' && caught) return caught;
  return 'Failed to start application';
}

/**
 * Map a startup throw to the kind of page to show. Only the SDK's typed error
 * carries a reason; anything else is `unknown` with its message preserved, so a
 * bug report still quotes the original text.
 */
export function classifyBootFailure(caught: unknown): BootFailure {
  if (caught instanceof WebGPUUnavailableError) {
    return { kind: caught.reason, detail: caught.message };
  }
  return { kind: 'unknown', detail: describeBootError(caught) };
}
