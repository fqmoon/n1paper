// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** The single template record owned by the application template collection. */
export interface ShaderTemplate {
  uuid: string;
  name: string;
  shaderSource: string;
  shaderApiVersion: number;
  /** Where the record came from. Only 'user' records are editable. */
  source: 'system' | 'experimental' | 'user';
}

export type ShaderTemplateWarningInput =
  | string
  | Readonly<Record<string, string | undefined>>
  | ((template: ShaderTemplate) => string | undefined);
