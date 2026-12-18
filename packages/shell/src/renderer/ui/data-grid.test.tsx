// @vitest-environment happy-dom
import "../test-support/data-grid-dom";
import { resolveFancyGridLocale } from "@brainstorm-os/sdk/fancy-grid";
import { presets } from "@react-fancy-grid/core/grid";
import { PropertyKind, SourceKind, defaultLocale, defineGrid } from "@react-fancy-grid/core/types";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { applyLocalePack } from "../i18n/t";
import { cleanupGrids, renderGrid } from "../test-support/data-grid-dom";
import { DataGrid } from "./data-grid";

type Row = { id: string; name: string };

const config = defineGrid<Row>({
	...presets.staticTable(),
	id: "data-grid-test",
	properties: [{ key: "name", kind: PropertyKind.Text, name: "Name", primary: true }],
	source: { kind: SourceKind.Memory, records: [], getId: (row) => row.id },
});

afterEach(() => {
	cleanupGrids();
	applyLocalePack("en", {});
});

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

describe("DataGrid", () => {
	it("renders the grid's own strings in English by default", async () => {
		const { el } = renderGrid(<DataGrid config={config} data-testid="g" />);
		await flush();
		expect(el.querySelector('[data-testid="g"]')?.textContent).toContain(defaultLocale.noRecords);
	});

	it("renders them in the shell's active language", async () => {
		applyLocalePack("de", {});
		const { el } = renderGrid(<DataGrid config={config} data-testid="g" />);
		const de = await resolveFancyGridLocale("de");
		await flush();
		expect(de?.noRecords).toBeTruthy();
		expect(el.querySelector(`[data-testid="g"]`)?.textContent).toContain(de?.noRecords);
	});
});
