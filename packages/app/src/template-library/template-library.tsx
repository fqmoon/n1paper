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
import { SelectionGroup, SelectionGroupItem } from '@/components/selection-group/SelectionGroup';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/menu/DropdownMenu';
import { Input } from '@/components/input/Input';
import { shaderTextLanguageTag, t } from '@/i18n/i18n';
import type { TextMessageKey } from '@/i18n/messages';
import {
  BREAKOUT_SHADER_TEMPLATE_UUID,
  FALLING_LEAVES_SHADER_TEMPLATE_UUID,
  GHOST_PEN_SHADER_TEMPLATE_UUID,
  GRID_PAPER_SHADER_TEMPLATE_UUID,
  HUD_SHADER_TEMPLATE_UUID,
  OUTLINE_PEN_SHADER_TEMPLATE_UUID,
  PERSIST_CORNELL_BOX_SHADER_TEMPLATE_UUID,
  RAINBOW_SHADER_TEMPLATE_UUID,
  SYSTEM_SHADER_TEMPLATE_UUID,
} from '@/templates/shader-template';
import { ChevronDown, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { scanShaderParameters, selectLocalizedText } from 'n1paper';

import { Button } from '@/components/button/Button';
import { CollapsePanel, CollapseRoot, CollapseToggle } from '@/components/collapse/Collapse';
import type { ShaderTemplate, ShaderTemplateWarningInput } from './types';
import styles from './template-library.module.css';
import { TemplatePreviewController, previewPaperFactory, type TemplatePreview, type PreviewSize } from './preview-controller';
import {
  DEFAULT_PREVIEW_TIER,
  declaredPreviewSize,
  isPreviewTier,
  type DeclaredPreviewSize,
  type PreviewTier,
} from './preview-tiers';
import {
  TEMPLATE_LIBRARY_GROUPS,
  loadCollapsedGroups,
  loadPreviewTier,
  loadScrollAnchor,
  saveCollapsedGroups,
  savePreviewTier,
  saveScrollAnchor,
  type TemplateLibraryGroup,
  type TemplateLibraryScrollAnchor,
} from './library-preferences';
import { applyScrollAnchor, readScrollAnchor } from './library-scroll-anchor';

export type { ShaderTemplate, ShaderTemplateWarningInput } from './types';

/** Built-in template display names belong to the App copy, not to the user
 * record name or the Shader source. Keyed by stable UUID so a user template
 * that happens to share the words is never translated. */
const BUILTIN_TEMPLATE_NAME_KEYS: Readonly<Record<string, TextMessageKey>> = {
  [SYSTEM_SHADER_TEMPLATE_UUID]: 'template.builtinName.inkPen',
  [GRID_PAPER_SHADER_TEMPLATE_UUID]: 'template.builtinName.gridPaper',
  [HUD_SHADER_TEMPLATE_UUID]: 'template.builtinName.hud',
  [FALLING_LEAVES_SHADER_TEMPLATE_UUID]: 'template.builtinName.fallingLeaves',
  [RAINBOW_SHADER_TEMPLATE_UUID]: 'template.builtinName.rainbow',
  [GHOST_PEN_SHADER_TEMPLATE_UUID]: 'template.builtinName.ghostPen',
  [OUTLINE_PEN_SHADER_TEMPLATE_UUID]: 'template.builtinName.outlinePen',
  [PERSIST_CORNELL_BOX_SHADER_TEMPLATE_UUID]: 'template.builtinName.cornellBoxPathTracer',
  [BREAKOUT_SHADER_TEMPLATE_UUID]: 'template.builtinName.breakout',
};

function templateDisplayName(template: ShaderTemplate): string {
  if (template.source === 'user') return template.name;
  const key = BUILTIN_TEMPLATE_NAME_KEYS[template.uuid];
  return key ? t(key) : template.name;
}

function describeError(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return t('common.errorUnknown');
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
  inputLabel = t('template.nameField'),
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
        {invalid && <InlineFeedback className={styles.nameError}>{t('template.nameRequired')}</InlineFeedback>}
        {error && <InlineFeedback className={styles.nameError}>{error}</InlineFeedback>}
        <DialogActions>
          <DialogCancel label={t('common.cancel')} disabled={submitting} />
          <DialogActionButton kind="confirm" label={t('common.confirm')} type="button" onClick={() => void submit()} busy={submitting} />
        </DialogActions>
      </DialogContent>
    </DialogRoot>
  );
}

