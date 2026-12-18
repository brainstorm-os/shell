// @vitest-environment happy-dom
/**
 * KBN-S-bin on the Grid-2 table — the Bin's keyboard contract over the
 * fancy-grid composite grid. Focus lands on the grid once items load and
 * `aria-activedescendant` tracks the active cell; ↑/↓ move it, Enter restores
 * the active row (`shell/bin.restore`), Delete/Backspace purge it after the
 * confirm (`shell/bin.purge*`), Escape closes. The per-row Restore/Purge
 * buttons sit in the pinned end column at tabindex -1, not as Tab stops.
 */

import "../test-support/data-grid-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BIN_ITEMS, type BinHarness, mountBin } from "../test-support/bin-harness";

const confirmMock = vi.hoisted(() => vi.fn(() => Promise.resolve(true)));
vi.mock("../ui/confirm", () => ({
	confirm: confirmMock,
	ConfirmVariant: { Destructive: "destructive" },
}));

describe("Bin — KBN-S-bin keyboard on the grid", () => {
	let bin: BinHarness;

	beforeEach(async () => {
		confirmMock.mockClear();
		bin = await mountBin();
	});

	afterEach(() => bin.unmount());

	const activeRow = () => {
		const id = bin.grid()?.getAttribute("aria-activedescendant") ?? "";
		return id ? (document.getElementById(id)?.closest('[role="row"]') as HTMLElement | null) : null;
	};
	const activeTitle = () => activeRow()?.querySelector(".bin__row-title")?.textContent ?? null;

	it("is a labelled, multiselectable grid with a row per deleted object", () => {
		expect(bin.grid()?.getAttribute("aria-label")).toBe("Bin");
		expect(bin.grid()?.getAttribute("aria-multiselectable")).toBe("true");
		expect(bin.grid()?.tabIndex).toBe(0);
		expect(bin.rows().map((r) => r.querySelector(".bin__row-title")?.textContent)).toEqual(
			BIN_ITEMS.map((i) => i.title),
		);
	});

	it("focuses the grid on open, after the items load", () => {
		expect(document.activeElement).toBe(bin.grid());
		expect(bin.host.querySelector(".bin__panel")?.contains(document.activeElement)).toBe(true);
	});

	it("ArrowDown / ArrowUp move the active row", async () => {
		await bin.press(bin.grid(), "ArrowDown");
		expect(activeTitle()).toBe("Alpha");
		await bin.press(bin.grid(), "ArrowDown");
		expect(activeTitle()).toBe("Bravo");
		await bin.press(bin.grid(), "ArrowUp");
		expect(activeTitle()).toBe("Alpha");
	});

	it("Enter restores the active row", async () => {
		await bin.press(bin.grid(), "ArrowDown");
		await bin.press(bin.grid(), "Enter");
		expect(bin.restore).toHaveBeenCalledWith("i1");
	});

	it("Enter does nothing before a row is active", async () => {
		await bin.press(bin.grid(), "Enter");
		expect(bin.restore).not.toHaveBeenCalled();
	});

	it("Delete purges the active row through the confirm", async () => {
		await bin.press(bin.grid(), "ArrowDown");
		await bin.press(bin.grid(), "ArrowDown");
		await bin.press(bin.grid(), "Delete");
		expect(confirmMock).toHaveBeenCalledTimes(1);
		expect(bin.purge).toHaveBeenCalledWith("i2");
	});

	it("Backspace purges too, and a declined confirm purges nothing", async () => {
		confirmMock.mockResolvedValueOnce(false);
		await bin.press(bin.grid(), "ArrowDown");
		await bin.press(bin.grid(), "Backspace");
		expect(confirmMock).toHaveBeenCalledTimes(1);
		expect(bin.purge).not.toHaveBeenCalled();
	});

	it("keeps per-row actions out of the Tab order and wires them per row", async () => {
		const restoreBravo = bin.button("Restore Bravo", '[data-pin="end"]');
		expect(restoreBravo?.tabIndex).toBe(-1);
		await bin.press(null, "");
		restoreBravo?.click();
		await bin.press(null, "");
		expect(bin.restore).toHaveBeenCalledWith("i2");
		bin.button("Permanently delete Charlie", '[data-pin="end"]')?.click();
		await bin.press(null, "");
		expect(bin.purge).toHaveBeenCalledWith("i3");
	});

	it("Enter on a row's own button stays with the button", async () => {
		await bin.press(bin.grid(), "ArrowDown");
		await bin.press(bin.button("Restore Charlie", '[data-pin="end"]'), "Enter");
		expect(bin.restore).not.toHaveBeenCalled();
	});

	it("closes on Escape", async () => {
		await bin.press(document, "Escape");
		expect(bin.onClose).toHaveBeenCalledTimes(1);
	});
});
