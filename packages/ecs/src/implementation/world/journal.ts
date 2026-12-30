// © 2026 Adobe. MIT License. See /LICENSE for details.
/**
 * Entity indexes whose archetype or references sync points changed: spawned, despawned, moved to another archetype,
 * or written a reference. Kept only while some reader, an `up` system or an index, needs it. Positions count every
 * index ever appended, so each reader keeps its own; a position before `first` lost entries, which a reader then
 * rebuilds from.
 */
export type Journal = {
    indexes: Int32Array;
    length: number;
    /** The position of `indexes[0]`. */
    first: number;
    readers: number;
    /** How many of its readers are indexes, which alone read `despawned`. */
    indexReaders: number;
    /**
     * By entity index, the position after the entry of its last despawn, or 0: an index alive again since is another
     * entity's. Kept past the entries dropped. And the newest of them.
     */
    despawned: Float64Array;
    lastDespawned: number;
};

export const createJournal = (): Journal => ({ indexes: new Int32Array(0), length: 0, first: 0, readers: 0, indexReaders: 0, despawned: new Float64Array(0), lastDespawned: 0 });

/** The position after the last entry. */
export const journalEnd = (journal: Journal): number => journal.first + journal.length;

/**
 * Appends an entity index, once some reader exists. Past `limit` entries the journal drops the older half, so a reader
 * within half of it of the end, as one current at the last sync point usually is, reads on; a reader further behind
 * rebuilds, which costs about what reading that many entries would.
 */
export const record = (journal: Journal, index: number, limit: number): void => {
    if (journal.readers === 0) return;
    if (journal.length >= Math.max(4096, limit)) {
        const kept = journal.length >> 1;
        journal.indexes.copyWithin(0, journal.length - kept, journal.length);
        journal.first += journal.length - kept;
        journal.length = kept;
    }
    if (journal.length === journal.indexes.length) {
        const grown = new Int32Array(Math.max(1024, 2 * journal.indexes.length));
        grown.set(journal.indexes);
        journal.indexes = grown;
    }
    journal.indexes[journal.length++] = index;
};

/** `record` for an entity despawned, whose index another may take. */
export const recordDespawn = (journal: Journal, index: number, limit: number): void => {
    record(journal, index, limit);
    if (journal.indexReaders === 0) return;
    if (index >= journal.despawned.length) {
        const grown = new Float64Array(Math.max(limit, index + 1, 2 * journal.despawned.length));
        grown.set(journal.despawned);
        journal.despawned = grown;
    }
    journal.despawned[index] = journal.lastDespawned = journalEnd(journal);
};
