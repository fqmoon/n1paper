// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { ShaderTemplateDirectoryItem } from './shader-template-manager';

/** Persistence service shared by the App; its UI projection belongs to the editor. */
export interface AppTemplateStore {
  initialize(): Promise<readonly ShaderTemplateDirectoryItem[]>;
  listTemplates(): readonly ShaderTemplateDirectoryItem[];
  createTemplate(draft: Omit<ShaderTemplateDirectoryItem, 'uuid' | 'source'>): Promise<ShaderTemplateDirectoryItem>;
  renameTemplate(uuid: string, name: string): Promise<ShaderTemplateDirectoryItem>;
  deleteTemplate(uuid: string): Promise<void>;
}
