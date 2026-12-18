/**
 * The grid's `SourceKind.Store` contract over records React already holds:
 * an app's live `useVaultEntities` / `useLiveEntities` projection. The grid
 * redraws when the projection does, and never keeps a copy of its own.
 */

import type { StoreSource } from "@react-fancy-grid/core/types";
import { useLayoutEffect, useState } from "react";

export type RecordStore<TRecord> = Pick<StoreSource<TRecord>, "getSnapshot" | "subscribe"> & {
	/** Hand over the next snapshot and tell every subscriber. */
	set: (records: TRecord[]) => void;
};

export function createRecordStore<TRecord>(initial: TRecord[]): RecordStore<TRecord> {
	let snapshot = initial;
	const listeners = new Set<() => void>();
	return {
		getSnapshot: () => snapshot,
		subscribe: (onChange) => {
			listeners.add(onChange);
			return () => {
				listeners.delete(onChange);
			};
		},
		set: (records) => {
			if (records === snapshot) return;
			snapshot = records;
			for (const listener of [...listeners]) listener();
		},
	};
}

/**
 * Spread into a `SourceKind.Store` source. The returned object is stable for
 * the component's lifetime; a new `records` array becomes the next snapshot.
 */
export function useRecordStore<TRecord>(
	records: TRecord[],
): Pick<StoreSource<TRecord>, "getSnapshot" | "subscribe"> {
	const [store] = useState(() => createRecordStore(records));
	useLayoutEffect(() => store.set(records), [store, records]);
	return store;
}
