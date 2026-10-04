// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/dialog/AlertDialog';
import { DialogContent } from '@/components/dialog/Dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/menu/DropdownMenu';
import { Button } from '@/components/button/Button';
import { Input } from '@/components/input/Input';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { ShaderTemplate, ShaderTemplateWarningInput } from './types';
import styles from './template-library.module.css';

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
  templateWarning?: ShaderTemplateWarningInput;
  onApply(template: ShaderTemplate): void | ShaderTemplateApplyResult | Promise<void | ShaderTemplateApplyResult>;
  onRenameTemplate?(uuid: string, name: string): void | Promise<void>;
  onDeleteTemplate?(uuid: string): void | Promise<void>;
  onError?(error: unknown): void;
  className?: string;
}

export function ShaderTemplateLibrary({
  templates,
  templateWarning,
  onApply,
  onRenameTemplate,
  onDeleteTemplate,
  onError,
  className,
}: ShaderTemplateLibraryProps) {
  const [nameDialog, setNameDialog] = useState<{ uuid: string } | null>(null);
  const [deleteUuid, setDeleteUuid] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'apply' | 'delete' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [fallbackWarning, setFallbackWarning] = useState(false);
  const busyRef = useRef(false);
  const libraryRef = useRef<HTMLElement>(null);

  const templateToDelete = deleteUuid === null ? undefined : templates.find((template) => template.uuid === deleteUuid);
  const templateToRename = nameDialog === null ? undefined : templates.find((template) => template.uuid === nameDialog.uuid);

  useEffect(() => {
    if (deleteUuid !== null && !templates.some((template) => template.uuid === deleteUuid)) setDeleteUuid(null);
    if (nameDialog !== null && !templates.some((template) => template.uuid === nameDialog.uuid)) setNameDialog(null);
  }, [deleteUuid, nameDialog, templates]);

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
    <section ref={libraryRef} tabIndex={-1} className={`${styles.root}${className ? ` ${className}` : ''}`} data-slot="shader-template-library" aria-label="Shader 模板库">
      <div className={styles.heading}>
        <h2 className={styles.title}>Shader 模板</h2>
      </div>
      {busyAction === 'apply' && <p className={styles.empty} role="status">应用中…</p>}
      {actionError && <p className={styles.actionError} role="alert">{actionError}</p>}
      {fallbackWarning && <p className={styles.fallbackWarning} role="status">模板已应用，但目标 Layer 的 Shader 编译失败，已使用默认渲染。</p>}
      {templates.length > 0 ? (
        <div className={styles.grid} data-slot="shader-template-grid" aria-label="Shader 模板列表">
          {templates.map((template) => {
            const warning = resolveWarning(templateWarning, template);
            return (
              <DropdownMenu key={template.uuid}>
                <DropdownMenuTrigger
                  className={styles.card}
                  data-template-uuid={template.uuid}
                  aria-label={`${template.name} 的菜单`}
                  disabled={busyAction !== null}
                >
                  <span className={styles.preview} aria-hidden="true" />
                  <span className={styles.cardName} title={template.name}>{template.name}</span>
                </DropdownMenuTrigger>
                <DropdownMenuContent aria-label={`${template.name} 操作`}>
                  <p className={styles.menuMeta}>Shader API {template.shaderApiVersion}</p>
                  {warning && <p className={styles.menuWarning} role="status">{warning}</p>}
                  <DropdownMenuItem disabled={busyAction !== null} onClick={() => void applyTemplate(template)}>
                    应用
                  </DropdownMenuItem>
                  {template.source === 'user' && onRenameTemplate && (
                    <DropdownMenuItem disabled={busyAction !== null} onClick={() => setNameDialog({ uuid: template.uuid })}>重命名</DropdownMenuItem>
                  )}
                  {template.source === 'user' && onDeleteTemplate && (
                    <DropdownMenuItem variant="destructive" disabled={busyAction !== null} onClick={() => setDeleteUuid(template.uuid)}>删除</DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            );
          })}
        </div>
      ) : <p className={styles.empty}>暂无 Shader 模板。</p>}

      {templateToRename && onRenameTemplate && (
        <RenameTemplateDialog
          open
          defaultName={templateToRename.name}
          finalFocus={() => focusCard(templateToRename.uuid)}
          onOpenChange={(open) => { if (!open) setNameDialog(null); }}
          onRenameTemplate={(name) => onRenameTemplate(templateToRename.uuid, name)}
          onError={onError}
        />
      )}
      <AlertDialog open={Boolean(templateToDelete)} onOpenChange={(open) => { if (!open && busyAction !== 'delete') setDeleteUuid(null); }}>
        <AlertDialogContent finalFocus={() => deleteUuid ? focusCard(deleteUuid) : libraryRef.current}>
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
