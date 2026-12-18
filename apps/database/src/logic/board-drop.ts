import { isEntityLocked } from "@brainstorm-os/sdk/entity-lock";
import type { EntityRow } from "./in-memory-entities";

/**
 * The ids an object drop onto a board column may re-group. Every card carries
 * a cross-app drag grip, so a drop can come from this same board: a locked
 * local record must keep its group, the same as a native card move refuses
 * it. A foreign id is not in `local`; its write goes through the
 * capability-gated entities service, which this app cannot see the lock of.
 */
export function lockedDropFilter(
	ids: readonly string[],
	local: readonly EntityRow[],
): { writable: string[]; lockedSkipped: number } {
	const byId = new Map(local.map((row) => [row.id, row]));
	const writable: string[] = [];
	let lockedSkipped = 0;
	for (const id of ids) {
		const row = byId.get(id);
		if (row && isEntityLocked(row)) lockedSkipped += 1;
		else writable.push(id);
	}
	return { writable, lockedSkipped };
}
