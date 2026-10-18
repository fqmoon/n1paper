// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Link2, Unlink2 } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { InlineFeedback } from '@/components/feedback/Feedback';
import { PopoverTrigger } from '@/components/popover/Popover';

import { LayerMenu } from './layer-menu';
import { useLayerActions, type LayerActions } from './use-layer-actions';
import styles from './toolbar.module.css';

import type { LayerStripPaper } from './contracts';

export interface LayerStripProps {
  paper: LayerStripPaper;
  popoverOpen: boolean;
  onPopoverOpenChange(open: boolean): void;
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

function LayerRailView({ paper, popoverOpen, onPopoverOpenChange, docked = false, actions }: LayerStripProps & { actions: LayerActions }) {
  const activeButtonRef = useRef<HTMLButtonElement>(null);
  const { duplicating, error } = actions;
  const layers = paper.layers.items;
  const activeLayer = paper.layers.active;
  const activeLayerIndex = layers.indexOf(activeLayer);
  const triggerId = `layer-popover-trigger-${activeLayer.id}`;
  const linkLabel = paper.viewLinked ? 'Link' : 'Unlink';

  useEffect(() => {
    activeButtonRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeLayer, activeLayerIndex]);

  return <LayerMenu
    actions={actions}
    target={activeLayer}
    open={popoverOpen}
    triggerId={triggerId}
    triggerRef={activeButtonRef}
    onOpenChange={onPopoverOpenChange}
  >
    <div className={docked ? `${styles.layerRail} ${styles.layerRailDocked}` : styles.layerRail} role="group" aria-label="图层列表">
      <button
        className={styles.layerLinkButton}
        type="button"
        aria-label={linkLabel}
        aria-pressed={paper.viewLinked}
        title={linkLabel}
        onClick={() => actions.toggleLinked()}
      >
        {paper.viewLinked
          ? <Link2 size={20} strokeWidth={2.25} aria-hidden="true" />
          : <Unlink2 size={20} strokeWidth={2.25} aria-hidden="true" />}
      </button>
      <div className={styles.layerLinkDivider} aria-hidden="true" />
      <div className={styles.layerScrollArea}>
        {layers.map((layer, index) => {
          const displayIndex = index + 1;
          const isActive = layer === activeLayer;
          const className = `${styles.layerButton} ${isActive ? styles.layerActive : ''} ${!layer.enabled ? styles.layerDisabled : ''}`;
          const label = `图层 ${displayIndex}${layer.enabled ? '' : '（已禁用）'}`;
          return <div key={layer.id} className={styles.layerItem} data-layer-id={layer.id}>
            <PopoverTrigger
              id={`layer-popover-trigger-${layer.id}`}
              ref={isActive ? activeButtonRef : undefined}
              className={className}
              type="button"
              aria-pressed={isActive}
              aria-label={label}
              onClick={(event) => {
                if (isActive) return;
                event.preventBaseUIHandler();
                if (actions.activate(layer)) onPopoverOpenChange(false);
              }}
            >
              <span className={styles.layerIndex}>{displayIndex}</span>
            </PopoverTrigger>
          </div>;
        })}
        <button className={styles.addLayerButton} type="button" aria-label="添加图层" disabled={duplicating} onClick={() => {
          if (actions.add()) onPopoverOpenChange(false);
        }}>+</button>
      </div>
      {error && !popoverOpen && <InlineFeedback className={styles.layerActionError}>{error}</InlineFeedback>}
    </div>
  </LayerMenu>;
}
