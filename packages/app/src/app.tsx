// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { APP_VERSION, SDK_VERSION } from './app-version';
import { useAppRuntime } from './app-runtime';
import type { PaperCanvasController } from './paper-editor/paper-canvas';
import { OverlayStackProvider } from './components/overlay/OverlayStack';
import { BlockingFeedback } from './components/feedback/Feedback';
import { newLogoPaperOptions, replayLogoPaperStrokes } from './logo-paper';
import { newPaperOptions } from './paper-background';
import { WorkspaceLayout } from './sidebar/workspace-layout';
import { WorkspaceArea } from './paper-workspace/workspace-area';
import { CurrentPaperEditor } from './paper-editor/current-paper-editor';
import { ShaderEditorSession } from './shader-editor/shader-editor-session';
import { ShaderTemplateManager } from './templates/shader-template-manager';
import type { AppTemplateStore } from './templates/app-template-store';
import { ShaderTemplateLibraryDialog, type ShaderTemplateLibraryDialogProps } from './template-library';
import { animationFrameRateSettingToFrameRate, loadAnimationFrameRateSetting, loadFingerDrawingEnabled, loadHoldToEraseEnabled, loadRenderResolutionSetting, loadSpeedSmoothingStrength, loadPositionSmoothingStrength, renderResolutionScale, saveAnimationFrameRateSetting, saveFingerDrawingEnabled, saveHoldToEraseEnabled, saveRenderResolutionSetting, saveSpeedSmoothingStrength, savePositionSmoothingStrength, type AnimationFrameRateSetting, type RenderResolutionSetting } from './settings/app-settings';
import { SettingsDialogHost, type SettingsDialogController } from './settings/settings-dialog-host';
import { ReleaseNotesHost, type ReleaseNotesController } from './release-notes/release-notes-host';
import { InputGuideDialogHost, type InputGuideDialogController } from './input-guide/input-guide-dialog-host';
import { exportAppDiagnostics } from './diagnostics/app-diagnostics';
import { positionSmoothingWindowMs } from './input/position-smoothing';
import { speedSmoothingWindowMs } from './input/speed-smoothing';
import { detectPrimaryPanModifier, type PrimaryPanModifier } from './input/canvas-input';
import { currentLocale, t } from './i18n/i18n';
import { saveLocale, type AppLocale } from './i18n/locale';
import { switchAppLocale } from './i18n/locale-switch';

export { applyShaderTemplateToActiveLayer, applyShaderTemplateWithEditor } from './shader-editor/apply-shader-template';
export type { ActiveLayerShaderPaper, ShaderTemplateEditorCoordinator } from './shader-editor/apply-shader-template';
export type { AppTemplateStore } from './templates/app-template-store';

export interface AppProps {
  templateStore?: AppTemplateStore;
  TemplateLibrary?: ComponentType<ShaderTemplateLibraryDialogProps>;
}