export interface SaveAsTemplateDialogProps extends Omit<TemplateNameDialogProps, 'title' | 'onSubmit'> {
  onCreateTemplate(name: string): void | Promise<void>;
}

export function SaveAsTemplateDialog({ onCreateTemplate, ...props }: SaveAsTemplateDialogProps) {
  return <TemplateNameDialog {...props} title={t('template.dialog.saveAs.title')} onSubmit={onCreateTemplate} />;
}

export interface RenameTemplateDialogProps extends Omit<TemplateNameDialogProps, 'title' | 'onSubmit'> {
  onRenameTemplate(name: string): void | Promise<void>;
}

export function RenameTemplateDialog({ onRenameTemplate, ...props }: RenameTemplateDialogProps) {
  return <TemplateNameDialog {...props} title={t('template.dialog.rename.title')} onSubmit={onRenameTemplate} />;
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
  /** Preview size tier. Presentation input only; the library reports the declared size back. */
  previewTier?: PreviewTier;
  /**
   * The preview box size the current tier declares, in CSS px. This is a
   * statement, not a measurement: the value holds whether or not the group is
   * expanded and no card has rendered yet.
   */
  onDeclaredPreviewSize?(size: DeclaredPreviewSize): void;
  previews?: TemplatePreviewController;
}

function PreviewImage({ uuid, controller, preview }: { uuid: string; controller?: TemplatePreviewController; preview?: TemplatePreview }) {
  const area = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    controller?.setHost(uuid, area.current);
    return () => controller?.setHost(uuid, null);
  }, [controller, uuid]);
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
      {!preview?.bitmap && <span className={styles.previewStatus}>{preview?.status === 'error' ? t('template.preview.unavailable') : preview ? t('template.preview.pending') : ''}</span>}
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
  const { name, description } = useMemo(() => {
    const metadata = scanShaderParameters(template.shaderSource).metadata;
    const languageTag = shaderTextLanguageTag();
    return {
      name: selectLocalizedText(metadata, 'name', languageTag),
      description: selectLocalizedText(metadata, 'description', languageTag),
    };
  }, [template.shaderSource]);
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

/** Group headings and their empty states are copy, so the table stores keys: a
 * module evaluating before `initLocale` must not resolve the language here. */
const GROUP_TITLE_KEYS: Readonly<Record<TemplateLibraryGroup, TextMessageKey>> = {
  user: 'template.group.user',
  system: 'template.group.system',
  experimental: 'template.group.experimental',
};

/** Empty copy stays truthful for the groups that can be empty on their own. */
const GROUP_EMPTY_KEYS: Readonly<Record<TemplateLibraryGroup, TextMessageKey>> = {
  user: 'template.group.empty.user',
  system: 'template.group.empty.system',
  experimental: 'template.group.empty.experimental',
};

/** A group's grid names itself after the group; English would repeat the heading's
 * plural if this were `${title} templates`, so each source names itself. */
const GROUP_LIST_KEYS: Readonly<Record<TemplateLibraryGroup, TextMessageKey>> = {
  user: 'template.group.list.user',
  system: 'template.group.list.system',
  experimental: 'template.group.list.experimental',
};

