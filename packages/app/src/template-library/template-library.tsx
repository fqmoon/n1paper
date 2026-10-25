// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/dialog/AlertDialog';
import {
  DialogActionButton,
  DialogActions,
  DialogBody,
  DialogCancel,
  DialogClose,
  DialogContent,
  DialogDescription,
  type DialogFinalFocus,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from '@/components/dialog/Dialog';
import { InlineFeedback, Notice } from '@/components/feedback/Feedback';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/menu/DropdownMenu';
import { Input } from '@/components/input/Input';
import { X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { scanShaderParameters } from 'n1paper';

import { Button } from '@/components/button/Button';
import type { ShaderTemplate, ShaderTemplateWarningInput } from './types';
import styles from './template-library.module.css';
import { TemplatePreviewController, previewPaperFactory, type TemplatePreview, type PreviewSize } from './preview-controller';

export type { ShaderTemplate, ShaderTemplateWarningInput } from './types';

function describeError(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return '操作失败，发生未知错误';
}

function resolveWarning(
  warning: ShaderTemplateWarningInput | undefined,
  template: ShaderTemplate,
): string | undefined {
  if (!warning) return undefined;
  if (typeof warning === 'string') return warning;
  if (typeof warning === 'function') return warning(template);
  return warning[template.uuid];
}

export interface TemplateNameDialogProps {
  open: boolean;
  title: string;
  description?: string;
  defaultName: string;
  inputLabel?: string;
  onOpenChange(open: boolean): void;
  onOpenChangeComplete?(open: boolean): void;
  onSubmit(name: string): void | Promise<void>;
  onError?(error: unknown): void;
  finalFocus?: DialogFinalFocus;
}

/** A name-only dialog shared by save and rename flows. It does not create or copy a template. */
export function TemplateNameDialog({
  open,
  title,
  description,
  defaultName,
  inputLabel = '模板名称',
  onOpenChange,
  onOpenChangeComplete,
  onSubmit,
  onError,
  finalFocus,
}: TemplateNameDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const finalFocusRef = useRef<HTMLElement | null>(null);
  const submittingRef = useRef(false);
  const submissionSession = useRef<object | null>(null);
  const [name, setName] = useState(defaultName);
  const [invalid, setInvalid] = useState(false);
  const selectInputOnMount = useCallback((input: HTMLInputElement | null) => {
    inputRef.current = input;
    if (input && open) {
      input.focus();
      input.select();
    }
  }, [open]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // A retained dialog can reopen before an earlier submission settles.
  useLayoutEffect(() => {
    if (!open) return;
    submissionSession.current = {};
    submittingRef.current = false;
    setSubmitting(false);
    return () => { submissionSession.current = null; };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    finalFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setName(defaultName);
    setInvalid(false);
    setError(null);
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [defaultName, open]);

  async function submit() {
    const session = submissionSession.current;
    if (!session || submittingRef.current) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setInvalid(true);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(trimmedName);
      if (submissionSession.current === session) onOpenChange(false);
    } catch (caught) {
      const message = describeError(caught);
      if (submissionSession.current === session) setError(message);
      onError?.(caught);
    } finally {
      if (submissionSession.current === session) {
        submittingRef.current = false;
        setSubmitting(false);
      }
    }
  }

  return (
    <DialogRoot open={open} onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete}>
      <DialogContent
        centered
        initialFocus={false}
        finalFocus={finalFocus ?? (() => finalFocusRef.current)}
        className={styles.namePopup}
        aria-label={title}
      >
        <DialogHeader className={styles.nameHeader}>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <Input
            ref={selectInputOnMount}
            aria-label={inputLabel}
            aria-invalid={invalid || Boolean(error) ? 'true' : undefined}
            value={name}
            onChange={(event) => {
              setName(event.currentTarget.value);
              setInvalid(false);
              setError(null);
            }}
            onFocus={(event) => event.currentTarget.select()}
            disabled={submitting}
            autoComplete="off"
          />
        </form>
        {invalid && <InlineFeedback className={styles.nameError}>请输入模板名称。</InlineFeedback>}
        {error && <InlineFeedback className={styles.nameError}>{error}</InlineFeedback>}
        <DialogActions>
          <DialogCancel disabled={submitting} />
          <DialogActionButton kind="confirm" type="button" onClick={() => void submit()} busy={submitting} />
        </DialogActions>
      </DialogContent>
    </DialogRoot>
  );
}

export interface SaveAsTemplateDialogProps extends Omit<TemplateNameDialogProps, 'title' | 'onSubmit'> {
  onCreateTemplate(name: string): void | Promise<void>;
}

export function SaveAsTemplateDialog({ onCreateTemplate, ...props }: SaveAsTemplateDialogProps) {
  return <TemplateNameDialog {...props} title="另存为模板" onSubmit={onCreateTemplate} />;
}

export interface RenameTemplateDialogProps extends Omit<TemplateNameDialogProps, 'title' | 'onSubmit'> {
  onRenameTemplate(name: string): void | Promise<void>;
}

export function RenameTemplateDialog({ onRenameTemplate, ...props }: RenameTemplateDialogProps) {
  return <TemplateNameDialog {...props} title="重命名模板" onSubmit={onRenameTemplate} />;
}

export interface ShaderTemplateApplyResult {
  /** The template source was committed but the Layer is rendering through the default pipeline. */
  usingFallbackPipeline: boolean;
}

export interface ShaderTemplateLibraryProps {
  /** This is a view of the App-owned collection; the component never stores a second collection. */
  templates: readonly ShaderTemplate[];
  templateWarning?: ShaderTemplateWarningInput;
  onApply(template: ShaderTemplate): void | ShaderTemplateApplyResult | Promise<void | ShaderTemplateApplyResult>;
  onRenameTemplate?(uuid: string, name: string): void | Promise<void>;
  onDeleteTemplate?(uuid: string): void | Promise<void>;
  onError?(error: unknown): void;
  className?: string;
  /** Uses the same CSS-to-render-pixel scale as the main Paper canvas. */
  resolutionScale?: number;
  previews?: TemplatePreviewController;
  onPreviewSize?(size: PreviewSize): void;
}

function PreviewImage({ uuid, controller, preview, onSize, resolutionScale }: { uuid: string; controller?: TemplatePreviewController; preview?: TemplatePreview; onSize?: (size: PreviewSize) => void; resolutionScale: number }) {
  const area = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    controller?.setHost(uuid, area.current);
    return () => controller?.setHost(uuid, null);
  }, [controller, uuid]);
  useLayoutEffect(() => {
    const element = area.current;
    if (!element || !onSize) return;
    const measure = () => {
      // Match the main Paper canvas: CSS size from the layout, render size
      // from the same CSS-to-render-pixel scale, rounded independently per axis.
      const cssWidth = element.clientWidth;
      const cssHeight = element.clientHeight;
      if (cssWidth > 0 && cssHeight > 0) onSize({
        cssWidth,
        cssHeight,
        width: Math.max(1, Math.round(cssWidth * resolutionScale)),
        height: Math.max(1, Math.round(cssHeight * resolutionScale)),
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [onSize, resolutionScale]);
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const bitmap = preview?.bitmap;
    element.width = bitmap?.width ?? 1;
    element.height = bitmap?.height ?? 1;
    if (bitmap) element.getContext('2d')?.drawImage(bitmap, 0, 0);
  }, [preview?.bitmap]);
  return (
    <span ref={area} className={styles.preview} aria-hidden="true">
      <canvas ref={canvas} className={styles.previewImage} />
      {!preview?.bitmap && <span className={styles.previewStatus}>{preview?.status === 'error' ? '预览不可用' : preview ? '生成中…' : ''}</span>}
    </span>
  );
}

/**
 * Shows the effect name and description the template's own Shader source declares, always leading
 * with the API version so every menu starts the same way. The name joins that line; a source that
 * declares neither name nor description, or one whose metadata block carries diagnostics and
 * therefore falls back to its documented default, simply ends the header after the version line.
 * The diagnostics themselves stay in the Shader Editor.
 */
function TemplateMenuHeader({ template }: { template: ShaderTemplate }) {
  const { name, description } = useMemo(() => scanShaderParameters(template.shaderSource).metadata, [template.shaderSource]);
  return (
    <div className={styles.menuHeader}>
      <p className={styles.menuTitle} data-slot="template-shader-heading">
        {name && <>{name} <span className={styles.menuSeparator} aria-hidden="true">·</span>{' '}</>}
        <span className={styles.menuApi}>Shader API {template.shaderApiVersion}</span>
      </p>
      {description && <p className={styles.menuDescription} data-slot="template-shader-description">{description}</p>}
    </div>
  );
}

export function ShaderTemplateLibrary({
  templates,
  templateWarning,
  onApply,
  onRenameTemplate,
  onDeleteTemplate,
  onError,
  className,
  previews,
  onPreviewSize,
  resolutionScale = 1,
}: ShaderTemplateLibraryProps) {
  const [openMenuUuid, setOpenMenuUuid] = useState<string | null>(null);
  const [nameDialog, setNameDialog] = useState<{ uuid: string; open: boolean } | null>(null);
  const nameDialogRef = useRef(nameDialog);
  useLayoutEffect(() => { nameDialogRef.current = nameDialog; }, [nameDialog]);
  const [deleteUuid, setDeleteUuid] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'apply' | 'delete' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [fallbackWarning, setFallbackWarning] = useState(false);
  const busyRef = useRef(false);
  const libraryRef = useRef<HTMLElement>(null);
  const pointer = useRef<{ x: number; y: number; type: string } | null>(null);

  useEffect(() => {
    const track = (event: PointerEvent) => {
      pointer.current = { x: event.clientX, y: event.clientY, type: event.pointerType };
    };
    window.addEventListener('pointermove', track, true);
    window.addEventListener('pointerdown', track, true);
    return () => {
      window.removeEventListener('pointermove', track, true);
      window.removeEventListener('pointerdown', track, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (openMenuUuid !== null) {
      previews?.setMenuTarget(openMenuUuid);
      return;
    }
    // Modal menus suppress outside pointer events. Reconcile the actual hover
    // after the menu releases them, before handing playback back to hover.
    const frame = requestAnimationFrame(() => {
      const position = pointer.current;
      if (position && previews) {
        const card = position.type === 'touch' ? null : document.elementFromPoint(position.x, position.y)?.closest<HTMLElement>('[data-template-uuid]');
        previews.hover(card && libraryRef.current?.contains(card) ? card.dataset.templateUuid ?? null : null);
      }
      previews?.setMenuTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [openMenuUuid, previews]);

  const groups = [
    { source: 'user', title: '我的模板', templates: templates.filter((template) => template.source === 'user') },
    { source: 'system', title: '系统预置', templates: templates.filter((template) => template.source === 'system') },
  ];
  const firstPreviewUuid = groups[0].templates[0]?.uuid ?? groups[1].templates[0]?.uuid;

  const templateToDelete = deleteUuid === null ? undefined : templates.find((template) => template.uuid === deleteUuid);
  const templateToRename = nameDialog === null ? undefined : templates.find((template) => template.uuid === nameDialog.uuid);

  useEffect(() => {
    if (openMenuUuid !== null && !templates.some((template) => template.uuid === openMenuUuid)) setOpenMenuUuid(null);
    if (deleteUuid !== null && !templates.some((template) => template.uuid === deleteUuid)) setDeleteUuid(null);
    if (nameDialog !== null && !templates.some((template) => template.uuid === nameDialog.uuid)) setNameDialog(null);
  }, [deleteUuid, nameDialog, openMenuUuid, templates]);

  function reportError(caught: unknown) {
    setActionError(describeError(caught));
    onError?.(caught);
  }

  async function applyTemplate(template: ShaderTemplate) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyAction('apply');
    setActionError(null);
    setFallbackWarning(false);
    try {
      const result = await onApply(template);
      setFallbackWarning(Boolean(result && result.usingFallbackPipeline));
    } catch (caught) {
      reportError(caught);
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  }

  async function confirmDelete() {
    if (!templateToDelete || !onDeleteTemplate || busyRef.current) return;
    busyRef.current = true;
    setBusyAction('delete');
    try {
      await onDeleteTemplate(templateToDelete.uuid);
      setDeleteUuid(null);
    } catch (caught) {
      reportError(caught);
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  }

  function focusCard(uuid: string) {
    return libraryRef.current?.querySelector<HTMLButtonElement>(`[data-template-uuid="${CSS.escape(uuid)}"]`) ?? libraryRef.current;
  }

  return (
    <section ref={libraryRef} tabIndex={-1} className={`${styles.root}${className ? ` ${className}` : ''}`} data-slot="shader-template-library" aria-label="模板库">
      {busyAction === 'apply' && <p className={styles.empty} role="status">应用中…</p>}
      {actionError && <InlineFeedback className={styles.actionError}>{actionError}</InlineFeedback>}
      {fallbackWarning && (
        <Notice tone="warning" role="status" className={styles.fallbackWarning}>
          模板已应用，但目标 Layer 的 Shader 编译失败，已使用默认渲染。
        </Notice>
      )}
      {groups.map((group) => (
        <section key={group.source} className={styles.group} aria-label={group.title}>
          <h2 className={styles.groupTitle}>{group.title}</h2>
          {group.templates.length > 0 ? (
            <div className={styles.grid} data-slot="shader-template-grid" aria-label={`${group.title}列表`}>
              {group.templates.map((template) => {
                const warning = resolveWarning(templateWarning, template);
                const preview = previews?.get(template);
                return (
                  <DropdownMenu key={template.uuid} open={openMenuUuid === template.uuid} onOpenChange={(open) => {
                    setOpenMenuUuid((current) => open ? template.uuid : current === template.uuid ? null : current);
                  }}>
                    <DropdownMenuTrigger
                      render={<Button variant="card" size="stretch" className={styles.card} />}
                      data-template-uuid={template.uuid}
                      aria-label={`${template.name} 的菜单`}
                      disabled={busyAction !== null}
                      onPointerEnter={(event) => { if (event.pointerType !== 'touch') previews?.hover(template.uuid); }}
                      onPointerLeave={(event) => { if (event.pointerType !== 'touch') previews?.leave(template.uuid); }}
                    >
                      <PreviewImage uuid={template.uuid} controller={previews} preview={preview} resolutionScale={resolutionScale} onSize={template.uuid === firstPreviewUuid ? onPreviewSize : undefined} />
                      <span className={styles.cardName} data-slot="template-name" title={template.name}>{template.name}</span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent aria-label={`${template.name} 操作`}>
                      <TemplateMenuHeader template={template} />
                      {warning && <InlineFeedback tone="warning" role="status" className={styles.menuWarning}>{warning}</InlineFeedback>}
                      {preview?.warning && <InlineFeedback tone="warning" role="status" className={styles.menuWarning}>{preview.warning}</InlineFeedback>}
                      <DropdownMenuItem disabled={busyAction !== null} onClick={() => void applyTemplate(template)}>
                        应用
                      </DropdownMenuItem>
                      {template.source === 'user' && onRenameTemplate && (
                        <DropdownMenuItem disabled={busyAction !== null} onClick={() => setNameDialog({ uuid: template.uuid, open: true })}>重命名</DropdownMenuItem>
                      )}
                      {template.source === 'user' && onDeleteTemplate && (
                        <DropdownMenuItem variant="destructive" disabled={busyAction !== null} onClick={() => setDeleteUuid(template.uuid)}>删除</DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                );
              })}
            </div>
          ) : <p className={styles.empty}>{group.source === 'user' ? '尚未保存模板' : '暂无系统预置'}</p>}
        </section>
      ))}

      {onRenameTemplate && (
        <RenameTemplateDialog
          open={Boolean(nameDialog?.open && templateToRename)}
          defaultName={templateToRename?.name ?? ''}
          finalFocus={() => nameDialog ? focusCard(nameDialog.uuid) : libraryRef.current}
          onOpenChange={(open) => {
            if (!open && nameDialog) {
              setNameDialog((current) => current === nameDialog ? { ...nameDialog, open: false } : current);
            }
          }}
          onOpenChangeComplete={(open) => {
            if (!open) setNameDialog((current) => current === nameDialog ? null : current);
          }}
          onRenameTemplate={(name) => {
            if (templateToRename) return onRenameTemplate(templateToRename.uuid, name);
          }}
          onError={(caught) => {
            // A dismissed rename dialog cannot display a late failure. Its
            // still-open library becomes the nearest remaining error outlet.
            if (nameDialogRef.current !== nameDialog) reportError(caught);
            else onError?.(caught);
          }}
        />
      )}
      <AlertDialog open={Boolean(templateToDelete)} onOpenChange={(open) => { if (!open && busyAction !== 'delete') setDeleteUuid(null); }}>
        <AlertDialogContent finalFocus={() => deleteUuid ? focusCard(deleteUuid) : libraryRef.current}>
          <AlertDialogHeader>
            <AlertDialogTitle>删除“{templateToDelete?.name}”？</AlertDialogTitle>
            <AlertDialogDescription>此操作无法撤销。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyAction === 'delete'} />
            <AlertDialogAction variant="destructive" busy={busyAction === 'delete'} onClick={() => void confirmDelete()} />
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export interface ShaderTemplateLibraryDialogProps extends ShaderTemplateLibraryProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  finalFocus?: DialogFinalFocus;
  /** Enables an independent preview session using the App's existing WASM asset. */
  wasmUrl?: string;
}

/** A viewport Portal for the App-owned library, including its page-level close affordance. */
export function ShaderTemplateLibraryDialog({
  open,
  onOpenChange,
  wasmUrl,
  finalFocus,
  ...libraryProps
}: ShaderTemplateLibraryDialogProps) {
  const [previews, setPreviews] = useState<TemplatePreviewController | undefined>();
  const [, updatePreview] = useState(0);
  const [previewSize, setPreviewSize] = useState<PreviewSize>();
  const measurePreview = useCallback((size: PreviewSize) => {
    // Keep one backing size and Paper for the entire opening, including layout changes.
    setPreviewSize((previous) => previous ?? size);
  }, []);
  useLayoutEffect(() => {
    if (!open || !wasmUrl || !previewSize) {
      setPreviews(undefined);
      if (!open) setPreviewSize(undefined);
      return;
    }
    let active = true;
    const session = new TemplatePreviewController(previewPaperFactory(wasmUrl), previewSize, () => {
      if (active) updatePreview((value) => value + 1);
    });
    setPreviews(session);
    return () => { active = false; session.dispose(); };
  }, [open, wasmUrl, previewSize]);
  useLayoutEffect(() => { previews?.sync(libraryProps.templates); }, [previews, libraryProps.templates]);
  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogContent finalFocus={finalFocus} className={styles.libraryModal} aria-label="模板库">
        <DialogHeader className={styles.libraryHeader}>
          <DialogTitle>模板库</DialogTitle>
          <DialogClose aria-label="关闭模板库">
            <X size={18} aria-hidden="true" />
          </DialogClose>
        </DialogHeader>
        <DialogBody className={styles.libraryBody}>
          <ShaderTemplateLibrary {...libraryProps} previews={previews} onPreviewSize={open ? measurePreview : undefined} />
        </DialogBody>
      </DialogContent>
    </DialogRoot>
  );
}

export { ShaderTemplateLibrary as TemplateLibrary };
