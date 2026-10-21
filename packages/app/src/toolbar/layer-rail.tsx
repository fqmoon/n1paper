// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { CircleAlert, Link2, Unlink2 } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { Button } from '@/components/button/Button';
import { InlineFeedback } from '@/components/feedback/Feedback';
import { PopoverContent, PopoverDescription, PopoverRoot, PopoverTrigger } from '@/components/popover/Popover';

import { layerAcceptsStrokes, useLayerActions, type LayerActions } from './use-layer-actions';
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
  const tabStopRef = useRef<HTMLButtonElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const { duplicating, error } = actions;
  const layers = paper.layers.items;
  const activeLayer = paper.layers.active;
  const activeLayerIndex = layers.indexOf(activeLayer);
  const linkLabel = paper.viewLinked ? 'Link' : 'Unlink';
  // Numbers come from the complete collection, so hiding a Layer never renumbers the rest.
  const rows = layers.flatMap((layer, number) => layerAcceptsStrokes(layer) ? [{ layer, number }] : []);
  const activeVisible = rows.some((row) => row.layer === activeLayer);
  // An active Layer whose Shader ignores strokes keeps its SDK state but has no
  // radio here; the first visible Layer then holds the single Tab entry without
  // activating itself.
  const tabStopLayer = activeVisible ? activeLayer : rows[0]?.layer;
  const tabStopIndex = tabStopLayer ? layers.indexOf(tabStopLayer) : -1;

  useEffect(() => {
    if (groupRef.current?.contains(document.activeElement)) {
      tabStopRef.current?.focus({ preventScroll: true });
    }
    tabStopRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeLayer, activeLayerIndex, tabStopIndex]);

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
        {rows.length === 0
          ? <PopoverRoot>
            <PopoverTrigger
              render={<Button variant="ghost" size="icon" className={styles.emptyLayerButton} />}
              aria-label="无可绘制图层"
              openOnHover
              closeDelay={150}
            >
              <CircleAlert size={20} aria-hidden="true" />
            </PopoverTrigger>
            <PopoverContent side="left" sideOffset={12} className={styles.emptyLayerPopover} aria-label="无可绘制图层">
              <PopoverDescription>没有可以绘制的图层，建议新增图层。</PopoverDescription>
            </PopoverContent>
          </PopoverRoot>
          : <div ref={groupRef} className={styles.layerGroup} role="radiogroup" aria-label="当前图层" aria-orientation="vertical">
            {rows.map(({ layer, number: displayIndex }) => {
              const isActive = layer === activeLayer;
              const className = `${styles.layerButton} ${isActive ? styles.layerActive : ''} ${!layer.enabled ? styles.layerDisabled : ''}`;
              const label = `图层 ${displayIndex}${layer.enabled ? '' : '（已禁用）'}`;
              return <div key={layer.id} className={styles.layerItem} data-layer-id={layer.id}>
                <Button
                  ref={layer === tabStopLayer ? tabStopRef : undefined}
                  variant="ghost" size="icon" className={className}
                  type="button"
                  role="radio"
                  aria-checked={isActive}
                  aria-label={label}
                  tabIndex={layer === tabStopLayer ? 0 : -1}
                  onClick={() => { if (!isActive) actions.activate(layer); }}
                  onKeyDown={(event) => {
                    const position = rows.findIndex((row) => row.layer === layer);
                    let nextPosition: number;
                    switch (event.key) {
                      case 'ArrowDown':
                      case 'ArrowRight': nextPosition = (position + 1) % rows.length; break;
                      case 'ArrowUp':
                      case 'ArrowLeft': nextPosition = (position + rows.length - 1) % rows.length; break;
                      case 'Home': nextPosition = 0; break;
                      case 'End': nextPosition = rows.length - 1; break;
                      default: return;
                    }
                    event.preventDefault();
                    const nextLayer = rows[nextPosition].layer;
                    if (nextLayer === activeLayer || actions.activate(nextLayer)) {
                      groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextPosition]?.focus({ preventScroll: true });
                    }
                  }}
                >
                  <span className={styles.layerIndex}>{displayIndex}</span>
                </Button>
              </div>;
            })}
          </div>}
        <Button variant="neutral" size="icon" className={styles.addLayerButton} type="button" aria-label="添加图层" disabled={duplicating} onClick={() => { actions.add(); }}>+</Button>
      </div>
      {error && <InlineFeedback className={styles.layerActionError}>{error}</InlineFeedback>}
    </div>
  );
}
