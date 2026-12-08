// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Settings, Settings2, Sparkles } from 'lucide-react';
import { useRef } from 'react';

import { Button } from '@/components/button/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/menu/DropdownMenu';

/** The trigger name: the icon shows sliders, so the name must say "menu". */
export const APP_MENU_LABEL = '打开应用菜单';

export interface AppMenuProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  onOpenSettings(origin?: HTMLElement | null): void;
  onOpenReleaseNotes(origin?: HTMLElement | null): void;
}

/**
 * The App-level exit in the Sidebar footer. The trigger borrows the settings
 * idiom (the mixed gear-and-sliders glyph) because this position is mainly where
 * settings live, so settings stays the first, direct entry; the menu is what
 * makes room for the rest later.
 *
 * Open state belongs to the Sidebar: it owns the close paths (Canvas press,
 * Sidebar close, the layout hiding the Sidebar) and must be able to dismiss the
 * portalled popup with them.
 *
 * The menu is explicitly non-modal. Base UI's default would cover the viewport
 * with a backdrop, so the press that should dismiss the Sidebar would land on
 * that backdrop instead of the Canvas and dismiss only the menu — one tap would
 * silently do less than the Sidebar's own contract says.
 */
export function AppMenu({ open, onOpenChange, onOpenSettings, onOpenReleaseNotes }: AppMenuProps) {
  // A menu item cannot open a dialog without naming where focus came from: the
  // dialog records what was focused when it opened, so the trigger is focused
  // first, inside the same press. The action then runs immediately — an earlier
  // version deferred it until the menu's exit transition completed, and that
  // wedged the menu whenever presses arrived faster than the transition: the
  // completion callback never lined up, so the item silently did nothing.
  const trigger = useRef<HTMLButtonElement | null>(null);
  const choose = (action: (origin?: HTMLElement | null) => void) => {
    trigger.current?.focus({ preventScroll: true });
    onOpenChange(false);
    action(trigger.current);
  };

  return <DropdownMenu
    open={open}
    modal={false}
    onOpenChange={onOpenChange}
  >
    <DropdownMenuTrigger
      ref={trigger}
      aria-label={APP_MENU_LABEL}
      render={<Button type="button" variant="ghost" size="icon" />}
    >
      <Settings2 aria-hidden="true" />
    </DropdownMenuTrigger>
    <DropdownMenuContent side="top" align="end" aria-label="应用菜单">
      <DropdownMenuItem onClick={() => choose(onOpenSettings)}>
        <Settings aria-hidden="true" />
        设置
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => choose(onOpenReleaseNotes)}>
        <Sparkles aria-hidden="true" />
        版本说明
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
