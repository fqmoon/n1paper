// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Info, Keyboard, Sparkles } from 'lucide-react';
import { useRef } from 'react';

import { Button } from '@/components/button/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/menu/DropdownMenu';

/**
 * The trigger name. The visible wordmark names the app, so the name adds what
 * the press does; an icon alone could not say "opens a menu".
 */
export const INFO_MENU_LABEL = '-1paper 信息菜单';

export interface AppMenuProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  onOpenReleaseNotes(origin?: HTMLElement | null): void;
  onOpenInputGuide(origin?: HTMLElement | null): void;
}

/**
 * The App-level information menu. Its trigger is the Sidebar header's wordmark
 * together with its icon: the name, the icon and the space between them are one
 * press target, so the wordmark has to be pressed as a whole.
 *
 * The trigger position is the point: its entries describe this build, not the
 * Paper in front of you, and the build's own name is what they hang off.
 *
 * It holds information only — what this build changed and what keys it answers
 * to. Import, export, clearing and other commands belong to the surface that
 * owns their objects; the moment a generic entry lands here it stops being an
 * information menu and becomes the drawer everything gets swept into.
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
export function AppMenu({ open, onOpenChange, onOpenReleaseNotes, onOpenInputGuide }: AppMenuProps) {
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
      aria-label={INFO_MENU_LABEL}
      render={<Button type="button" variant="ghost" className="sidebar-header-menu" />}
    >
      <span className="sidebar-header-wordmark">-1paper</span>
      <Info aria-hidden="true" />
    </DropdownMenuTrigger>
    <DropdownMenuContent side="bottom" align="start" aria-label="信息">
      <DropdownMenuItem onClick={() => choose(onOpenReleaseNotes)}>
        <Sparkles aria-hidden="true" />
        版本说明
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => choose(onOpenInputGuide)}>
        <Keyboard aria-hidden="true" />
        操作说明
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