export function ShaderTemplateLibrary({
  templates,
  templateWarning,
  onApply,
  onRenameTemplate,
  onDeleteTemplate,
  onError,
  className,
  previews,
  previewTier = DEFAULT_PREVIEW_TIER,
  onDeclaredPreviewSize,
}: ShaderTemplateLibraryProps) {
  const [openMenuUuid, setOpenMenuUuid] = useState<string | null>(null);
  const [nameDialog, setNameDialog] = useState<{ uuid: string; open: boolean } | null>(null);
  const nameDialogRef = useRef(nameDialog);
  useLayoutEffect(() => { nameDialogRef.current = nameDialog; }, [nameDialog]);
  // The confirmation keeps its target until the exit animation finishes, so
  // focus can return to the card that opened it.
  const [deleteDialog, setDeleteDialog] = useState<{ uuid: string; open: boolean } | null>(null);
  const [busyAction, setBusyAction] = useState<'apply' | 'delete' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [fallbackWarning, setFallbackWarning] = useState(false);
  // Collapsed groups are remembered per App, not per opening; the initial read
  // already includes the default collapse of the experimental group.
  const [collapsedGroups, setCollapsedGroups] = useState<TemplateLibraryGroup[]>(loadCollapsedGroups);
  const busyRef = useRef(false);
  const libraryRef = useRef<HTMLElement>(null);
  const pointer = useRef<{ x: number; y: number; type: string } | null>(null);

  // The tier is the only size input: the card and the render target are both
  // read from it, so no layout measurement feeds back into either.
  const declaredSize = declaredPreviewSize(previewTier);
  useLayoutEffect(() => {
    onDeclaredPreviewSize?.(declaredSize);
  }, [declaredSize, onDeclaredPreviewSize]);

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

  const groups = TEMPLATE_LIBRARY_GROUPS.map((source) => ({
    source,
    title: t(GROUP_TITLE_KEYS[source]),
    templates: templates.filter((template) => template.source === source),
  })).filter((group) => group.source !== 'experimental' || group.templates.length > 0);

  function setGroupExpanded(group: TemplateLibraryGroup, expanded: boolean) {
    const next = expanded
      ? collapsedGroups.filter((item) => item !== group)
      : [...collapsedGroups, group];
    setCollapsedGroups(next);
    saveCollapsedGroups(next);
  }

  const templateToDelete = deleteDialog === null ? undefined : templates.find((template) => template.uuid === deleteDialog.uuid);
  const templateToRename = nameDialog === null ? undefined : templates.find((template) => template.uuid === nameDialog.uuid);

  useEffect(() => {
    if (openMenuUuid !== null && !templates.some((template) => template.uuid === openMenuUuid)) setOpenMenuUuid(null);
    if (deleteDialog !== null && !templates.some((template) => template.uuid === deleteDialog.uuid)) setDeleteDialog(null);
    if (nameDialog !== null && !templates.some((template) => template.uuid === nameDialog.uuid)) setNameDialog(null);
  }, [deleteDialog, nameDialog, openMenuUuid, templates]);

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
    const dialog = deleteDialog;
    if (!templateToDelete || !dialog || !onDeleteTemplate || busyRef.current) return;
    busyRef.current = true;
    setBusyAction('delete');
    try {
      await onDeleteTemplate(templateToDelete.uuid);
      setDeleteDialog((current) => current === dialog ? { ...dialog, open: false } : current);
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
    <section ref={libraryRef} tabIndex={-1} className={`${styles.root}${className ? ` ${className}` : ''}`} data-slot="shader-template-library" aria-label={t('template.library.label')} style={{ '--preview-tier-width': `${declaredSize.cssWidth}px` } as CSSProperties}>
      {busyAction === 'apply' && <p className={styles.empty} role="status">{t('template.applying')}</p>}
      {actionError && <InlineFeedback className={styles.actionError}>{actionError}</InlineFeedback>}
      {fallbackWarning && (
        <Notice tone="warning" role="status" className={styles.fallbackWarning}>
          {t('template.appliedFallback')}
        </Notice>
      )}
      {groups.map((group) => (
        <CollapseRoot
          key={group.source}
          open={!collapsedGroups.includes(group.source)}
          onOpenChange={(open) => setGroupExpanded(group.source, open)}
          render={<section className={styles.group} data-group-id={group.source} aria-label={group.title} />}
        >
          <CollapseToggle className={styles.groupToggle}>
            <ChevronDown size={14} className={styles.groupToggleIcon} aria-hidden="true" />
            {group.title}
          </CollapseToggle>
          {/* The panel stays unmounted while collapsed, so a closed group also
              releases its previews instead of hiding live content. */}
          <CollapsePanel>
            {group.templates.length > 0 ? (
              <div className={styles.grid} data-slot="shader-template-grid" aria-label={t(GROUP_LIST_KEYS[group.source])}>
                {group.templates.map((template) => {
                  const warning = resolveWarning(templateWarning, template);
                  const preview = previews?.get(template);
                  const displayName = templateDisplayName(template);
                  return (
                    <DropdownMenu key={template.uuid} open={openMenuUuid === template.uuid} onOpenChange={(open) => {
                      setOpenMenuUuid((current) => open ? template.uuid : current === template.uuid ? null : current);
                    }}>
                      <DropdownMenuTrigger
                        render={<Button variant="card" size="stretch" className={styles.card} />}
                        data-template-uuid={template.uuid}
                        aria-label={t('template.card.menuAria', displayName)}
                        disabled={busyAction !== null}
                        onPointerEnter={(event) => { if (event.pointerType !== 'touch') previews?.hover(template.uuid); }}
                        onPointerLeave={(event) => { if (event.pointerType !== 'touch') previews?.leave(template.uuid); }}
                      >
                        <PreviewImage uuid={template.uuid} controller={previews} preview={preview} />
                        <span className={styles.cardName} data-slot="template-name" title={displayName}>{displayName}</span>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent aria-label={t('template.card.actionsAria', displayName)}>
                        <TemplateMenuHeader template={template} />
                        {warning && <InlineFeedback tone="warning" role="status" className={styles.menuWarning}>{warning}</InlineFeedback>}
                        {preview?.warning && <InlineFeedback tone="warning" role="status" className={styles.menuWarning}>{preview.warning}</InlineFeedback>}
                        <DropdownMenuItem disabled={busyAction !== null} onClick={() => void applyTemplate(template)}>
                          {t('template.action.apply')}
                        </DropdownMenuItem>
                        {template.source === 'user' && onRenameTemplate && (
                          <DropdownMenuItem disabled={busyAction !== null} onClick={() => setNameDialog({ uuid: template.uuid, open: true })}>{t('common.rename')}</DropdownMenuItem>
                        )}
                        {template.source === 'user' && onDeleteTemplate && (
                          <DropdownMenuItem variant="destructive" disabled={busyAction !== null} onClick={() => setDeleteDialog({ uuid: template.uuid, open: true })}>{t('common.delete')}</DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  );
                })}
              </div>
            ) : <p className={styles.empty}>{t(GROUP_EMPTY_KEYS[group.source])}</p>}
          </CollapsePanel>
        </CollapseRoot>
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
      <AlertDialog
        open={Boolean(deleteDialog?.open && templateToDelete)}
        onOpenChange={(open) => {
          if (!open && busyAction !== 'delete' && deleteDialog) {
            setDeleteDialog((current) => current === deleteDialog ? { ...deleteDialog, open: false } : current);
          }
        }}
        onOpenChangeComplete={(open) => {
          if (!open) setDeleteDialog((current) => current === deleteDialog ? null : current);
        }}
      >
        <AlertDialogContent finalFocus={() => deleteDialog ? focusCard(deleteDialog.uuid) : libraryRef.current}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('template.delete.title', templateToDelete?.name ?? '')}</AlertDialogTitle>
            <AlertDialogDescription>{t('common.irreversible')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel label={t('common.cancel')} disabled={busyAction === 'delete'} />
            <AlertDialogAction label={t('common.confirm')} variant="destructive" busy={busyAction === 'delete'} onClick={() => void confirmDelete()} />
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

/** The debounce that separates a pause in scrolling from a preference write. */
const SCROLL_ANCHOR_WRITE_DELAY_MS = 200;

export interface ShaderTemplateLibraryDialogProps extends ShaderTemplateLibraryProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  finalFocus?: DialogFinalFocus;
  /** Enables an independent preview session using the App's existing WASM asset. */
  wasmUrl?: string;
  /** Uses the same CSS-to-render-pixel scale as the main Paper canvas. */
  resolutionScale?: number;
}

/** A viewport Portal for the App-owned library, including its page-level close affordance. */
export function ShaderTemplateLibraryDialog({
  open,
  onOpenChange,
  wasmUrl,
  finalFocus,
  resolutionScale = 1,
  ...libraryProps
}: ShaderTemplateLibraryDialogProps) {
  const [previews, setPreviews] = useState<TemplatePreviewController | undefined>();
  const [, updatePreview] = useState(0);
  const [previewTier, setPreviewTier] = useState<PreviewTier>(loadPreviewTier);
  const [declaredPreview, setDeclaredPreview] = useState<DeclaredPreviewSize | null>(null);
  // The scrolling body mounts one commit after the dialog opens (the popup needs
  // a frame to enter), so the element is tracked as state rather than read from
  // a ref once.
  const [bodyElement, setBodyElement] = useState<HTMLDivElement | null>(null);
  const latestAnchor = useRef<TemplateLibraryScrollAnchor | null>(null);

  // Render size comes from the tier declaration and the App's resolution scale.
  // Nothing measures a card, so the session can start before any card exists.
  const previewSize = useMemo<PreviewSize | undefined>(() => declaredPreview === null ? undefined : {
    cssWidth: declaredPreview.cssWidth,
    cssHeight: declaredPreview.cssHeight,
    width: Math.max(1, Math.round(declaredPreview.cssWidth * resolutionScale)),
    height: Math.max(1, Math.round(declaredPreview.cssHeight * resolutionScale)),
  }, [declaredPreview, resolutionScale]);

  const handleDeclaredPreviewSize = useCallback((size: DeclaredPreviewSize) => {
    setDeclaredPreview((previous) => previous && previous.cssWidth === size.cssWidth
      && previous.cssHeight === size.cssHeight ? previous : size);
  }, []);

  useLayoutEffect(() => {
    if (!open || !wasmUrl || !previewSize) {
      setPreviews(undefined);
      return;
    }
    // A tier change is a new render size, so the session is rebuilt rather than resized.
    let active = true;
    const session = new TemplatePreviewController(previewPaperFactory(wasmUrl), previewSize, () => {
      if (active) updatePreview((value) => value + 1);
    });
    setPreviews(session);
    return () => { active = false; session.dispose(); };
  }, [open, wasmUrl, previewSize]);
  useLayoutEffect(() => { previews?.sync(libraryProps.templates); }, [previews, libraryProps.templates]);

  const saveLatestAnchor = useCallback(() => {
    if (latestAnchor.current) saveScrollAnchor(latestAnchor.current);
  }, []);

  // Restore before the first paint. The library already applied the remembered
  // collapse state in its first render, so the position is restored into the
  // layout the user left, not into a temporary fully expanded one.
  useLayoutEffect(() => {
    if (!open || !bodyElement) return;
    const anchor = loadScrollAnchor();
    latestAnchor.current = anchor;
    applyScrollAnchor(bodyElement, anchor);
  }, [bodyElement, open]);

  useEffect(() => {
    if (!open || !bodyElement) return;
    const body = bodyElement;
    let frame: number | null = null;
    let timer: number | null = null;
    const capture = () => {
      latestAnchor.current = readScrollAnchor(body) ?? latestAnchor.current;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => { timer = null; saveLatestAnchor(); }, SCROLL_ANCHOR_WRITE_DELAY_MS);
    };
    const onScroll = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => { frame = null; capture(); });
    };
    body.addEventListener('scroll', onScroll, { passive: true });
    // Collapsing a group or switching tiers reflows the content under a fixed
    // scroll offset, so the anchor is re-recorded after that reflow too.
    const observer = new ResizeObserver(capture);
    const content = body.firstElementChild;
    if (content) observer.observe(content);
    return () => {
      body.removeEventListener('scroll', onScroll);
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
      if (timer !== null) window.clearTimeout(timer);
      // Closing writes the position the user left at, without waiting for the debounce.
      if (body.isConnected) latestAnchor.current = readScrollAnchor(body) ?? latestAnchor.current;
      saveLatestAnchor();
    };
  }, [bodyElement, open, saveLatestAnchor]);

  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogContent finalFocus={finalFocus} className={styles.libraryModal} aria-label={t('template.library.label')}>
        <DialogHeader className={styles.libraryHeader}>
          <DialogTitle>{t('template.library.label')}</DialogTitle>
          <div className={styles.libraryHeaderActions}>
            <SelectionGroup
              className={styles.tierGroup}
              aria-label={t('template.preview.tierGroupAria')}
              value={previewTier}
              onValueChange={(value) => {
                if (!isPreviewTier(value)) return false;
                setPreviewTier(value);
                savePreviewTier(value);
              }}
            >
              <SelectionGroupItem className={styles.tierOption} value="small" aria-label={t('template.preview.tier.small')} title={t('template.preview.tier.small')}>{t('template.preview.tier.short.small')}</SelectionGroupItem>
              <SelectionGroupItem className={styles.tierOption} value="medium" aria-label={t('template.preview.tier.medium')} title={t('template.preview.tier.medium')}>{t('template.preview.tier.short.medium')}</SelectionGroupItem>
              <SelectionGroupItem className={styles.tierOption} value="large" aria-label={t('template.preview.tier.large')} title={t('template.preview.tier.large')}>{t('template.preview.tier.short.large')}</SelectionGroupItem>
            </SelectionGroup>
            <DialogClose aria-label={t('template.library.close')}>
              <X size={18} aria-hidden="true" />
            </DialogClose>
          </div>
        </DialogHeader>
        <DialogBody ref={setBodyElement} className={styles.libraryBody}>
          <ShaderTemplateLibrary
            {...libraryProps}
            previewTier={previewTier}
            previews={previews}
            onDeclaredPreviewSize={open ? handleDeclaredPreviewSize : undefined}
          />
        </DialogBody>
      </DialogContent>
    </DialogRoot>
  );
}

export { ShaderTemplateLibrary as TemplateLibrary };
