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

import { ExternalLinkMark } from '@/components/external-link/ExternalLinkMark';
import { t } from '@/i18n/i18n';

import { GitHubMark, GITHUB_REPOSITORY_URL } from './github-mark';

/**
 * The trigger name. The visible wordmark names the app, so the name adds what
 * the press does; an icon alone could not say "opens a menu".
 *
 * It names the level the menu belongs to, not what it happens to hold. Keeping
 * that boundary out of the name is deliberate: a name that describes the contents
 * invites any content to claim it. Read the component comment before adding an
 * entry.
 *
 * Reading it happens in the render body rather than in a top-level constant: a
 * constant is evaluated once, before the language of this page load is known.
 * Tests and callers find the trigger by its class, never by this name.
 */

export interface AppMenuProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  onOpenReleaseNotes(origin?: HTMLElement | null): void;
  onOpenInputGuide(origin?: HTMLElement | null): void;
}

/**
 * The App-level menu. Its trigger is the Sidebar header's wordmark together with
 * its icon: the name, the icon and the space between them are one press target,
 * so the wordmark has to be pressed as a whole.
 *
 * It is app-level in name and about-the-build in content. The name is the wider
 * of the two on purpose, so the boundary has to be argued here rather than
 * assumed: 版本说明 and 操作说明 describe this build the way its version number
 * does, and the repository is where that build comes from. Import, export,
 * clearing, settings and anything else that acts on the reader's objects belong
 * to the surface that owns those objects.
 *
 * The repository entry is a link, not an action: it leaves the app in a new tab,
 * so it renders as an anchor and takes no part in the origin contract below.
 *
 * The trigger position is the point: its entries describe this build, not the
 * Paper in front of you, and the build's own name is what they hang off.
 *
 * The icon is `Info` and nothing else says so: neither the name, nor the comments,
 * nor the copy. It is a drawing, not a description of the contents — do not let it
 * pull the wording back into "信息".
 *
 * Open state belongs to the Sidebar: it owns the close paths (Canvas press,
 * Sidebar close, the layout hiding the Sidebar) and must be able to dismiss the
 * portalled popup with them.
 *
 * The menu keeps the primitive's default, the same way every other menu in the
 * app does: the layer it puts over the viewport catches the press that would
 * otherwise reach the Canvas. One press therefore closes the menu and nothing
 * else — it neither draws nor collapses the Sidebar. Dismissing the Sidebar is
 * left to a press of its own, or to its own close control.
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
    onOpenChange={onOpenChange}
  >
    <DropdownMenuTrigger
      ref={trigger}
      aria-label={t('appMenu.label')}
      render={<Button type="button" variant="ghost" className="sidebar-header-menu" />}
    >
      <span className="sidebar-header-wordmark">-1paper</span>
      <Info aria-hidden="true" />
    </DropdownMenuTrigger>
    <DropdownMenuContent side="bottom" align="start" aria-label={t('appMenu.content')}>
      <DropdownMenuItem onClick={() => choose(onOpenReleaseNotes)}>
        <Sparkles aria-hidden="true" />
        {t('appMenu.releaseNotes')}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => choose(onOpenInputGuide)}>
        <Keyboard aria-hidden="true" />
        {t('appMenu.inputGuide')}
      </DropdownMenuItem>
      <DropdownMenuItem
        render={<a
          href={GITHUB_REPOSITORY_URL}
          target="_blank"
          rel="noreferrer"
          /* 地址 rather than 仓库: this entry is the only one that leaves the app,
             and saying it is an address tells the reader that before the press,
             not after. A reader who cannot see the mark gets the site in full
             from the name, which is why it is not just 项目地址. */
          aria-label={t('appMenu.repositoryLabel')}
        />}
      >
        <GitHubMark />
        {t('appMenu.repositoryEntry')}
        <ExternalLinkMark />
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
