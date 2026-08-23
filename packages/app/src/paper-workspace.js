// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import * as browserStorage from './browser-storage.js';

/**
 * @typedef {object} PaperMetadata
 * @property {string} id
 * @property {string} name
 * @property {number} createdAt
 * @property {number} updatedAt
 */

/**
 * @typedef {object} WorkspaceMetadata
 * @property {string | null} currentPaperId
 */

/**
 * @typedef {object} WorkspaceStorageAccess
 * @property {() => Promise<PaperMetadata[]>} listPaperMetadata
 * @property {(id: string) => Promise<PaperMetadata | null>} getPaperMetadata
 * @property {() => Promise<number>} countPaperMetadata
 * @property {(id: string) => Promise<ArrayBuffer | null>} getPaperData
 * @property {() => Promise<WorkspaceMetadata | null>} getWorkspaceMetadata
 * @property {(metadata: PaperMetadata) => Promise<void>} addPaperMetadata
 * @property {(metadata: PaperMetadata) => Promise<void>} putPaperMetadata
 * @property {(id: string) => Promise<void>} deletePaperMetadata
 * @property {(id: string, bytes: Uint8Array) => Promise<void>} addPaperData
 * @property {(id: string, bytes: Uint8Array) => Promise<void>} putPaperData
 * @property {(id: string) => Promise<void>} deletePaperData
 * @property {(metadata: WorkspaceMetadata) => Promise<void>} putWorkspaceMetadata
 */

/**
 * @typedef {object} PaperStorage
 * @property {<T>(operation: (storage: WorkspaceStorageAccess) => Promise<T> | T) => Promise<T>} readWorkspace
 * @property {<T>(operation: (storage: WorkspaceStorageAccess) => Promise<T> | T) => Promise<T>} writeWorkspace
 */

/** @param {PaperMetadata} left @param {PaperMetadata} right @returns {number} */
function comparePapers(left, right) {
    if (left.createdAt < right.createdAt) return -1;
    if (left.createdAt > right.createdAt) return 1;
    return left.id.localeCompare(right.id);
}

/** @param {Date | number} value @returns {string} */
function formatLocalName(value) {
    const date = value instanceof Date ? value : new Date(value);
    const part = (number) => String(number).padStart(2, '0');
    return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())} ${part(date.getHours())}:${part(date.getMinutes())}`;
}

/** Manage Paper metadata, data, and the current selection within one Workspace. */
export class PaperWorkspace {
    /** @type {PaperStorage} */
    #storage;
    /** @type {() => string} */
    #createId;
    /** @type {() => Date | number} */
    #now;
    /** @type {string | null} */
    #currentPaperId = null;

    /**
     * @param {object} [options]
     * @param {PaperStorage} [options.storage]
     * @param {() => string} [options.createId]
     * @param {() => Date | number} [options.now]
     */
    constructor({
        storage = browserStorage,
        createId = () => crypto.randomUUID(),
        now = () => new Date(),
    } = {}) {
        this.#storage = storage;
        this.#createId = createId;
        this.#now = now;
    }

    /** @returns {Promise<string | null>} */
    async initialize() {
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

    /** @returns {Promise<PaperMetadata[]>} */
    async listPapers() {
        const papers = await this.#storage.readWorkspace((storage) => storage.listPaperMetadata());
        return papers.sort(comparePapers);
    }

    /**
     * @param {Uint8Array} bytes
     * @param {{ name?: string }} [options]
     * @returns {Promise<PaperMetadata>}
     */
    async createPaper(bytes, options = {}) {
        const currentTime = this.#now();
        const timestamp = currentTime instanceof Date ? currentTime.getTime() : currentTime;
        const metadata = {
            id: this.#createId(),
            name: options.name ?? formatLocalName(currentTime),
            createdAt: timestamp,
            updatedAt: timestamp,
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

    /** @param {string} id @returns {Promise<Uint8Array>} */
    async loadPaper(id) {
        const data = await this.#storage.readWorkspace((storage) => storage.getPaperData(id));
        if (data === null) throw new Error(`Paper data not found: ${id}`);
        return new Uint8Array(data);
    }

    /** @param {string} id @param {Uint8Array} bytes @returns {Promise<PaperMetadata>} */
    async savePaper(id, bytes) {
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

    /** @param {string} id @param {string} name @returns {Promise<PaperMetadata>} */
    async renamePaper(id, name) {
        return this.#storage.writeWorkspace(async (storage) => {
            const metadata = this.#requirePaperMetadata(id, await storage.getPaperMetadata(id));
            const updated = { ...metadata, name, updatedAt: this.#timestamp() };
            await storage.putPaperMetadata(updated);
            return updated;
        });
    }

    /** @param {string} id @returns {Promise<string | null>} */
    async deletePaper(id) {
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

    /** @returns {string | null} */
    getCurrentPaperId() {
        return this.#currentPaperId;
    }

    /** @param {string | null} id @returns {Promise<void>} */
    async setCurrentPaper(id) {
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

    /** @returns {number} */
    #timestamp() {
        const value = this.#now();
        return value instanceof Date ? value.getTime() : value;
    }

    /** @param {string} id @param {PaperMetadata | null} metadata @returns {PaperMetadata} */
    #requirePaperMetadata(id, metadata) {
        if (metadata === null) {
            throw new Error(`Paper not found: ${id}`);
        }
        return metadata;
    }
}
