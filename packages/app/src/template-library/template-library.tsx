// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/dialog/AlertDialog';
import { DialogContent } from '@/components/dialog/Dialog';
import { Button } from '@/components/button/Button';
import { Input } from '@/components/input/Input';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { ArrowLeft, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { ShaderTemplate, ShaderTemplateCompatibility, ShaderTemplateCompatibilityInput } from './types';
import styles from './template-library.module.css';

export type { ShaderTemplate, ShaderTemplateCompatibility, ShaderTemplateCompatibilityInput } from './types';

function describeError(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return '操作失败，发生未知错误';
}

function resolveCompatibility(
  compatibility: ShaderTemplateCompatibilityInput | undefined,
  template: ShaderTemplate,
): ShaderTemplateCompatibility {
  if (!compatibility) return { compatible: true };
  if (typeof compatibility === 'function') return compatibility(template);
  if ('compatible' in compatibility) return compatibility;
  return compatibility[template.uuid] ?? { compatible: true };
}

export interface TemplateNameDialogProps {
  open: boolean;
  title: string;
  description?: string;
  defaultName: string;
  submitLabel: string;
  inputLabel?: string;
  onOpenChange(open: boolean): void;
  onSubmit(name: string): void | Promise<void>;
  onError?(error: unknown): void;
  finalFocus?: DialogPrimitive.Popup.Props['finalFocus'];
}

/** A name-only dialog shared by save and rename flows. It does not create or copy a template. */
export function TemplateNameDialog({
  open,
  title,
  description,
  defaultName,
  submitLabel,
  inputLabel = '模板名称',
  onOpenChange,
  onSubmit,
  onError,
  finalFocus,
}: TemplateNameDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const finalFocusRef = useRef<HTMLElement | null>(null);
  const submittingRef = useRef(false);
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
    if (submittingRef.current) return;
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
      onOpenChange(false);
    } catch (caught) {
      const message = describeError(caught);
      setError(message);
      onError?.(caught);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogContent
        open={open}
        backdropClassName={styles.nameBackdrop}
        initialFocus={false}
        finalFocus={finalFocus ?? (() => finalFocusRef.current)}
        className={styles.namePopup}
        aria-label={title}
      >
        <div className={styles.nameHeader}>
          <DialogPrimitive.Title className={styles.nameTitle}>{title}</DialogPrimitive.Title>
          {description && <DialogPrimitive.Description className={styles.nameDescription}>{description}</DialogPrimitive.Description>}
        </div>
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
        {invalid && <p className={styles.nameError} role="alert">请输入模板名称。</p>}
        {error && <p className={styles.nameError} role="alert">{error}</p>}
        <div className={styles.nameFooter}>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>取消</Button>
          <Button type="button" onClick={() => void submit()} disabled={submitting}>{submitting ? '保存中…' : submitLabel}</Button>
        </div>
      </DialogContent>
    </DialogPrimitive.Root>
  );
}

export interface SaveAsTemplateDialogProps extends Omit<TemplateNameDialogProps, 'title' | 'submitLabel' | 'onSubmit'> {
  onCreateTemplate(name: string): void | Promise<void>;
}

export function SaveAsTemplateDialog({ onCreateTemplate, ...props }: SaveAsTemplateDialogProps) {
  return <TemplateNameDialog {...props} title="另存为模板" submitLabel="保存" onSubmit={onCreateTemplate} />;
}

export interface RenameTemplateDialogProps extends Omit<TemplateNameDialogProps, 'title' | 'submitLabel' | 'onSubmit'> {
  onRenameTemplate(name: string): void | Promise<void>;
}

export function RenameTemplateDialog({ onRenameTemplate, ...props }: RenameTemplateDialogProps) {
  return <TemplateNameDialog {...props} title="重命名模板" submitLabel="重命名" onSubmit={onRenameTemplate} />;
}

export interface ShaderTemplateApplyResult {
  /** The template source was committed but the Layer is rendering through the default pipeline. */
  usingFallbackPipeline: boolean;
}

export interface ShaderTemplateLibraryProps {
  /** This is a view of the App-owned collection; the component never stores a second collection. */
  templates: readonly ShaderTemplate[];
  compatibility?: ShaderTemplateCompatibilityInput;
  onApply(template: ShaderTemplate): void | ShaderTemplateApplyResult | Promise<void | ShaderTemplateApplyResult>;
  onRenameTemplate?(uuid: string, name: string): void | Promise<void>;
  onDeleteTemplate?(uuid: string): void | Promise<void>;
  onError?(error: unknown): void;
  className?: string;
}

