// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { CircleAlert, Link, Unlink } from 'lucide-react';

import { Button } from '@/components/button/Button';
import { InlineFeedback } from '@/components/feedback/Feedback';
import { SelectionGroup, SelectionGroupItem } from '@/components/selection-group/SelectionGroup';
import { PopoverContent, PopoverDescription, PopoverRoot, PopoverTrigger } from '@/components/popover/Popover';
import { t } from '@/i18n/i18n';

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
  const { duplicating, error } = actions;
  const layers = paper.layers.items;
  const activeLayer = paper.layers.active;
  const linkLabel = t(paper.viewLinked ? 'layer.link' : 'layer.unlink');
  // Numbers come from the complete collection, so hiding a Layer never renumbers the rest.
  const rows = layers.flatMap((layer, number) => layerAcceptsStrokes(layer) ? [{ layer, number }] : []);

  return (
    <div className={docked ? `${styles.layerRail} ${styles.layerRailDocked}` : styles.layerRail} role="group" aria-label={t('layer.rail.label')}>
      <Button
        variant="neutral" size="icon" className={styles.layerLinkButton}
        type="button"
        aria-label={linkLabel}
        aria-pressed={paper.viewLinked}
        title={linkLabel}
        onClick={() => actions.toggleLinked()}
      >
        {paper.viewLinked
          ? <Link size={20} strokeWidth={2.25} aria-hidden="true" />
          : <Unlink size={20} strokeWidth={2.25} aria-hidden="true" />}
      </Button>
      <div className={styles.layerDivider} aria-hidden="true" />
      {rows.length === 0
        ? <PopoverRoot>
          <PopoverTrigger
            render={<Button variant="ghost" size="icon" className={styles.emptyLayerButton} />}
            aria-label={t('layer.rail.empty')}
            openOnHover
            closeDelay={150}
          >
            <CircleAlert size={20} aria-hidden="true" />
          </PopoverTrigger>
          <PopoverContent side="left" sideOffset={12} className={styles.emptyLayerPopover} aria-label={t('layer.rail.empty')}>
            <PopoverDescription>{t('layer.rail.emptyDescription')}</PopoverDescription>
          </PopoverContent>
        </PopoverRoot>
        : <SelectionGroup
          className={styles.layerGroup}
          aria-label={t('layer.rail.activeGroup')}
          orientation="vertical"
          value={activeLayer.id}
          onValueChange={(id) => {
            const layer = rows.find((row) => row.layer.id === id)?.layer;
            return layer ? actions.activate(layer) : false;
          }}
        >
          {rows.map(({ layer, number: displayIndex }) => {
            const isActive = layer === activeLayer;
            const className = `${styles.layerButton} ${isActive ? styles.layerActive : ''} ${!layer.enabled ? styles.layerDisabled : ''}`;
            const label = layer.enabled ? t('layer.label', displayIndex) : t('layer.labelDisabled', displayIndex);
            return <div key={layer.id} className={styles.layerItem} data-layer-id={layer.id}>
              <SelectionGroupItem
                value={layer.id}
                size="icon" className={className}
                aria-label={label}
              >
                <span className={styles.layerIndex}>{displayIndex}</span>
              </SelectionGroupItem>
            </div>;
          })}
        </SelectionGroup>}
      <div className={styles.layerDivider} aria-hidden="true" />
      <Button variant="neutral" size="icon" className={styles.addLayerButton} type="button" aria-label={t('layer.add')} disabled={duplicating} onClick={() => { actions.add(); }}>+</Button>
      {error && <InlineFeedback className={styles.layerActionError}>{error}</InlineFeedback>}
    </div>
  );
}
