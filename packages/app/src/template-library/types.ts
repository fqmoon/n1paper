// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** The single template record owned by the application template collection. */
export interface ShaderTemplate {
  uuid: string;
  name: string;
  shaderSource: string;
  shaderApiVersion: number;
  source: 'system' | 'user' | (string & {});
}

export interface ShaderTemplateCompatibility {
  compatible: boolean;
  reason?: string;
}

export type ShaderTemplateCompatibilityInput =
  | ShaderTemplateCompatibility
  | Readonly<Record<string, ShaderTemplateCompatibility>>
  | ((template: ShaderTemplate) => ShaderTemplateCompatibility);

export interface SaveTemplateDialogState {
  open: boolean;
  defaultName: string;
  onOpenChange(open: boolean): void;
}
