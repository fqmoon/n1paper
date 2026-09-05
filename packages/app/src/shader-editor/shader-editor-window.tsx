// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { X } from 'lucide-react';

import styles from './shader-editor-window.module.css';

export const DEFAULT_WGSL_SOURCE = `// Mock WGSL source\nfn shade() -> f32 {\n  return 1.0;\n}`;

export interface ShaderTarget { paperId: string; layerId: string; }

interface ShaderEditorWindowProps {
  target: ShaderTarget;
  draft: string;
  /** Dirty state is computed by the session boundary, not by this view. */
  dirty: boolean;
  onDraftChange(draft: string): void;
  onApply(source: string): void;
  onReset(): void;
  onRequestClose(): boolean;
}

export function ShaderEditorWindow({
  target,
  draft,
  dirty,
  onDraftChange,
  onApply,
  onReset,
  onRequestClose,
}: ShaderEditorWindowProps) {
  return (
    <DialogPrimitive.Root
      open
      modal
      onOpenChange={(open, eventDetails) => {
        if (!open && !onRequestClose()) eventDetails.cancel();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop data-slot="shader-editor-backdrop" className={styles.backdrop} />
        <DialogPrimitive.Popup data-slot="shader-editor-modal" className={styles.modal} aria-label="Shader Editor">
          <div className={styles.header}>
            <div>
              <DialogPrimitive.Title className={styles.title}>Shader Editor</DialogPrimitive.Title>
              <div className={styles.target}>Paper {target.paperId || '—'} · Layer {target.layerId}</div>
            </div>
            <button className={styles.closeButton} type="button" aria-label="关闭 Shader Editor" onClick={onRequestClose}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className={styles.editorBody}>
            <textarea
              aria-label="WGSL 草稿"
              value={draft}
              onChange={(event) => onDraftChange(event.target.value)}
              spellCheck={false}
            />
            <div className={styles.status} data-compile-state="success">
              模拟编译：成功{dirty ? ' · 未应用' : ''}
            </div>
          </div>
          <div className={styles.footer}>
            <button type="button" onClick={onReset}>Reset</button>
            <span className={styles.footerSpacer} />
            <button type="button" onClick={() => onApply(draft)}>Apply</button>
            <button type="button" onClick={onRequestClose}>Discard</button>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
