// @vitest-environment happy-dom
/**
 * Grid-3 — the CSV import mapping table on `<DataGrid>`: the Include
 * checkbox, the inline-edited property name (locked while its column is
 * excluded), and the read-only column + inferred type.
 */

import "../test-support/data-grid-dom";
import { act, useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../i18n/t";
import { cleanupGrids, clickEl, columnText, renderGrid } from "../test-support/data-grid-dom";
import { ImportMappingGrid, type MappingPatch, type MappingRow } from "./import-mapping-grid";

afterEach(cleanupGrids);

const ROWS: MappingRow[] = [
	{ column: "Title", property: "title", include: true, valueType: "text" },
	{ column: "Due", property: "due", include: false, valueType: "date" },
];

let latest: readonly MappingRow[] = ROWS;

function Harness({ onPatch }: { onPatch?: (column: string, patch: MappingPatch) => void }) {
	const [rows, setRows] = useState<readonly MappingRow[]>(ROWS);
	latest = rows;
	const onChange = useCallback(
		(column: string, patch: MappingPatch) => {
			onPatch?.(column, patch);
			setRows((prev) => prev.map((r) => (r.column === column ? { ...r, ...patch } : r)));
		},
		[onPatch],
	);
	return <ImportMappingGrid rows={rows} onChange={onChange} />;
}

function rowOf(root: ParentNode, column: string): HTMLElement {
	const row = [...root.querySelectorAll<HTMLElement>('.fg-body [role="row"]')].find(
		(r) => r.querySelector('[data-key="column"]')?.textContent === column,
	);
	if (!row) throw new Error(`no row for ${column}`);
	return row;
}

async function typeInto(input: HTMLInputElement, value: string, commitKey = "Enter") {
	const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
	await act(async () => {
		setter?.call(input, value);
		input.dispatchEvent(new Event("input", { bubbles: true }));
	});
	await act(async () => {
		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: commitKey, bubbles: true, cancelable: true }),
		);
	});
}

describe("ImportMappingGrid", () => {
	it("renders nothing without rows", () => {
		const { el } = renderGrid(<ImportMappingGrid rows={[]} onChange={() => undefined} />);
		expect(el.querySelector('[data-testid="backup-migration-mapping"]')).toBeNull();
	});

	it("draws a labelled row per source column with its property and inferred type", () => {
		const { el } = renderGrid(<Harness />);
		const grid = el.querySelector('[data-testid="backup-migration-mapping"] [role="grid"]');
		expect(grid?.getAttribute("aria-label")).toBe(
			t("shell.settings.backupMigration.import.mapping.title"),
		);
		expect(columnText(el, "column")).toEqual(["Title", "Due"]);
		expect(columnText(el, "property")).toEqual(["title", "due"]);
		expect(columnText(el, "valueType")).toEqual(["text", "date"]);
	});

	it("toggles Include from the row's checkbox, with a per-column accessible name", async () => {
		const onPatch = vi.fn();
		const { el } = renderGrid(<Harness onPatch={onPatch} />);
		const box = rowOf(el, "Due").querySelector<HTMLInputElement>('input[type="checkbox"]');
		expect(box?.getAttribute("aria-label")).toBe(
			t("shell.settings.backupMigration.import.mapping.includeLabel", { column: "Due" }),
		);
		expect(box?.checked).toBe(false);
		await act(async () => box?.click());
		expect(onPatch).toHaveBeenCalledWith("Due", { include: true });
		expect(latest.find((r) => r.column === "Due")?.include).toBe(true);
	});

	it("edits the property name inline and reports it", async () => {
		const onPatch = vi.fn();
		const { el } = renderGrid(<Harness onPatch={onPatch} />);
		const target = rowOf(el, "Title").querySelector('[data-key="property"]');
		clickEl(target);
		await act(async () => {
			el
				.querySelector('[role="grid"]')
				?.dispatchEvent(
					new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
				);
		});
		const input = el.querySelector<HTMLInputElement>('[data-key="property"] input');
		expect(input).not.toBeNull();
		if (input) await typeInto(input, "name");
		expect(onPatch).toHaveBeenCalledWith("Title", { property: "name" });
		expect(columnText(el, "property")[0]).toBe("name");
	});

	it("locks the property of an excluded column and the read-only columns", () => {
		const { el } = renderGrid(<Harness />);
		expect(
			rowOf(el, "Due").querySelector('[data-key="property"]')?.getAttribute("aria-readonly"),
		).toBe("true");
		expect(
			rowOf(el, "Title").querySelector('[data-key="property"]')?.getAttribute("aria-readonly"),
		).toBe(null);
		expect(
			rowOf(el, "Title").querySelector('[data-key="column"]')?.getAttribute("aria-readonly"),
		).toBe("true");
		expect(
			rowOf(el, "Title").querySelector('[data-key="valueType"]')?.getAttribute("aria-readonly"),
		).toBe("true");
	});
});
