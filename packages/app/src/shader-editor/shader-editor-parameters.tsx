// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { BrushMaterial, N1Paper, ShaderParamValue } from 'n1paper';

import { t } from '@/i18n/i18n';
import { ShaderParamsPanel } from '@/shared/shader-parameters/shader-params-panel';
import type { ShaderEditorSession } from './shader-editor-session';
import type { ShaderTarget } from './contracts';

export type ShaderEditorParameterMaterial = Pick<BrushMaterial,
  'getParameterDefinitions' | 'getParameterValues' | 'setParameter'>;
export type ShaderEditorParameterPaper = Pick<N1Paper, 'layers' | 'addEventListener' | 'removeEventListener'>;

interface ShaderEditorParametersProps {
  session: ShaderEditorSession;
  target: ShaderTarget;
  paper: ShaderEditorParameterPaper;
  material: ShaderEditorParameterMaterial;
  disabled: boolean;
  active: boolean;
  canInteract(): boolean;
  onBeforeMutation?(): void;
}

interface ParametersSnapshot {
  definitions: ReturnType<ShaderEditorParameterMaterial['getParameterDefinitions']>;
  values: ReturnType<ShaderEditorParameterMaterial['getParameterValues']>;
  revision: number;
}

/** Parameters always belong to the committed Material of this fixed editor target. */
export function ShaderEditorParameters({ session, target, paper, material, disabled, active, canInteract, onBeforeMutation }: ShaderEditorParametersProps) {
  const snapshotRef = useRef<ParametersSnapshot | null>(null);
  const revisionRef = useRef(0);
  const [error, setError] = useState('');
  const contextRef = useRef({ mounted: true, disabled, active, canInteract, paper, material, target });
  useLayoutEffect(() => {
    contextRef.current = { mounted: true, disabled, active, canInteract, paper, material, target };
    return () => { contextRef.current.mounted = false; };
  }, [disabled, active, canInteract, paper, material, target]);

  const hasTarget = useCallback(() => session.getTarget() === target
    && paper.layers.items.some((layer) => layer.id === target.layerId && layer.getBrushMaterial() === material),
  [session, target, paper, material]);

  const subscribe = useCallback((notify: () => void) => {
    paper.addEventListener('contentchange', notify);
    paper.addEventListener('viewchange', notify);
    const unsubscribe = session.subscribe(notify);
    return () => {
      paper.removeEventListener('contentchange', notify);
      paper.removeEventListener('viewchange', notify);
      unsubscribe();
    };
  }, [paper, session]);
  const getSnapshot = useCallback((): ParametersSnapshot | null => {
    try {
      if (hasTarget()) {
        const definitions = material.getParameterDefinitions();
        const values = material.getParameterValues();
        const previous = snapshotRef.current;
        if (previous?.definitions === definitions && previous.values === values) return previous;
        if (previous?.definitions !== definitions) revisionRef.current += 1;
        const next = { definitions, values, revision: revisionRef.current };
        snapshotRef.current = next;
        return next;
      }
    } catch { /* A removed or disposed target cannot expose parameters. */ }
    if (snapshotRef.current) revisionRef.current += 1;
    snapshotRef.current = null;
    return null;
  }, [hasTarget, material]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => { setError(''); }, [snapshot?.revision, paper, material, target]);

  const isCurrent = () => {
    const context = contextRef.current;
    return context.mounted && !context.disabled && context.active && context.canInteract()
      && context.paper === paper && context.material === material && context.target === target
      && hasTarget() && snapshot !== null && snapshotRef.current?.revision === snapshot.revision
      && material.getParameterDefinitions() === snapshot.definitions;
  };
  const getCurrentValue = (name: string): ShaderParamValue | null => {
    try {
      if (!isCurrent()) return null;
      return material.getParameterValues()[name] ?? null;
    } catch { return null; }
  };
  const changeParameter = (name: string, value: ShaderParamValue) => {
    try {
      if (!isCurrent()) return;
      setError('');
      onBeforeMutation?.();
      if (!isCurrent()) return;
      material.setParameter(name, value);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  if (!snapshot) return <p role="status">{t('param.unavailable')}</p>;
  return <>
    <ShaderParamsPanel
      key={snapshot.revision}
      definitions={snapshot.definitions}
      values={snapshot.values}
      getCurrentValue={getCurrentValue}
      onChange={changeParameter}
      disabled={disabled || !canInteract()}
      parentOpen={active}
    />
    {error && <p role="alert">{t('shader.parameters.failed', error)}</p>}
  </>;
}