export function ShaderTemplateLibrary({
  templates,
  compatibility,
  onApply,
  onRenameTemplate,
  onDeleteTemplate,
  onError,
  className,
}: ShaderTemplateLibraryProps) {
  const [selectedUuid, setSelectedUuid] = useState<string | null>(null);
  const [nameDialog, setNameDialog] = useState<{ uuid: string } | null>(null);
  const [deleteUuid, setDeleteUuid] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'apply' | 'delete' | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailFallbackWarning, setDetailFallbackWarning] = useState(false);
  const busyRef = useRef(false);

  const selectedTemplate = selectedUuid === null ? undefined : templates.find((template) => template.uuid === selectedUuid);
  const templateToDelete = deleteUuid === null ? undefined : templates.find((template) => template.uuid === deleteUuid);
  const templateToRename = nameDialog === null ? undefined : templates.find((template) => template.uuid === nameDialog.uuid);

  useEffect(() => {
    if (selectedUuid !== null && !templates.some((template) => template.uuid === selectedUuid)) setSelectedUuid(null);
    if (deleteUuid !== null && !templates.some((template) => template.uuid === deleteUuid)) setDeleteUuid(null);
    if (nameDialog !== null && !templates.some((template) => template.uuid === nameDialog.uuid)) setNameDialog(null);
  }, [deleteUuid, nameDialog, selectedUuid, templates]);

  function reportError(caught: unknown) {
    setDetailError(describeError(caught));
    onError?.(caught);
  }

  async function applySelected() {
    if (!selectedTemplate || busyRef.current) return;
    const status = resolveCompatibility(compatibility, selectedTemplate);
    if (!status.compatible) return;
    busyRef.current = true;
    setBusyAction('apply');
    setDetailError(null);
    setDetailFallbackWarning(false);
    try {
      const result = await onApply(selectedTemplate);
      setDetailFallbackWarning(Boolean(result && result.usingFallbackPipeline));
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
      setSelectedUuid(null);
    } catch (caught) {
      reportError(caught);
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  }

  function showDetail(template: ShaderTemplate) {
    setDetailError(null);
    setDetailFallbackWarning(false);
    setSelectedUuid(template.uuid);
  }

  const compatibilityStatus = selectedTemplate ? resolveCompatibility(compatibility, selectedTemplate) : undefined;

  return (
    <section className={`${styles.root}${className ? ` ${className}` : ''}`} data-slot="shader-template-library" aria-label="Shader 模板库">
      {selectedTemplate ? (
        <>
          <div className={styles.heading}>
            <button className={styles.backButton} type="button" onClick={() => { setSelectedUuid(null); setDetailError(null); setDetailFallbackWarning(false); }}>
              <ArrowLeft size={14} aria-hidden="true" /> 返回模板
            </button>
          </div>
          <div className={styles.detail} data-slot="shader-template-detail" data-template-uuid={selectedTemplate.uuid}>
            <div className={styles.detailPreview} aria-label="Shader 预览占位" />
            <h3 className={styles.detailName}>{selectedTemplate.name}</h3>
            <p className={styles.detailMeta}>Shader API {selectedTemplate.shaderApiVersion}</p>
            {compatibilityStatus && !compatibilityStatus.compatible && (
              <p className={styles.detailCompatibility} role="status">无法应用：{compatibilityStatus.reason || '此模板与当前目标不兼容。'}</p>
            )}
            {detailError && <p className={styles.detailError} role="alert">{detailError}</p>}
            {detailFallbackWarning && <p className={styles.detailFallbackWarning} role="status">模板已应用，但目标 Layer 的 Shader 编译失败，已使用默认渲染。</p>}
            <div className={styles.actions}>
              <button className={styles.action} type="button" onClick={() => void applySelected()} disabled={busyAction !== null || compatibilityStatus?.compatible === false}>
                {busyAction === 'apply' ? '应用中…' : '应用'}
              </button>
              {selectedTemplate.source === 'user' && onRenameTemplate && (
                <button className={styles.action} type="button" onClick={() => setNameDialog({ uuid: selectedTemplate.uuid })} disabled={busyAction !== null}>重命名</button>
              )}
              {selectedTemplate.source === 'user' && onDeleteTemplate && (
                <button className={`${styles.action} ${styles.danger}`} type="button" onClick={() => setDeleteUuid(selectedTemplate.uuid)} disabled={busyAction !== null}>删除</button>
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className={styles.heading}>
            <h2 className={styles.title}>Shader 模板</h2>
          </div>
          {templates.length > 0 ? (
            <div className={styles.grid} data-slot="shader-template-grid" aria-label="Shader 模板列表">
              {templates.map((template) => (
                <button
                  className={styles.card}
                  key={template.uuid}
                  type="button"
                  data-template-uuid={template.uuid}
                  aria-label={`查看模板 ${template.name}`}
                  onClick={() => showDetail(template)}
                >
                  <span className={styles.preview} aria-hidden="true" />
                  <span className={styles.cardName} title={template.name}>{template.name}</span>
                </button>
              ))}
            </div>
          ) : <p className={styles.empty}>暂无 Shader 模板。</p>}
        </>
      )}

      {templateToRename && onRenameTemplate && (
        <RenameTemplateDialog
          open
          defaultName={templateToRename.name}
          onOpenChange={(open) => { if (!open) setNameDialog(null); }}
          onRenameTemplate={(name) => onRenameTemplate(templateToRename.uuid, name)}
          onError={onError}
        />
      )}
      <AlertDialog open={Boolean(templateToDelete)} onOpenChange={(open) => { if (!open && busyAction !== 'delete') setDeleteUuid(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除“{templateToDelete?.name}”？</AlertDialogTitle>
            <AlertDialogDescription>此操作无法撤销。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyAction === 'delete'}>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busyAction === 'delete'} onClick={() => void confirmDelete()}>
              {busyAction === 'delete' ? '删除中…' : '删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export interface ShaderTemplateLibraryDialogProps extends ShaderTemplateLibraryProps {
  open: boolean;
  onOpenChange(open: boolean): void;
}

/** A viewport Portal for the App-owned library, including its page-level close affordance. */
export function ShaderTemplateLibraryDialog({
  open,
  onOpenChange,
  ...libraryProps
}: ShaderTemplateLibraryDialogProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogContent open={open} backdropClassName={styles.libraryBackdrop} className={styles.libraryModal} aria-label="Shader 模板库">
        <header className={styles.libraryHeader}>
          <DialogPrimitive.Title className={styles.libraryTitle}>Shader 模板库</DialogPrimitive.Title>
          <button className={styles.libraryClose} type="button" aria-label="关闭 Shader 模板库" onClick={() => onOpenChange(false)}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className={styles.libraryBody}>
          <ShaderTemplateLibrary {...libraryProps} />
        </div>
      </DialogContent>
    </DialogPrimitive.Root>
  );
}

export { ShaderTemplateLibrary as TemplateLibrary };
