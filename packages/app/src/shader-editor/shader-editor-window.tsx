// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { CircleHelp, Library, Save, X } from 'lucide-react';
import { useRef, useState } from 'react';

import shaderApiV2Documentation from 'n1paper/shader-api-v2.md?raw';

import {
  createShaderTemplateSnapshot,
  type ShaderTemplateSnapshot,
} from './shader-editor-session';
import styles from './shader-editor-window.module.css';

export interface ShaderTarget { paperId: string; layerId: string; }

function describeApplyError(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return '应用失败，发生未知错误';
}

export interface ShaderEditorWindowProps {
  target: ShaderTarget;
  draft: string;
  /** The version belongs to the active Brush Material and is supplied by App. */
  shaderApiVersion?: number;
  /** Dirty state is computed by the session boundary, not by this view. */
  dirty: boolean;
  onDraftChange(draft: string): void;
  onApply(source: string): void | Promise<void>;
  onRequestClose(): boolean;
  /** Opens the application-owned shared template library; this view owns no library. */
  onOpenTemplateLibrary?(): void;
  /** Starts the name flow with a snapshot captured synchronously from the active draft. */
  onSaveTemplate?(snapshot: ShaderTemplateSnapshot): void;
}

export function ShaderEditorWindow({
  target,
  draft,
  shaderApiVersion,
  dirty,
  onDraftChange,
  onApply,
  onRequestClose,
  onOpenTemplateLibrary,
  onSaveTemplate,
}: ShaderEditorWindowProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const applyingRef = useRef(false);
  const [isApplying, setIsApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  function indicateInvalidDismissal() {
    const modal = modalRef.current;
    if (!modal) return;

    modal.classList.remove(styles.invalidDismissal);
    void modal.offsetWidth;
    modal.classList.add(styles.invalidDismissal);
  }

  function requestClose(eventDetails?: { cancel(): void }) {
    const closed = onRequestClose();
    if (!closed) eventDetails?.cancel();
  }

  async function applyDraft() {
    if (applyingRef.current) return;
    applyingRef.current = true;
    setIsApplying(true);
    setApplyError(null);
    try {
      await onApply(draft);
    } catch (error) {
      setApplyError(describeApplyError(error));
    } finally {
      applyingRef.current = false;
      setIsApplying(false);
    }
  }

  function saveDraftAsTemplate() {
    if (!onSaveTemplate || shaderApiVersion === undefined) return;
    // Construct the value before invoking the name flow. A frozen snapshot
    // cannot be changed by later edits to this modal's draft.
    onSaveTemplate(createShaderTemplateSnapshot(draft, shaderApiVersion));
  }

  const statusState = applyError ? 'error' : isApplying ? 'applying' : dirty ? 'dirty' : 'applied';
  const statusText = applyError
    ? `应用失败：${applyError}`
    : isApplying
      ? '正在应用…'
      : dirty
        ? '有未应用更改'
        : '已应用';

  return (
    <DialogPrimitive.Root
      open
      modal
      onOpenChange={(open, eventDetails) => {
        if (open) return;
        if (eventDetails.reason === 'escape-key' && !isApplying) {
          requestClose(eventDetails);
          return;
        }
        eventDetails.cancel();
        indicateInvalidDismissal();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop data-slot="shader-editor-backdrop" className={styles.backdrop} />
        <DialogPrimitive.Popup ref={modalRef} data-slot="shader-editor-modal" className={styles.modal} aria-label="Shader Editor">
          <div className={styles.header}>
            <div>
              <DialogPrimitive.Title className={styles.title}>Shader Editor</DialogPrimitive.Title>
              <div className={styles.target}>Paper {target.paperId || '—'} · Layer {target.layerId}</div>
            </div>
            <div className={styles.headerActions}>
              {onOpenTemplateLibrary && (
                <button
                  className={styles.helpButton}
                  type="button"
                  data-slot="shader-template-library-trigger"
                  onClick={onOpenTemplateLibrary}
                >
                  <Library size={17} aria-hidden="true" />
                  模板库
                </button>
              )}
              <button
                className={styles.helpButton}
                type="button"
                aria-controls="shader-abi-help"
                aria-expanded={showHelp}
                onClick={() => setShowHelp((shown) => !shown)}
              >
                <CircleHelp size={17} aria-hidden="true" />
                {showHelp ? '编辑' : '帮助'}
              </button>
              <button className={styles.closeButton} type="button" aria-label="关闭 Shader Editor" onClick={() => requestClose()} disabled={isApplying}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className={`${styles.editorBody} ${showHelp ? styles.helpOpen : ''}`}>
            <div className={styles.editorPane}>
              <textarea
                aria-label="WGSL 草稿"
                value={draft}
                onChange={(event) => {
                  setApplyError(null);
                  onDraftChange(event.target.value);
                }}
                spellCheck={false}
                disabled={isApplying}
              />
              <div
                className={styles.status}
                data-apply-state={statusState}
                role={applyError ? 'alert' : undefined}
              >
                {statusText}
              </div>
            </div>
            <aside id="shader-abi-help" className={styles.helpPanel} aria-label="Shader ABI v2 帮助" hidden={!showHelp}>
              <pre>{shaderApiV2Documentation}</pre>
            </aside>
          </div>
          <div className={styles.footer}>
            {onSaveTemplate && (
              <button
                type="button"
                data-slot="shader-save-template-trigger"
                onClick={saveDraftAsTemplate}
                disabled={isApplying || shaderApiVersion === undefined}
                title={shaderApiVersion === undefined ? '需要由当前 Brush Material 提供 Shader API version' : undefined}
              >
                <Save size={15} aria-hidden="true" />
                另存为模板
              </button>
            )}
            <span className={styles.footerSpacer} />
            <button type="button" onClick={() => void applyDraft()} disabled={isApplying}>
              {isApplying ? '应用中…' : '应用'}
            </button>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
