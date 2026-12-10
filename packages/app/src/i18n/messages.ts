// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * The source table: every interface message, in the words it is written in
 * first. Its shape is the contract — `messages.en.ts` declares itself typed by
 * it, so a missing translation, an extra key, or a translation whose function
 * takes different parameters is a compile error rather than a blank string at
 * runtime.
 *
 * Values are strings when they take no parameters and functions when they do.
 * The parameters live in the signature, not in a placeholder syntax: nothing
 * parses these strings, so nothing can disagree about what a placeholder means.
 * Both languages accept the same parameters, whether or not each of them needs
 * every one.
 *
 * Keys are semantic (`settings.language.title`), never a source sentence. The
 * same word can be two different messages, and one message can be quoted by a
 * second surface; a sentence used as a key can do neither.
 */
export const messages = {
  'settings.interface.title': '界面',
  /** The row inside the interface section; the group names itself with it. */
  'settings.language.title': '语言',
  'settings.language.failed': '切换语言失败：当前内容没能保存，保存好再试一次。',
  'setting.fingerDrawing.label': '手指书写',
  'setting.holdToErase.label': '停顿变橡皮擦',
  /** A help chip's accessible name, built from the name of the setting it explains. */
  'setting.helpLabel': (name: string) => `${name}说明`,
  /** The shortcuts guide names a switch and the position that switch has to be in. */
  'guide.settingMarker': (name: string, on: boolean) => `需${on ? '开启' : '关闭'}“${name}”`,
};

export type Messages = typeof messages;

export type MessageKey = keyof Messages;

/** The arguments a key's value takes; empty for the plain-string messages. */
export type MessageArgs<K extends MessageKey> = Messages[K] extends (...args: infer A) => string ? A : [];
