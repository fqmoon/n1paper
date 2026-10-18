// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { BrushMaterial, ShaderDiagnostic } from 'n1paper';
import clsx from 'clsx';
import { CircleHelp, Library, Save, X } from 'lucide-react';
import {
  useCallback,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

import shaderApiHelpUrl from 'n1paper/shader-api.md?url&no-inline';

import { Button } from '@/components/button/Button';
import {
  DialogBody,
  DialogClose,
  DialogContent,
  type DialogFinalFocus,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from '@/components/dialog/Dialog';
import { Notice, Status } from '@/components/feedback/Feedback';
import {
  createShaderTemplateSnapshot,
  type ShaderEditorSession,
  type ShaderTemplateSnapshot,
} from './shader-editor-session';
import {
  ShaderEditorParameters,
  type ShaderEditorParameterMaterial,
  type ShaderEditorParameterPaper,
} from './shader-editor-parameters';
import { TextEditor } from './text-editor';
import styles from './shader-editor-window.module.css';

import type { ShaderEditorDiagnostic, ShaderTarget } from './contracts';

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
  finalFocus?: DialogFinalFocus;
  /** Opens the application-owned shared template library; this view owns no library. */
  onOpenTemplateLibrary?(): void;
  /** Starts the name flow with a snapshot captured synchronously from the active draft. */
  onSaveTemplate?(snapshot: ShaderTemplateSnapshot): void;
  /**
   * Renders the adjustable parameters of the applied Shader. `active` is true
   * whenever the parameters DOM is visible: a wide editor always reports true,
   * while a narrow editor reports false only while the code page is selected.
   */
  renderParameters?(state: { disabled: boolean; active: boolean }): ReactNode;
}

type ShaderEditorSessionWindowProps = Omit<ShaderEditorWindowProps,
  'target' | 'draft' | 'dirty' | 'onDraftChange' | 'onApply' | 'shaderApiVersion'
  | 'usingFallbackPipeline' | 'shaderCompilationDiagnostics' | 'shaderParameterWarnings' | 'renderParameters'> & {
  session: ShaderEditorSession;
  material: (Pick<BrushMaterial, 'getShaderApiVersion' | 'isUsingFallbackPipeline'
    | 'getShaderCompilationDiagnostics' | 'getShaderParameterWarnings'> & ShaderEditorParameterMaterial) | null;
  paper: ShaderEditorParameterPaper | null;
  canInteract(): boolean;
  onBeforeParameterMutation?(): void;
};

/** Session commits refresh Material diagnostics without rendering the whole App. */
export function ShaderEditorSessionWindow({ session, material, paper, canInteract, onBeforeParameterMutation, ...props }: ShaderEditorSessionWindowProps) {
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
    renderParameters={({ disabled, active }) => paper && material && snapshot.target ? <ShaderEditorParameters
      session={session}
      target={snapshot.target}
      paper={paper}
      material={material}
      disabled={disabled}
      active={active}
      canInteract={canInteract}
      onBeforeMutation={onBeforeParameterMutation}
    /> : <p role="status">当前图层的参数不可用</p>}
  />;
}

const PANE_ORDER = ['code', 'parameters'] as const;
type EditorPane = (typeof PANE_ORDER)[number];

/** Read the CSS layout so parameter interaction follows the actual visible panes. */
function useWideLayout() {
  const [isWide, setIsWide] = useState(false);
  const bodyRef = useCallback((element: HTMLDivElement | null) => {
    const tabBar = element?.querySelector<HTMLElement>('[role="tablist"]');
    if (!element || !tabBar) return undefined;
    let disposed = false;
    const read = () => {
      if (!disposed) setIsWide(getComputedStyle(tabBar).display === 'none');
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    observer.observe(tabBar);
    // React cleans up the callback ref when Portal content unmounts or changes.
    return () => {
      disposed = true;
      observer.disconnect();
    };
  }, []);
  return { isWide, bodyRef };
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
  renderParameters,
}: ShaderEditorWindowProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const applyingRef = useRef(false);
  const [isApplying, setIsApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const { isWide, bodyRef } = useWideLayout();
  const [activePane, setActivePane] = useState<EditorPane>('code');
  const tabRefs = useRef<Record<EditorPane, HTMLButtonElement | null>>({ code: null, parameters: null });
  const idBase = useId();
  const tabIds: Record<EditorPane, string> = { code: `${idBase}-code-tab`, parameters: `${idBase}-parameters-tab` };
  const panelIds: Record<EditorPane, string> = { code: `${idBase}-code-panel`, parameters: `${idBase}-parameters-panel` };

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

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const currentIndex = PANE_ORDER.indexOf(activePane);
    let next: EditorPane | undefined;
    if (event.key === 'ArrowRight') next = PANE_ORDER[(currentIndex + 1) % PANE_ORDER.length];
    else if (event.key === 'ArrowLeft') next = PANE_ORDER[(currentIndex - 1 + PANE_ORDER.length) % PANE_ORDER.length];
    else if (event.key === 'Home') next = PANE_ORDER[0];
    else if (event.key === 'End') next = PANE_ORDER[PANE_ORDER.length - 1];
    if (!next) return;
    event.preventDefault();
    setActivePane(next);
    tabRefs.current[next]?.focus();
  }

  const codeHasError = applyError !== null || usingFallbackPipeline;
  const statusState = applyError ? 'error' : isApplying ? 'applying' : dirty ? 'dirty' : usingFallbackPipeline ? 'fallback' : 'applied';
  const statusTone = applyError ? 'error' : statusState === 'applied' ? 'success' : statusState === 'fallback' ? 'warning' : undefined;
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
    <DialogRoot
      open
      modal
      onOpenChange={(open, eventDetails) => {
        if (open) return;
        // Explicit close entry points keep the app's own rejection feedback: only an
        // invalid outside press shakes the window.
        const explicitClose = eventDetails.reason === 'close-press' || eventDetails.reason === 'escape-key';
        if (explicitClose && !isApplying) {
          requestClose(eventDetails);
          return;
        }
        eventDetails.cancel();
        if (eventDetails.reason !== 'close-press') indicateInvalidDismissal();
      }}
    >
      <DialogContent
        ref={modalRef}
        finalFocus={finalFocus}
        open
        backdropTone="transparent"
        backdropDataSlot="shader-editor-backdrop"
        data-slot="shader-editor-modal"
        className={styles.modal}
        aria-label="Shader Editor"
      >
        <DialogHeader className={styles.header} data-slot="shader-editor-header">
          <DialogTitle>Shader Editor</DialogTitle>
          <div className={styles.headerActions}>
            <DialogClose aria-label="关闭 Shader Editor" disabled={isApplying}>
              <X size={18} aria-hidden="true" />
            </DialogClose>
          </div>
        </DialogHeader>
        <DialogBody className={styles.editorBody} data-slot="shader-editor-body" ref={bodyRef}>
          <div className={styles.tabBar} role="tablist" aria-label="Shader Editor 页面" onKeyDown={handleTabKeyDown}>
            <button
              type="button"
              role="tab"
              id={tabIds.code}
              className={styles.tab}
              aria-selected={activePane === 'code'}
              aria-controls={panelIds.code}
              tabIndex={activePane === 'code' ? 0 : -1}
              ref={(node) => { tabRefs.current.code = node; }}
              onClick={() => setActivePane('code')}
            >
              代码
              {codeHasError && (
                <span className={styles.tabErrorBadge} role="img" aria-label="存在编译错误">!</span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              id={tabIds.parameters}
              className={styles.tab}
              aria-selected={activePane === 'parameters'}
              aria-controls={panelIds.parameters}
              tabIndex={activePane === 'parameters' ? 0 : -1}
              ref={(node) => { tabRefs.current.parameters = node; }}
              onClick={() => setActivePane('parameters')}
            >
              参数
            </button>
          </div>
          <div className={styles.panes}>
            <div
              className={`${styles.pane} ${styles.codePane}`}
              data-slot="shader-editor-code-pane"
              data-pane-active={activePane === 'code'}
              role="tabpanel"
              id={panelIds.code}
              aria-labelledby={tabIds.code}
              tabIndex={activePane === 'code' ? 0 : -1}
            >
              <div className={styles.editorField}>
                <a
                  className={styles.helpLink}
                  href={shaderApiHelpUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Shader API 帮助（在新标签页打开）"
                  title="Shader API 帮助（在新标签页打开）"
                >
                  <CircleHelp size={18} aria-hidden="true" />
                </a>
                <TextEditor
                  ariaLabel="WGSL 草稿"
                  value={draft}
                  onValueChange={(nextDraft) => {
                    setApplyError(null);
                    onDraftChange(nextDraft);
                  }}
                  disabled={isApplying}
                />
              </div>
              {shaderParameterWarnings.length > 0 && (
                <Notice
                  tone="warning"
                  role="region"
                  className={styles.warningBox}
                  data-slot="shader-parameter-warnings"
                  aria-label="Shader 参数警告"
                >
                  <div className={styles.warningBody}>
                    <strong>已应用的 Shader 有未知参数</strong>
                    <p>这些参数已忽略，其余声明仍正常处理。</p>
                    <ol className={styles.diagnostics}>
                      {shaderParameterWarnings.map((warning, index) => (
                        <li key={`${warning.line}:${index}`}>第 {warning.line} 行：{warning.message}</li>
                      ))}
                    </ol>
                  </div>
                </Notice>
              )}
              {usingFallbackPipeline && (
                <Notice tone="warning" className={styles.warningBox} data-slot="shader-fallback-warning">
                  <div className={styles.warningBody}>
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
                  </div>
                </Notice>
              )}
            </div>
            <div
              className={`${styles.pane} ${styles.parametersPane}`}
              data-slot="shader-editor-parameters-pane"
              data-pane-active={activePane === 'parameters'}
              role="tabpanel"
              id={panelIds.parameters}
              aria-labelledby={tabIds.parameters}
              tabIndex={activePane === 'parameters' ? 0 : -1}
            >
              <div className={styles.parametersViewport} data-slot="shader-editor-parameters-viewport">
                {dirty && (
                  <p className={styles.parametersNotice} data-slot="shader-parameters-stale-notice">
                    参数对应已应用版本，应用草稿后更新参数声明
                  </p>
                )}
                {renderParameters
                  ? renderParameters({ disabled: isApplying, active: isWide || activePane === 'parameters' })
                  : <p className={styles.parametersEmpty} data-slot="shader-parameters-empty">此 Shader 没有可调参数</p>}
              </div>
            </div>
          </div>
        </DialogBody>
        <DialogFooter className={styles.footer} data-slot="shader-editor-footer">
          <Status
            visible
            appearance="inline"
            tone={statusTone}
            className={styles.status}
            data-apply-state={statusState}
            role={applyError ? 'alert' : undefined}
          >
            {statusText}
          </Status>
          <div className={styles.footerActions} data-slot="shader-editor-actions">
            {onOpenTemplateLibrary && (
              <Button
                type="button"
                variant="outline"
                className={styles.footerButton}
                data-slot="shader-template-library-trigger"
                onClick={onOpenTemplateLibrary}
              >
                <Library size={15} aria-hidden="true" />
                模板库
              </Button>
            )}
            {onSaveTemplate && (
              <Button
                type="button"
                variant="outline"
                className={styles.footerButton}
                data-slot="shader-save-template-trigger"
                onClick={saveDraftAsTemplate}
                disabled={isApplying || shaderApiVersion === undefined}
                title={shaderApiVersion === undefined ? '需要由当前 Brush Material 提供 Shader API version' : undefined}
              >
                <Save size={15} aria-hidden="true" />
                另存为模板
              </Button>
            )}
            <Button
              type="button"
              variant="default"
              className={clsx(styles.footerButton, styles.applyButton)}
              onClick={() => void applyDraft()}
              disabled={isApplying}
            >
              {isApplying ? '应用中…' : '应用'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}
