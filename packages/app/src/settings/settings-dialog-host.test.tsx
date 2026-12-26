// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import '../style.css';
import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import { OverlayStackProvider } from '@/components/overlay/OverlayStack';
import { initLocale, t } from '@/i18n/i18n';
import { SettingsDialogHost, type SettingsDialogController } from './settings-dialog-host';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
    vi.restoreAllMocks();
    initLocale(null, ['zh-CN']);
});

function stubStorage(persisted: boolean, usage: number): void {
    vi.spyOn(navigator, 'storage', 'get').mockReturnValue({
        persist: async () => persisted,
        persisted: async () => persisted,
        estimate: async () => ({ usage }),
    } as Partial<StorageManager> as StorageManager);
}

function renderHost(dialog: React.RefObject<SettingsDialogController | null>) {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<OverlayStackProvider>
        <SettingsDialogHost
            ref={dialog}
            value="30" onValueChange={vi.fn()}
            renderResolution="auto" onRenderResolutionChange={vi.fn()}
            positionSmoothingStrength={20} onPositionSmoothingStrengthChange={vi.fn()}
            speedSmoothingStrength={20} onSpeedSmoothingStrengthChange={vi.fn()}
            fingerDrawingEnabled onFingerDrawingEnabledChange={vi.fn()}
            holdToEraseEnabled onHoldToEraseEnabledChange={vi.fn()}
            devicePixelRatio={2} onExportDiagnostics={() => {}}
            locale="zh-CN" onLocaleChange={() => Promise.resolve()}
        />
    </OverlayStackProvider>));
    return () => {
        act(() => root.unmount());
        container.remove();
    };
}

test('每次打开设置都按浏览器当前状态重读存储读数', async () => {
    initLocale(null, ['zh-CN']);
    const dialog = createRef<SettingsDialogController>();
    const cleanup = renderHost(dialog);
    const persistence = () => document.querySelector('[data-slot="storage-persistence"]')?.textContent;
    const usage = () => document.querySelector('[data-slot="storage-usage"]')?.textContent;
    try {
        stubStorage(true, 3072);
        act(() => dialog.current!.open());
        await vi.waitFor(() => expect(persistence()).toBe(t('setting.storagePersistence.granted')));
        expect(usage()).toBe('3 KB');

        // The browser grant is revoked outside the App: the next open must not keep showing the old answer.
        stubStorage(false, 4 * 1024 * 1024);
        act(() => dialog.current!.open());
        await vi.waitFor(() => expect(persistence()).toBe(t('setting.storagePersistence.denied')));
        expect(usage()).toBe('4 MB');
    } finally {
        cleanup();
    }
});

test('点击授予会发起申请并把读数刷新为新结果', async () => {
    initLocale(null, ['zh-CN']);
    const dialog = createRef<SettingsDialogController>();
    const cleanup = renderHost(dialog);
    let granted = false;
    let persistCalls = 0;
    vi.spyOn(navigator, 'storage', 'get').mockReturnValue({
        persisted: async () => granted,
        persist: async () => {
            persistCalls += 1;
            granted = true;
            return true;
        },
        estimate: async () => ({ usage: 1024 }),
    } as Partial<StorageManager> as StorageManager);
    try {
        act(() => dialog.current!.open());
        const persistence = () => document.querySelector('[data-slot="storage-persistence"]')?.textContent;
        await vi.waitFor(() => expect(persistence()).toBe(t('setting.storagePersistence.denied')));
        const grant = document.querySelector<HTMLButtonElement>('#storage-persistence-grant')!;
        expect(grant.disabled).toBe(false);

        act(() => grant.click());
        await vi.waitFor(() => expect(persistence()).toBe(t('setting.storagePersistence.granted')));
        expect(persistCalls).toBe(1);
        expect(grant.disabled).toBe(true);
        const section = document.querySelector('#settings-storage-heading')!.parentElement!;
        await vi.waitFor(() => expect(section.querySelector('.ui-status')?.textContent).toBe(t('setting.storagePersistence.grantedFeedback')));
    } finally {
        cleanup();
    }
});

test('较早发起的读数晚到时不会覆盖更新的读数', async () => {
    initLocale(null, ['zh-CN']);
    const dialog = createRef<SettingsDialogController>();
    const cleanup = renderHost(dialog);
    const resolvers: Array<(granted: boolean) => void> = [];
    vi.spyOn(navigator, 'storage', 'get').mockReturnValue({
        persisted: () => new Promise<boolean>((resolve) => { resolvers.push(resolve); }),
        persist: async () => false,
        estimate: async () => ({ usage: 0 }),
    } as Partial<StorageManager> as StorageManager);
    const persistence = () => document.querySelector('[data-slot="storage-persistence"]')?.textContent;
    try {
        act(() => dialog.current!.open());
        act(() => dialog.current!.open());
        await vi.waitFor(() => expect(resolvers).toHaveLength(2));

        await act(async () => { resolvers[1](true); });
        await vi.waitFor(() => expect(persistence()).toBe(t('setting.storagePersistence.granted')));

        // The abandoned first read finishes later; it belongs to an older open and must be ignored.
        await act(async () => { resolvers[0](false); });
        expect(persistence()).toBe(t('setting.storagePersistence.granted'));
    } finally {
        cleanup();
    }
});
