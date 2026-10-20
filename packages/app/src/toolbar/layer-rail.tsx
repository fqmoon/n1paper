// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Link2, Unlink2 } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { Button } from '@/components/button/Button';
import { InlineFeedback } from '@/components/feedback/Feedback';

import { useLayerActions, type LayerActions } from './use-layer-actions';
import styles from './toolbar.module.css';

import type { LayerStripPaper } from './contracts';

export interface LayerStripProps {
  paper: LayerStripPaper;
  onBeforeLayerMutation?(): void;
  /** Leaves placement to an owning dock instead of the Rail's own Canvas edge position. */
  docked?: boolean;
  actions?: LayerActions;
}

export function LayerRail(props: LayerStripProps) {
  return props.actions
    ? <LayerRailView {...props} actions={props.actions} />
    : <StandaloneLayerRail {...props} />;
}

function StandaloneLayerRail(props: LayerStripProps) {
  const actions = useLayerActions(props.paper, props.onBeforeLayerMutation);
  return <LayerRailView {...props} actions={actions} />;
}

function LayerRailView({ paper, docked = false, actions }: LayerStripProps & { actions: LayerActions }) {
  const activeButtonRef = useRef<HTMLButtonElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const { duplicating, error } = actions;
  const layers = paper.layers.items;
  const activeLayer = paper.layers.active;
  const activeLayerIndex = layers.indexOf(activeLayer);
  const linkLabel = paper.viewLinked ? 'Link' : 'Unlink';

  useEffect(() => {
    if (groupRef.current?.contains(document.activeElement)) {
      activeButtonRef.current?.focus({ preventScroll: true });
    }
    activeButtonRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeLayer, activeLayerIndex]);

  return (
    <div className={docked ? `${styles.layerRail} ${styles.layerRailDocked}` : styles.layerRail} role="group" aria-label="图层列表">
      <Button
        variant="neutral" size="icon" className={styles.layerLinkButton}
        type="button"
        aria-label={linkLabel}
        aria-pressed={paper.viewLinked}
        title={linkLabel}
        onClick={() => actions.toggleLinked()}
      >
        {paper.viewLinked
          ? <Link2 size={20} strokeWidth={2.25} aria-hidden="true" />
          : <Unlink2 size={20} strokeWidth={2.25} aria-hidden="true" />}
      </Button>
      <div className={styles.layerLinkDivider} aria-hidden="true" />
      <div className={styles.layerScrollArea}>
        <div ref={groupRef} className={styles.layerGroup} role="radiogroup" aria-label="当前图层" aria-orientation="vertical">
          {layers.map((layer, index) => {
            const displayIndex = index + 1;
            const isActive = layer === activeLayer;
            const className = `${styles.layerButton} ${isActive ? styles.layerActive : ''} ${!layer.enabled ? styles.layerDisabled : ''}`;
            const label = `图层 ${displayIndex}${layer.enabled ? '' : '（已禁用）'}`;
            return <div key={layer.id} className={styles.layerItem} data-layer-id={layer.id}>
              <Button
                ref={isActive ? activeButtonRef : undefined}
                variant="ghost" size="icon" className={className}
                type="button"
                role="radio"
                aria-checked={isActive}
                aria-label={label}
                tabIndex={isActive ? 0 : -1}
                onClick={() => { if (!isActive) actions.activate(layer); }}
                onKeyDown={(event) => {
                  let nextIndex: number;
                  switch (event.key) {
                    case 'ArrowDown':
                    case 'ArrowRight': nextIndex = (index + 1) % layers.length; break;
                    case 'ArrowUp':
                    case 'ArrowLeft': nextIndex = (index + layers.length - 1) % layers.length; break;
                    case 'Home': nextIndex = 0; break;
                    case 'End': nextIndex = layers.length - 1; break;
                    default: return;
                  }
                  event.preventDefault();
                  if (layers[nextIndex] === activeLayer || actions.activate(layers[nextIndex])) {
                    groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIndex]?.focus({ preventScroll: true });
                  }
                }}
              >
                <span className={styles.layerIndex}>{displayIndex}</span>
              </Button>
            </div>;
          })}
        </div>
        <Button variant="neutral" size="icon" className={styles.addLayerButton} type="button" aria-label="添加图层" disabled={duplicating} onClick={() => { actions.add(); }}>+</Button>
      </div>
      {error && <InlineFeedback className={styles.layerActionError}>{error}</InlineFeedback>}
    </div>
  );
}
