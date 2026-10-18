// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Identity captured when a Shader editing session opens. */
export interface ShaderTarget { paperId: string; layerId: string; }

/** A display-only copy of a diagnostic owned by the Layer Material. */
export interface ShaderEditorDiagnostic {
  line: number | null;
  column: number | null;
  message: string;
}
