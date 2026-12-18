// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { SHADER_API_VERSION, type BrushMaterial, type ShaderDiagnostic } from 'n1paper';
import clsx from 'clsx';
import { CircleHelp, Library, Save, X } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';

import { Button } from '@/components/button/Button';
import { t } from '@/i18n/i18n';
import {
  DialogBody,
  DialogClose,
  DialogContent,
  type DialogFinalFocus,
  DialogFooter,
  DialogHeader,
  indicateInvalidDialogDismissal,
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
import { loadShaderEditorOpacity, saveShaderEditorOpacity } from '@/settings/app-settings';
import { ShaderEditorOpacityControl, type ShaderEditorOpacityValue } from './shader-editor-opacity-control';
import { shaderApiHelpUrl } from './shader-api-help-url';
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
  return t('shader.apply.unknownError');
}

function formatShaderWarning(warning: ShaderDiagnostic): string {
  switch (warning.code) {
    case 'runtime-private-namespace':
      return t('shader.warnings.runtimePrivateNamespace');
    case 'custom-gpu-binding':
      return t('shader.warnings.customGpuBinding', SHADER_API_VERSION);
    default:
      return warning.message;
  }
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
   * Renders the adjustable parameters of the applied Shader. Both panes remain
   * visible in every layout, so `active` is always true while the editor is open.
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
    /> : <p role="status">{t('param.unavailable')}</p>}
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
  renderParameters,
}: ShaderEditorWindowProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const applyingRef = useRef(false);
  const [isApplying, setIsApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [opacityState, setOpacityState] = useState<ShaderEditorOpacityValue>(() => ({ value: loadShaderEditorOpacity(), peeking: false }));
  const { value: editorOpacity, peeking } = opacityState;
  useEffect(() => { saveShaderEditorOpacity(editorOpacity); }, [editorOpacity]);

  function indicateInvalidDismissal() {
    indicateInvalidDialogDismissal(modalRef.current);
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
  const statusTone = applyError ? 'error' : statusState === 'applied' ? 'success' : statusState === 'fallback' ? 'warning' : undefined;
  const statusText = applyError
    ? t('shader.apply.failed', applyError)
    : isApplying
      ? t('shader.status.applying')
      : dirty && usingFallbackPipeline
        ? t('shader.status.dirtyFallback')
        : dirty
          ? t('shader.status.dirty')
          : usingFallbackPipeline
            ? t('shader.status.fallback')
            : t('shader.status.applied');

  return (
    <DialogRoot
      open
      modal
      onOpenChange={(open, eventDetails) => {
        if (open) return;
        // Explicit close entry points keep the app's own rejection feedback: only an
        // invalid outside press flashes the window.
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
        initialFocus={closeButtonRef}
        finalFocus={finalFocus}
        backdropTone="transparent"
        backdropDataSlot="shader-editor-backdrop"
        data-slot="shader-editor-modal"
        className={styles.modal}
        style={{ '--shader-editor-opacity': peeking ? 0 : editorOpacity / 100 } as CSSProperties}
        data-peeking={peeking ? '' : undefined}
        aria-label={t('shader.window.title')}
      >
        <ShaderEditorOpacityControl
          className={styles.viewControls}
          value={opacityState}
          onValueChange={setOpacityState}
        />
        <div className={styles.editorSurface} data-slot="shader-editor-surface" inert={peeking}>
          <DialogHeader className={styles.header} data-slot="shader-editor-header">
            <DialogTitle>{t('shader.window.title')}</DialogTitle>
            <div className={styles.headerActions}>
              <div className={styles.viewControlsSpace} aria-hidden="true" />
              <DialogClose ref={closeButtonRef} aria-label={t('shader.window.close')} disabled={isApplying}>
                <X size={18} aria-hidden="true" />
              </DialogClose>
            </div>
          </DialogHeader>
          <DialogBody className={styles.editorBody} data-slot="shader-editor-body">
            <div className={styles.panes}>
              <div
                className={`${styles.pane} ${styles.codePane}`}
                data-slot="shader-editor-code-pane"
                role="region"
                aria-label={t('shader.pane.code')}
              >
                <div className={styles.editorField}>
                  <a
                    className={styles.helpLink}
                    href={shaderApiHelpUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('shader.help.link')}
                    title={t('shader.help.link')}
                  >
                    <CircleHelp size={18} aria-hidden="true" />
                  </a>
                  <TextEditor
                    ariaLabel={t('shader.draft.label')}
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
                    appearance="inline"
                    role="region"
                    className={styles.warningBox}
                    data-slot="shader-parameter-warnings"
                    aria-label={t('shader.warnings.region')}
                  >
                    <div className={styles.warningBody}>
                      <strong>{t('shader.warnings.title')}</strong>
                      <p>{t('shader.warnings.body')}</p>
                      <ol className={styles.diagnostics}>
                        {shaderParameterWarnings.map((warning, index) => (
                          <li key={`${warning.line}:${index}`}>{t('shader.warnings.line', warning.line, formatShaderWarning(warning))}</li>
                        ))}
                      </ol>
                    </div>
                  </Notice>
                )}
                {usingFallbackPipeline && (
                  <Notice tone="warning" appearance="inline" className={styles.warningBox} data-slot="shader-fallback-warning">
                    <div className={styles.warningBody}>
                      <strong>{t('shader.warnings.compile.title')}</strong>
                      <p>{t('shader.warnings.compile.body')}</p>
                      {shaderCompilationDiagnostics.length > 0 && (
                        <ol className={styles.diagnostics} aria-label={t('shader.diagnostics.region')}>
                          {shaderCompilationDiagnostics.map((diagnostic, index) => (
                            <li key={`${diagnostic.line}:${diagnostic.column}:${index}`}>
                              {t('shader.diagnostics.where', diagnostic.line, diagnostic.column)}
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
              >
                <div
                  className={styles.parametersViewport}
                  data-slot="shader-editor-parameters-viewport"
                  role="region"
                  aria-label={t('shader.pane.parameters')}
                  tabIndex={0}
                >
                  {dirty && (
                    <p className={styles.parametersNotice} data-slot="shader-parameters-stale-notice">
                      {t('shader.parameters.stale')}
                    </p>
                  )}
                  {renderParameters
                    ? renderParameters({ disabled: isApplying, active: true })
                    : <p className={styles.parametersEmpty} data-slot="shader-parameters-empty">{t('param.empty')}</p>}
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
                  {t('template.library.label')}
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
                  title={shaderApiVersion === undefined ? t('shader.footer.saveTemplateUnavailable') : undefined}
                >
                  <Save size={15} aria-hidden="true" />
                  {t('shader.footer.saveTemplate')}
                </Button>
              )}
              <Button
                type="button"
                variant="default"
                className={clsx(styles.footerButton, styles.applyButton)}
                onClick={() => void applyDraft()}
                disabled={isApplying}
              >
                {isApplying ? t('shader.footer.applying') : t('shader.footer.apply')}
              </Button>
            </div>
          </DialogFooter>
        </div>
      </DialogContent>
    </DialogRoot>
  );
}
