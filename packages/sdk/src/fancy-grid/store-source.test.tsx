// @vitest-environment jsdom
import type { GridCtx, KeyboardConfig } from "@react-fancy-grid/core/types";
import { type KeyboardEvent as ReactKeyboardEvent, act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { openRecordOnEnter } from "./keyboard";
import { type RecordStore, createRecordStore, useRecordStore } from "./store-source";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Row = { id: string };

describe("createRecordStore", () => {
	it("hands out the latest snapshot and tells every subscriber once per change", () => {
		const first = [{ id: "a" }];
		const store = createRecordStore<Row>(first);
		const listener = vi.fn();
		const off = store.subscribe(listener);
		expect(store.getSnapshot()).toBe(first);

		const next = [{ id: "a" }, { id: "b" }];
		store.set(next);
		expect(store.getSnapshot()).toBe(next);
		expect(listener).toHaveBeenCalledTimes(1);

		store.set(next);
		expect(listener).toHaveBeenCalledTimes(1);

		off();
		store.set([]);
		expect(listener).toHaveBeenCalledTimes(1);
	});
});

describe("useRecordStore", () => {
	it("keeps one store for the component and feeds it each new records array", () => {
		const host = document.createElement("div");
		const root = createRoot(host);
		const seen: Array<Pick<RecordStore<Row>, "getSnapshot" | "subscribe">> = [];
		function Probe({ records }: { records: Row[] }) {
			seen.push(useRecordStore(records));
			return null;
		}
		const first = [{ id: "a" }];
		act(() => root.render(<Probe records={first} />));
		const store = seen[0];
		const listener = vi.fn();
		store?.subscribe(listener);

		const next = [{ id: "b" }];
		act(() => root.render(<Probe records={next} />));
		expect(seen.every((s) => s === store)).toBe(true);
		expect(store?.getSnapshot()).toBe(next);
		expect(listener).toHaveBeenCalledTimes(1);
		act(() => root.unmount());
	});
});

describe("openRecordOnEnter", () => {
	const handler = openRecordOnEnter<Row>() as NonNullable<KeyboardConfig<Row>["onKeyDown"]>;

	function press(key: string, init: { onControl?: boolean; shiftKey?: boolean } = {}) {
		const root = document.createElement("div");
		const target = init.onControl ? document.createElement("button") : root;
		const nativeEvent = new KeyboardEvent("keydown", { key, shiftKey: init.shiftKey ?? false });
		const event = {
			nativeEvent,
			target,
			currentTarget: root,
			preventDefault: vi.fn(),
		} as unknown as ReactKeyboardEvent;
		return event;
	}

	function ctxAt(recordId: string | null) {
		return {
			activeCell: recordId ? { recordId, key: "title" } : null,
			openRecord: vi.fn(),
		} as unknown as GridCtx<Row> & { openRecord: ReturnType<typeof vi.fn> };
	}

	it("opens the record under the cursor and takes the key", () => {
		const ctx = ctxAt("r1");
		const event = press("Enter");
		expect(handler(event, ctx)).toBe(true);
		expect(ctx.openRecord).toHaveBeenCalledWith("r1");
		expect(event.preventDefault).toHaveBeenCalled();
	});

	it("leaves other keys, modified Enter, and an empty cursor to the grid", () => {
		const ctx = ctxAt("r1");
		expect(handler(press("ArrowDown"), ctx)).toBe(false);
		expect(handler(press("Enter", { shiftKey: true }), ctx)).toBe(false);
		expect(handler(press("Enter"), ctxAt(null))).toBe(false);
		expect(ctx.openRecord).not.toHaveBeenCalled();
	});

	it("leaves Enter on a control inside the row to that control", () => {
		const ctx = ctxAt("r1");
		expect(handler(press("Enter", { onControl: true }), ctx)).toBe(false);
		expect(ctx.openRecord).not.toHaveBeenCalled();
	});
});
