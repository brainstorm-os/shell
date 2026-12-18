// @vitest-environment happy-dom
/**
 * Bin multi-select on the Grid-2 table — the grid's checkbox gutter, its
 * tri-state select-all, Space on the active row, and the selection bar that
 * replaces the grid toolbar with bulk Restore / Delete forever while rows are
 * selected (the footer's Empty Bin steps aside meanwhile).
 */

import "../test-support/data-grid-dom";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type BinHarness, mountBin } from "../test-support/bin-harness";

vi.mock("../ui/confirm", () => ({
	confirm: () => Promise.resolve(true),
	ConfirmVariant: { Destructive: "destructive" },
}));

describe("Bin — multi-select + batch actions", () => {
	let bin: BinHarness;

	beforeEach(async () => {
		bin = await mountBin();
	});

	afterEach(() => bin.unmount());

	const selectAll = () => bin.host.querySelector<HTMLElement>('.fg-head [role="checkbox"]');
	const selectionBar = () => bin.host.querySelector<HTMLElement>(".fg-selection-bar");
	const footer = () => bin.host.querySelector<HTMLElement>(".bin__footer");
	const click = async (el: Element | null) => {
		await act(async () => {
			el?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
		});
		await act(async () => undefined);
	};

	it("starts unselected, with the Empty Bin footer and no selection bar", () => {
		expect(selectAll()?.getAttribute("aria-checked")).toBe("false");
		expect(selectionBar()).toBeNull();
		expect(footer()?.textContent).toContain("Empty Bin");
	});

	it("Space toggles the active row into and out of the selection", async () => {
		await bin.press(bin.grid(), "ArrowDown");
		await bin.press(bin.grid(), " ");
		expect(selectAll()?.getAttribute("aria-checked")).toBe("mixed");
		expect(selectionBar()?.textContent).toContain("1 selected");
		expect(footer()).toBeNull();
		await bin.press(bin.grid(), " ");
		expect(selectAll()?.getAttribute("aria-checked")).toBe("false");
		expect(selectionBar()).toBeNull();
		expect(footer()).not.toBeNull();
	});

	it("a row's checkbox selects it", async () => {
		await click(bin.rows()[1]?.querySelector('[role="checkbox"]') ?? null);
		expect(bin.rows()[1]?.getAttribute("aria-selected")).toBe("true");
		expect(selectionBar()?.textContent).toContain("1 selected");
	});

	it("select-all checks every row; Deselect clears it", async () => {
		await click(selectAll());
		expect(selectAll()?.getAttribute("aria-checked")).toBe("true");
		expect(selectionBar()?.textContent).toContain("3 selected");
		await click(bin.button("Deselect", ".fg-selection-bar"));
		expect(selectAll()?.getAttribute("aria-checked")).toBe("false");
		expect(selectionBar()).toBeNull();
	});

	it("bulk Restore restores every selected row in Bin order, then clears the selection", async () => {
		await click(selectAll());
		await click(bin.button("Restore", ".fg-selection-bar"));
		expect(bin.restore.mock.calls.map((c) => c[0])).toEqual(["i1", "i2", "i3"]);
		expect(selectionBar()).toBeNull();
	});

	it("bulk Delete forever purges every selected row through the confirm", async () => {
		await click(selectAll());
		await click(bin.button("Delete forever", ".fg-selection-bar"));
		expect(bin.purge.mock.calls.map((c) => c[0])).toEqual(["i1", "i2", "i3"]);
	});

	it("Empty Bin confirms, then empties", async () => {
		await click(bin.button("Empty Bin", ".bin__footer"));
		expect(bin.empty).toHaveBeenCalledTimes(1);
	});

	it("sorts by deletion time from the header", async () => {
		await click(bin.host.querySelector('.fg-head-cell[data-key="deletedAt"]'));
		expect(bin.rows().map((r) => r.querySelector(".bin__row-title")?.textContent)).toEqual([
			"Bravo",
			"Charlie",
			"Alpha",
		]);
	});
});
