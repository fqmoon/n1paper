// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useState } from 'react';

export interface SafeAreaCollisionPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type CollisionPaddingInput = number | Partial<SafeAreaCollisionPadding>;

function readInset(styles: CSSStyleDeclaration, name: string): number {
  const value = Number.parseFloat(styles.getPropertyValue(name));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function readSafeAreaInsets(): SafeAreaCollisionPadding {
  if (typeof document === 'undefined') return { top: 0, right: 0, bottom: 0, left: 0 };
  const styles = getComputedStyle(document.documentElement);
  return {
    top: readInset(styles, '--safe-area-top'),
    right: readInset(styles, '--safe-area-right'),
    bottom: readInset(styles, '--safe-area-bottom'),
    left: readInset(styles, '--safe-area-left'),
  };
}

function collisionPaddingFor(insets: SafeAreaCollisionPadding, minimum: number): SafeAreaCollisionPadding {
  return {
    top: Math.max(minimum, insets.top),
    right: Math.max(minimum, insets.right),
    bottom: Math.max(minimum, insets.bottom),
    left: Math.max(minimum, insets.left),
  };
}

/**
 * Combines a caller's spacing with the safe insets: whichever asks for more
 * room on each side wins, so an explicit collisionPadding cannot move a popup
 * back under the notch.
 */
export function mergeCollisionPadding(
  requested: CollisionPaddingInput | undefined,
  safeArea: SafeAreaCollisionPadding,
): SafeAreaCollisionPadding {
  if (requested == null) return safeArea;
  if (typeof requested === 'number') {
    return {
      top: Math.max(safeArea.top, requested),
      right: Math.max(safeArea.right, requested),
      bottom: Math.max(safeArea.bottom, requested),
      left: Math.max(safeArea.left, requested),
    };
  }
  return {
    top: Math.max(safeArea.top, requested.top ?? 0),
    right: Math.max(safeArea.right, requested.right ?? 0),
    bottom: Math.max(safeArea.bottom, requested.bottom ?? 0),
    left: Math.max(safeArea.left, requested.left ?? 0),
  };
}

/** Keeps positioned popups and menus out of the system safe area. */
export function useSafeAreaCollisionPadding(minimum = 5): SafeAreaCollisionPadding {
  const [padding, setPadding] = useState(() => collisionPaddingFor(readSafeAreaInsets(), minimum));

  useEffect(() => {
    const update = () => {
      const next = collisionPaddingFor(readSafeAreaInsets(), minimum);
      setPadding((current) => (
        current.top === next.top
        && current.right === next.right
        && current.bottom === next.bottom
        && current.left === next.left
          ? current
          : next
      ));
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, [minimum]);

  return padding;
}
