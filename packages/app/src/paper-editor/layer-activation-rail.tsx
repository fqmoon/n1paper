// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Button } from '@/components/button/Button';
import { t } from '@/i18n/i18n';

import styles from './layer-activation-rail.module.css';

interface LayerActivationRailProps {
  label: string;
  active: boolean;
  disabled: boolean;
  onActivate: () => void;
}

export function LayerActivationRail({ label, active, disabled, onActivate }: LayerActivationRailProps) {
  return <Button
    variant="indicator"
    size="stretch"
    className={`layer-section-rail ${styles.rail}`}
    type="button"
    aria-label={t('layer.activate', label)}
    aria-pressed={active}
    disabled={disabled}
    title={active ? t('layer.current', label) : t('layer.activate', label)}
    onClick={onActivate}
  >
    <span className={`layer-section-indicator ${styles.indicator}`} data-slot="button-indicator" aria-hidden="true" />
  </Button>;
}
