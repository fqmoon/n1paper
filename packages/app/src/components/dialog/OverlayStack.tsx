// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

const DEFAULT_BASE_Z_INDEX = 1600;

type OverlayId = object;

export interface OverlayStackLayer {
  backdrop: number;
  popup: number;
}

interface OverlayStackContextValue {
  register(id: OverlayId): () => void;
  getLayer(id: OverlayId): OverlayStackLayer | null;
}

const OverlayStackContext = createContext<OverlayStackContextValue | null>(null);

export interface OverlayStackProviderProps {
  children: ReactNode;
  baseZIndex?: number;
}

/** Provides paired, app-wide z-index layers for open portal dialogs. */
export function OverlayStackProvider({ children, baseZIndex = DEFAULT_BASE_Z_INDEX }: OverlayStackProviderProps) {
  const [registered, setRegistered] = useState<readonly OverlayId[]>([]);
  const register = useCallback((id: OverlayId) => {
    setRegistered((current) => current.includes(id) ? current : [...current, id]);
    return () => setRegistered((current) => current.filter((registeredId) => registeredId !== id));
  }, []);
  const getLayer = useCallback((id: OverlayId) => {
    const index = registered.indexOf(id);
    return index === -1 ? null : {
      backdrop: baseZIndex + index * 2,
      popup: baseZIndex + index * 2 + 1,
    };
  }, [baseZIndex, registered]);
  const value = useMemo(() => ({ register, getLayer }), [getLayer, register]);

  return <OverlayStackContext.Provider value={value}>{children}</OverlayStackContext.Provider>;
}

/** Registers one dialog while it is open and releases its pair on close/unmount. */
export function useOverlayStackLayer(open: boolean): OverlayStackLayer | null {
  const context = useContext(OverlayStackContext);
  const idRef = useRef<OverlayId | null>(null);

  const register = context?.register;
  useLayoutEffect(() => {
    if (!open || !register) return undefined;
    const id = {};
    idRef.current = id;
    const release = register(id);
    return () => {
      idRef.current = null;
      release();
    };
  }, [open, register]);

  return context && idRef.current ? context.getLayer(idRef.current) : null;
}
