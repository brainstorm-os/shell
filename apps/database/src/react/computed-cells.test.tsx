// @vitest-environment jsdom
/**
 * Computed-column cells (9.12.17 / DT-4) — the read-only rollup / formula
 * cells the data grid mounts for computed columns in every view.
 */

import { type PropertyDef, PropertyFormat, ValueType } from "@brainstorm-os/sdk-types";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { EntityRow } from "../logic/in-memory-entities";
import type { ColumnSpec } from "../types/list-view";
import { FormulaCell, RollupCell } from "./computed-cells";

function must<T>(value: T | null | undefined): T {
	if (value === null || value === undefined) {
		throw new Error("Expected value to be present");
	}
	return value;
}

const deliverable = (id: string, fee: number): EntityRow => ({
	id,
	type: "Deliverable",
	properties: { fee },
	createdAt: 0,
	updatedAt: 0,
	deletedAt: null,
});

const byId = new Map([deliverable("d_1", 1000), deliverable("d_2", 2500)].map((d) => [d.id, d]));

const engagement: EntityRow = {
	id: "eng_1",
	type: "Engagement",
	properties: { title: "Acme", deliverables: [{ value: "d_1" }, { value: "d_2" }] },
	createdAt: 0,
	updatedAt: 0,
	deletedAt: null,
};

const ROLLUP_COLUMN: ColumnSpec = {
	propertyId: "rollup:deliverables:fee:sum",
	visible: true,
	rollup: {
		relationKey: "deliverables",
		targetPropertyKey: "fee",
		aggregation: "sum",
		name: "Total fee",
	},
};

const FORMULA_COLUMN: ColumnSpec = {
	propertyId: "formula:{hours} * {rate}",
	visible: true,
	formula: { expression: "{hours} * {rate}", name: "Billed" },
};

const FEE_DEF: PropertyDef = {
	key: "fee",
	name: "Fee",
	icon: null,
	valueType: ValueType.Number,
	format: PropertyFormat.Currency,
	currency: "USD",
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
	act(() => root?.unmount());
	root = null;
	container?.remove();
	container = null;
	document.body.innerHTML = "";
});

function mount(node: React.ReactElement): HTMLDivElement {
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
	act(() => root?.render(node));
	return container;
}

describe("RollupCell — read-only computed aggregate (9.12.17)", () => {
	it("walks the relation and renders the summed target value", () => {
		const c = mount(
			<RollupCell
				rollup={must(ROLLUP_COLUMN.rollup)}
				entity={engagement}
				byId={byId}
				targetDef={null}
			/>,
		);
		const expected = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(3500);
		const cell = must(c.querySelector<HTMLElement>(".dbv-computed__value"));
		expect(cell.textContent).toBe(expected);
	});

	it("formats in the target property's units when a def is supplied (currency)", () => {
		const c = mount(
			<RollupCell
				rollup={must(ROLLUP_COLUMN.rollup)}
				entity={engagement}
				byId={byId}
				targetDef={FEE_DEF}
			/>,
		);
		const cell = must(c.querySelector<HTMLElement>(".dbv-computed__value"));
		expect(cell.textContent).toContain("3,500");
		expect(cell.textContent).toContain("$");
	});
});

describe("FormulaCell — read-only computed expression (9.12.17)", () => {
	it("evaluates the expression against the row's properties", () => {
		const row: EntityRow = {
			id: "r1",
			type: "Engagement",
			properties: { hours: 10, rate: 150 },
			createdAt: 0,
			updatedAt: 0,
			deletedAt: null,
		};
		const c = mount(<FormulaCell formula={must(FORMULA_COLUMN.formula)} entity={row} />);
		const cell = must(c.querySelector<HTMLElement>(".dbv-computed__value"));
		expect(cell.textContent).toBe((1500).toLocaleString());
	});

	it("renders an error chip with the message as tooltip when evaluation fails", () => {
		const row: EntityRow = {
			id: "r1",
			type: "Engagement",
			properties: { hours: "n/a" },
			createdAt: 0,
			updatedAt: 0,
			deletedAt: null,
		};
		const c = mount(<FormulaCell formula={must(FORMULA_COLUMN.formula)} entity={row} />);
		const chip = must(c.querySelector<HTMLElement>(".dbv-computed__error"));
		expect(chip.textContent).toBe("⚠");
		expect(chip.getAttribute("title")).toBeTruthy();
		expect(c.querySelector(".dbv-computed__value")).toBeNull();
	});
});
