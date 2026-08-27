// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import * as browserStorage from '../storage/browser-storage';
import type { PaperMetadata, PaperStorage } from '../storage/browser-storage';

function getPaperSortAt(paper: PaperMetadata): number {
    return paper.sortAt ?? paper.createdAt;
}

function comparePapers(left: PaperMetadata, right: PaperMetadata): number {
    if (getPaperSortAt(left) > getPaperSortAt(right)) return -1;
    if (getPaperSortAt(left) < getPaperSortAt(right)) return 1;
    return right.id.localeCompare(left.id);
}

function formatLocalName(value: Date | number): string {
    const date = value instanceof Date ? value : new Date(value);
    const part = (number: number) => String(number).padStart(2, '0');
    return `${date.getFullYear()}${part(date.getMonth() + 1)}${part(date.getDate())}_${part(date.getHours())}${part(date.getMinutes())}`;
}

/** Manage Paper metadata, data, and the current selection within one Workspace. */
export class PaperWorkspace {
    readonly #storage: PaperStorage;
    readonly #createId: () => string;
    readonly #now: () => Date | number;
    #currentPaperId: string | null = null;

    constructor({
        storage = browserStorage,
        createId = () => crypto.randomUUID(),
        now = () => new Date(),
    }: {
        storage?: PaperStorage;
        createId?: () => string;
        now?: () => Date | number;
    } = {}) {
        this.#storage = storage;
        this.#createId = createId;
        this.#now = now;
    }

    async initialize(): Promise<string | null> {
        const [metadata, papers] = await this.#storage.readWorkspace((storage) => Promise.all([
            storage.getWorkspaceMetadata(),
            storage.listPaperMetadata(),
        ]));
        papers.sort(comparePapers);
        const currentPaperId = metadata?.currentPaperId ?? null;
        if (papers.length === 0) {
            if (currentPaperId !== null) throw new Error(`Current Paper not found: ${currentPaperId}`);
        } else if (currentPaperId === null || !papers.some((paper) => paper.id === currentPaperId)) {
            throw new Error('Non-empty Workspace must have a valid current Paper');
        }
        this.#currentPaperId = currentPaperId;
        return this.#currentPaperId;
    }

    async listPapers(): Promise<PaperMetadata[]> {
        const papers = await this.#storage.readWorkspace((storage) => storage.listPaperMetadata());
        return papers.sort(comparePapers);
    }

    async createPaper(bytes: Uint8Array, options: { name?: string } = {}): Promise<PaperMetadata> {
        const currentTime = this.#now();
        const timestamp = currentTime instanceof Date ? currentTime.getTime() : currentTime;
        const metadata = {
            id: this.#createId(),
            name: options.name ?? formatLocalName(currentTime),
            createdAt: timestamp,
            updatedAt: timestamp,
            sortAt: timestamp,
        };
        const workspaceMetadata = { currentPaperId: metadata.id };

        await this.#storage.writeWorkspace((storage) => Promise.all([
            storage.addPaperMetadata(metadata),
            storage.addPaperData(metadata.id, bytes),
            storage.putWorkspaceMetadata(workspaceMetadata),
        ]));
        this.#currentPaperId = metadata.id;
        return metadata;
    }

    async loadPaper(id: string): Promise<Uint8Array> {
        const data = await this.#storage.readWorkspace((storage) => storage.getPaperData(id));
        if (data === null) throw new Error(`Paper data not found: ${id}`);
        return new Uint8Array(data);
    }

    async savePaper(id: string, bytes: Uint8Array): Promise<PaperMetadata> {
        return this.#storage.writeWorkspace(async (storage) => {
            const metadata = this.#requirePaperMetadata(id, await storage.getPaperMetadata(id));
            const updated = { ...metadata, updatedAt: this.#timestamp() };
            await Promise.all([
                storage.putPaperMetadata(updated),
                storage.putPaperData(id, bytes),
            ]);
            return updated;
        });
    }

    async renamePaper(id: string, name: string): Promise<PaperMetadata> {
        return this.#storage.writeWorkspace(async (storage) => {
            const metadata = this.#requirePaperMetadata(id, await storage.getPaperMetadata(id));
            const updated = { ...metadata, name, updatedAt: this.#timestamp() };
            await storage.putPaperMetadata(updated);
            return updated;
        });
    }

    async movePaperToTop(id: string): Promise<PaperMetadata> {
        return this.#storage.writeWorkspace(async (storage) => {
            const metadata = this.#requirePaperMetadata(id, await storage.getPaperMetadata(id));
            const updated = { ...metadata, sortAt: this.#timestamp() };
            await storage.putPaperMetadata(updated);
            return updated;
        });
    }

    async deletePaper(id: string): Promise<string | null> {
        const currentPaperId = await this.#storage.writeWorkspace(async (storage) => {
            const papersPromise = storage.listPaperMetadata();
            const workspacePromise = storage.getWorkspaceMetadata();
            const [papers, workspaceMetadata] = await Promise.all([papersPromise, workspacePromise]);
            papers.sort(comparePapers);
            const index = papers.findIndex((paper) => paper.id === id);
            if (index === -1) throw new Error(`Paper not found: ${id}`);

            let nextPaperId = workspaceMetadata?.currentPaperId ?? null;
            if (id === nextPaperId) {
                nextPaperId = papers[index + 1]?.id ?? papers[index - 1]?.id ?? null;
            }
            await Promise.all([
                storage.deletePaperMetadata(id),
                storage.deletePaperData(id),
                storage.putWorkspaceMetadata({ currentPaperId: nextPaperId }),
            ]);
            return nextPaperId;
        });
        this.#currentPaperId = currentPaperId;
        return currentPaperId;
    }

    async clear(): Promise<void> {
        await this.#storage.writeWorkspace(async (storage) => {
            const papers = await storage.listPaperMetadata();
            await Promise.all([
                ...papers.flatMap((paper) => [
                    storage.deletePaperMetadata(paper.id),
                    storage.deletePaperData(paper.id),
                ]),
                storage.putWorkspaceMetadata({ currentPaperId: null }),
            ]);
        });
        this.#currentPaperId = null;
    }

    getCurrentPaperId(): string | null {
        return this.#currentPaperId;
    }

    async setCurrentPaper(id: string | null): Promise<void> {
        await this.#storage.writeWorkspace(async (storage) => {
            if (id === null) {
                if (await storage.countPaperMetadata() !== 0) {
                    throw new Error('A non-empty Workspace must have a current Paper');
                }
            } else {
                this.#requirePaperMetadata(id, await storage.getPaperMetadata(id));
            }
            await storage.putWorkspaceMetadata({ currentPaperId: id });
        });
        this.#currentPaperId = id;
    }

    #timestamp(): number {
        const value = this.#now();
        return value instanceof Date ? value.getTime() : value;
    }

    #requirePaperMetadata(id: string, metadata: PaperMetadata | null): PaperMetadata {
        if (metadata === null) {
            throw new Error(`Paper not found: ${id}`);
        }
        return metadata;
    }
}
