import { lockTogglePatch } from "@brainstorm-os/sdk/entity-lock";
import { describe, expect, it } from "vitest";
import { lockedDropFilter } from "./board-drop";
import type { EntityRow } from "./in-memory-entities";

function row(id: string, locked = false): EntityRow {
	return {
		id,
		type: "io.brainstorm.note/Note/v1",
		properties: { name: id, ...(locked ? lockTogglePatch(false) : {}) },
		createdAt: 0,
		updatedAt: 0,
		deletedAt: null,
	};
}

describe("lockedDropFilter", () => {
	const local = [row("open"), row("held", true), row("also-open")];

	it("refuses a locked local record dragged by its grip onto another column", () => {
		const { writable, lockedSkipped } = lockedDropFilter(["held"], local);
		expect(writable).toEqual([]);
		expect(lockedSkipped).toBe(1);
	});

	it("drops only the locked records of a multi-record drag, keeping drag order", () => {
		const { writable, lockedSkipped } = lockedDropFilter(["also-open", "held", "open"], local);
		expect(writable).toEqual(["also-open", "open"]);
		expect(lockedSkipped).toBe(1);
	});

	it("passes a foreign object through to the capability-gated entities service", () => {
		const { writable, lockedSkipped } = lockedDropFilter(["from-another-app"], local);
		expect(writable).toEqual(["from-another-app"]);
		expect(lockedSkipped).toBe(0);
	});
});
