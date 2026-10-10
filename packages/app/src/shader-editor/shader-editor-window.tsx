// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { BrushMaterial, ShaderDiagnostic } from 'n1paper';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { CircleHelp, Library, Save, X } from 'lucide-react';
import { useRef, useState, useSyncExternalStore } from 'react';

import shaderApiDocumentation from 'n1paper/shader-api.md?raw';

import { DialogContent } from '@/components/dialog/Dialog';
import {
  createShaderTemplateSnapshot,
  type ShaderEditorSession,
  type ShaderTemplateSnapshot,
} from './shader-editor-session';
import styles from './shader-editor-window.module.css';

export interface ShaderTarget { paperId: string; layerId: string; }

/** A display-only copy of a diagnostic owned by the Layer Material. */
export interface ShaderEditorDiagnostic {
  line: number | null;
  column: number | null;
  message: string;
}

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
  /** The committed Material could not compile and is rendered with the default pipeline. */
  usingFallbackPipeline?: boolean;
  shaderCompilationDiagnostics?: readonly ShaderEditorDiagnostic[];
  shaderParameterWarnings?: readonly ShaderDiagnostic[];
  onDraftChange(draft: string): void;
  onApply(source: string): void | Promise<void>;
  onRequestClose(): boolean;
  finalFocus?: DialogPrimitive.Popup.Props['finalFocus'];
  /** Opens the application-owned shared template library; this view owns no library. */
  onOpenTemplateLibrary?(): void;
  /** Starts the name flow with a snapshot captured synchronously from the active draft. */
  onSaveTemplate?(snapshot: ShaderTemplateSnapshot): void;
}

type ShaderEditorSessionWindowProps = Omit<ShaderEditorWindowProps,
  'target' | 'draft' | 'dirty' | 'onDraftChange' | 'onApply' | 'shaderApiVersion'
  | 'usingFallbackPipeline' | 'shaderCompilationDiagnostics' | 'shaderParameterWarnings'> & {
  session: ShaderEditorSession;
  material: Pick<BrushMaterial, 'getShaderApiVersion' | 'isUsingFallbackPipeline'
    | 'getShaderCompilationDiagnostics' | 'getShaderParameterWarnings'> | null;
};

/** Session commits refresh Material diagnostics without rendering the whole App. */
export function ShaderEditorSessionWindow({ session, material, ...props }: ShaderEditorSessionWindowProps) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  if (!snapshot.target) return null;
  return <ShaderEditorWindow
    {...props}
    target={snapshot.target}
    draft={snapshot.draft}
    dirty={session.isDirty()}
    shaderApiVersion={material?.getShaderApiVersion()}
    usingFallbackPipeline={material?.isUsingFallbackPipeline() ?? false}
    shaderCompilationDiagnostics={material?.getShaderCompilationDiagnostics() ?? []}
    shaderParameterWarnings={material?.getShaderParameterWarnings() ?? []}
    onDraftChange={session.changeDraft}
    onApply={session.apply}
  />;
}

export function ShaderEditorWindow({
  target,
  draft,
  shaderApiVersion,
  dirty,
  usingFallbackPipeline = false,
  shaderCompilationDiagnostics = [],
  shaderParameterWarnings = [],
  onDraftChange,
  onApply,
  onRequestClose,
  finalFocus,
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

  const statusState = applyError ? 'error' : isApplying ? 'applying' : dirty ? 'dirty' : usingFallbackPipeline ? 'fallback' : 'applied';
  const statusText = applyError
    ? `应用失败：${applyError}`
    : isApplying
      ? '正在应用…'
      : dirty && usingFallbackPipeline
        ? '当前已应用版本正在使用默认渲染；有未应用更改'
        : dirty
          ? '有未应用更改'
          : usingFallbackPipeline
            ? '已应用，但正在使用默认渲染'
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
      <DialogContent
        ref={modalRef}
        finalFocus={finalFocus}
        open
        backdropClassName={styles.backdrop}
        backdropDataSlot="shader-editor-backdrop"
        data-slot="shader-editor-modal"
        className={styles.modal}
        aria-label="Shader Editor"
      >
        <div className={styles.header}>
          <div>
            <DialogPrimitive.Title className={styles.title}>Shader Editor</DialogPrimitive.Title>
            <div className={styles.target}>Paper {target.paperId || '—'} · Layer {target.layerId}</div>
          </div>
          <div className={styles.headerActions}>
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
            {shaderParameterWarnings.length > 0 && (
              <section className={styles.fallbackWarning} data-slot="shader-parameter-warnings" aria-label="Shader 参数警告">
                <strong>已应用的 Shader 有未知参数</strong>
                <p>这些参数已忽略，其余声明仍正常处理。</p>
                <ol className={styles.diagnostics}>
                  {shaderParameterWarnings.map((warning, index) => (
                    <li key={`${warning.line}:${index}`}>第 {warning.line} 行：{warning.message}</li>
                  ))}
                </ol>
              </section>
            )}
            {usingFallbackPipeline && (
              <section className={styles.fallbackWarning} data-slot="shader-fallback-warning" role="alert">
                <strong>已应用，但 Shader 编译失败</strong>
                <p>Layer 正使用默认渲染。请修正 WGSL 后再次应用。</p>
                {shaderCompilationDiagnostics.length > 0 && (
                  <ol className={styles.diagnostics} aria-label="Shader 编译诊断">
                    {shaderCompilationDiagnostics.map((diagnostic, index) => (
                      <li key={`${diagnostic.line}:${diagnostic.column}:${index}`}>
                        {diagnostic.line === null ? 'Shader ABI runtime' : `第 ${diagnostic.line} 行${diagnostic.column === null ? '' : `，第 ${diagnostic.column} 列`}：`}
                        {diagnostic.message}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            )}
          </div>
          <aside id="shader-abi-help" className={styles.helpPanel} aria-label="Shader API 帮助" hidden={!showHelp}>
            <pre>{shaderApiDocumentation}</pre>
          </aside>
        </div>
        <div className={styles.footer}>
          {onOpenTemplateLibrary && (
            <button
              type="button"
              data-slot="shader-template-library-trigger"
              onClick={onOpenTemplateLibrary}
            >
              <Library size={15} aria-hidden="true" />
              模板库
            </button>
          )}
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
      </DialogContent>
    </DialogPrimitive.Root>
  );
}
