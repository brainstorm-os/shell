import { useSyncExternalStore } from "react";
import {
	type FirstMediaCache,
	type FirstMediaTransport,
	createFirstMediaCache,
} from "../logic/first-media-cache";
import type { EntityRow } from "../logic/in-memory-entities";

let cache: FirstMediaCache = createFirstMediaCache(null);

/** Point the first-media covers at the host's body-doc transport (once, at
 *  boot). Without it every lookup answers "no image". */
export function installFirstMediaTransport(transport: FirstMediaTransport | null): void {
	cache = createFirstMediaCache(transport);
}

const noopSubscribe = (): (() => void) => () => {};

/** The entity's first body image URL for a "first media" cover — `null`
 *  while unresolved or when the body has none. `enabled: false` skips the
 *  load entirely (any other cover mode). */
export function useFirstMedia(entity: EntityRow, enabled: boolean): string | null {
	const current = cache;
	return useSyncExternalStore(enabled ? current.subscribe : noopSubscribe, () =>
		enabled ? (current.read(entity.id, entity.updatedAt) ?? null) : null,
	);
}

/** The first body image of `entity` without subscribing; queues the load. */
export function readFirstMedia(entity: EntityRow): string | null {
	return cache.read(entity.id, entity.updatedAt) ?? null;
}

let firstMediaVersion = 0;
const bumpVersion = (): number => {
	firstMediaVersion += 1;
	return firstMediaVersion;
};

/** A number that changes each time a first-media lookup resolves, so a
 *  consumer that reads covers outside React (`readFirstMedia`) re-reads. */
export function useFirstMediaVersion(enabled: boolean): number {
	const current = cache;
	return useSyncExternalStore(
		enabled
			? (listener) =>
					current.subscribe(() => {
						bumpVersion();
						listener();
					})
			: noopSubscribe,
		() => (enabled ? firstMediaVersion : 0),
	);
}