function currentDevicePixelRatio(): number {
  const ratio = window.devicePixelRatio;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

/** Composition root: resource lifetime and genuine cross-region coordination. */
export function App({
  templateStore: suppliedTemplateStore,
  TemplateLibrary = ShaderTemplateLibraryDialog,
}: AppProps = {}) {
  const [templateStore] = useState(() => suppliedTemplateStore ?? new ShaderTemplateManager());
  // Keep the session available to page lifecycle handling without subscribing
  // the composition root to editor opening, closing, or draft changes.
  const [shaderSession] = useState(() => new ShaderEditorSession({}));
  const [animationFrameRateSetting, setAnimationFrameRateSetting] = useState<AnimationFrameRateSetting>(() => loadAnimationFrameRateSetting());
  const [renderResolutionSetting, setRenderResolutionSetting] = useState<RenderResolutionSetting>(() => loadRenderResolutionSetting());
  const [positionSmoothingStrength, setPositionSmoothingStrength] = useState(() => loadPositionSmoothingStrength());
  const [speedSmoothingStrength, setSpeedSmoothingStrength] = useState(() => loadSpeedSmoothingStrength());
  const [holdToEraseEnabled, setHoldToEraseEnabled] = useState(() => loadHoldToEraseEnabled());
  const [fingerDrawingEnabled, setFingerDrawingEnabled] = useState(() => loadFingerDrawingEnabled());
  const [devicePixelRatio, setDevicePixelRatio] = useState(currentDevicePixelRatio);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [layoutRoot, setLayoutRoot] = useState<HTMLElement | null>(null);
  const [triggerRoot, setTriggerRoot] = useState<HTMLDivElement | null>(null);
  const inputRef = useRef<PaperCanvasController | null>(null);
  const settingsRef = useRef<SettingsDialogController | null>(null);
  const releaseNotesRef = useRef<ReleaseNotesController | null>(null);
  const inputGuideRef = useRef<InputGuideDialogController | null>(null);
  // The Canvas picks its own pan modifier by platform; the input guide must
  // name that same key rather than choose one of its own.
  const [primaryPanModifier] = useState<PrimaryPanModifier>(() => detectPrimaryPanModifier());
  const [statusEvents] = useState(() => new EventTarget());
  const runtime = useAppRuntime({ canvas, layoutRoot, inputRef, shaderSession, animationFrameRateSetting, statusEvents });
  const { paper, workspaceSession, paperLoadState, deviceLost, deviceLostSaveState } = runtime;
  const openSettings = useCallback((origin?: HTMLElement | null) => settingsRef.current?.open(origin), []);
  const openReleaseNotes = useCallback((origin?: HTMLElement | null) => releaseNotesRef.current?.open(origin), []);
  const openInputGuide = useCallback((origin?: HTMLElement | null) => inputGuideRef.current?.open(origin), []);

  const updateAnimationFrameRateSetting = useCallback((nextSetting: AnimationFrameRateSetting) => {
    setAnimationFrameRateSetting(nextSetting);
    paper?.animation.setFrameRate(animationFrameRateSettingToFrameRate(nextSetting));
    saveAnimationFrameRateSetting(nextSetting);
  }, [paper]);
  const updateRenderResolutionSetting = useCallback((nextSetting: RenderResolutionSetting) => {
    setRenderResolutionSetting(nextSetting);
    saveRenderResolutionSetting(nextSetting);
  }, []);
  const updatePositionSmoothingStrength = useCallback((strength: number) => {
    setPositionSmoothingStrength(strength);
    savePositionSmoothingStrength(strength);
  }, []);
  const updateSpeedSmoothingStrength = useCallback((strength: number) => {
    setSpeedSmoothingStrength(strength);
    saveSpeedSmoothingStrength(strength);
  }, []);
  const updateHoldToEraseEnabled = useCallback((enabled: boolean) => {
    setHoldToEraseEnabled(enabled);
    saveHoldToEraseEnabled(enabled);
  }, []);
  const updateFingerDrawingEnabled = useCallback((enabled: boolean) => {
    setFingerDrawingEnabled(enabled);
    saveFingerDrawingEnabled(enabled);
  }, []);
  // Changing the language means reloading into it, which is only safe once the
  // work in front of the reader is on disk. The stroke ends first because a save
  // requested during one is deferred, and a deferred save never settles.
  const handleLocaleChange = useCallback((next: AppLocale) => switchAppLocale(next, {
    session: workspaceSession?.autosave ?? null,
    endActiveStroke: () => inputRef.current?.endActiveStroke(),
    save: saveLocale,
    reload: () => location.reload(),
  }), [workspaceSession]);

  useEffect(() => {
    let query: MediaQueryList | null = null;
    const update = () => {
      const dpr = currentDevicePixelRatio();
      setDevicePixelRatio(dpr);
      query?.removeEventListener('change', update);
      query = typeof window.matchMedia === 'function' ? window.matchMedia(`(resolution: ${dpr}dppx)`) : null;
      query?.addEventListener('change', update);
    };
    update();
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      query?.removeEventListener('change', update);
    };
  }, []);

  // Workspace commands get only the runtime capabilities they need. The
  // authoritative persisted binding remains in CurrentPaperSession.
  const editablePaper = useMemo(() => paper ? {
    animation: paper.animation,
    exportPaperFile: () => paper.exportPaperFile(),
    importPaperFile: (bytes: Uint8Array) => paper.importPaperFile(bytes),
    newPaper: () => paper.newPaper(newPaperOptions()),
    newLogoPaper: async () => {
      await paper.newPaper(newLogoPaperOptions());
      // The strokes are ordinary content: editable, erasable, undoable one by one.
      // The Logo is drawn on two brushes, so the ghost and rainbow Layers each
      // hold their own copy and the ink Layer stays empty for the user.
      replayLogoPaperStrokes(paper);
    },
  } : null, [paper]);

  return <OverlayStackProvider>
    <div ref={setLayoutRoot} className="app-shell">
      <WorkspaceLayout root={layoutRoot}>
      {!deviceLost && paper && editablePaper && canvas && layoutRoot && triggerRoot && workspaceSession && <WorkspaceArea
        triggerRoot={triggerRoot} canvas={canvas} paper={editablePaper}
        workspace={workspaceSession.workspace} autosave={workspaceSession.autosave} currentPaper={workspaceSession.currentPaper}
        onOpenReleaseNotes={openReleaseNotes}
        onOpenSettings={openSettings}
        onOpenInputGuide={openInputGuide}
        onPaperLoadFailed={runtime.onPaperLoadFailed} onPaperLoaded={runtime.onPaperLoaded}
        onWorkspaceOperation={runtime.runWorkspaceOperation} paperLoadState={paperLoadState}
      />}
      <CurrentPaperEditor
        paper={paper} workspaceSession={workspaceSession} paperLoadState={paperLoadState} deviceLost={deviceLost}
        loadedPaper={runtime.loadedPaper} canvas={canvas} onCanvasReady={setCanvas} onTriggerRootReady={setTriggerRoot}
        inputRef={inputRef} shaderSession={shaderSession} templateStore={templateStore} TemplateLibrary={TemplateLibrary}
        resolutionScale={renderResolutionScale(renderResolutionSetting, devicePixelRatio)}
        positionWindowMs={positionSmoothingWindowMs(positionSmoothingStrength)} speedWindowMs={speedSmoothingWindowMs(speedSmoothingStrength)}
        holdToEraseEnabled={holdToEraseEnabled}
        fingerDrawingEnabled={fingerDrawingEnabled}
        isPaperReady={runtime.isPaperReady} runtimeError={runtime.error} reportError={runtime.reportError} statusEvents={statusEvents}
      />
      </WorkspaceLayout>
    </div>
    {deviceLost && <BlockingFeedback title={t('deviceLost.title')} data-slot="paper-device-lost">
      {deviceLostSaveState?.status === 'saving' && <span>{t('deviceLost.saving')}</span>}
      {deviceLostSaveState?.status === 'saved' && <span>{t('deviceLost.saved')}</span>}
      {deviceLostSaveState?.status === 'failed'
        && <span>{t('deviceLost.saveFailed', deviceLostSaveState.message)}</span>}
      {deviceLostSaveState?.status === 'unavailable' && <span>{deviceLostSaveState.message}</span>}
      <span>{t('deviceLost.recover')}</span>
    </BlockingFeedback>}
    {!deviceLost && paper && <SettingsDialogHost
      ref={settingsRef} value={animationFrameRateSetting} onValueChange={updateAnimationFrameRateSetting}
      renderResolution={renderResolutionSetting} onRenderResolutionChange={updateRenderResolutionSetting}
      positionSmoothingStrength={positionSmoothingStrength} onPositionSmoothingStrengthChange={updatePositionSmoothingStrength}
      speedSmoothingStrength={speedSmoothingStrength} onSpeedSmoothingStrengthChange={updateSpeedSmoothingStrength}
      fingerDrawingEnabled={fingerDrawingEnabled} onFingerDrawingEnabledChange={updateFingerDrawingEnabled}
      holdToEraseEnabled={holdToEraseEnabled} onHoldToEraseEnabledChange={updateHoldToEraseEnabled}
      devicePixelRatio={devicePixelRatio}
      // The language cannot change under a mounted App: switching reloads the page.
      locale={currentLocale()} onLocaleChange={handleLocaleChange}
      onExportDiagnostics={exportAppDiagnostics}
    />}
    {!deviceLost && <ReleaseNotesHost
      ref={releaseNotesRef}
      // A launch announcement must not cover an error, but the standing entry
      // stays reachable: the Sidebar is usable while that error is inline.
      ready={paperLoadState === 'ready' && !runtime.error}
    />}
    {!deviceLost && <InputGuideDialogHost ref={inputGuideRef} primary={primaryPanModifier} />}
    <div className="workspace-loading" role="status" aria-live="polite" hidden={!runtime.loading}>
      <span className="workspace-loading-spinner" aria-hidden="true"></span><span>{t('workspace.loading')}</span>
    </div>
    <div className="app-version">-1paper app@{APP_VERSION} sdk@{SDK_VERSION}</div>
  </OverlayStackProvider>;
}
