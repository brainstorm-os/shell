import { ValueType } from "@brainstorm-os/sdk-types";
import { stubGridLayout } from "@brainstorm-os/sdk/fancy-grid/testing";
// @vitest-environment jsdom
import { BrainstormMenuProvider } from "@brainstorm-os/sdk/menus";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { EntityRow } from "../logic/in-memory-entities";
import { changeViewKind } from "../logic/list-crud";
import { type ListView, ListViewKind } from "../types/list-view";
import { DatabaseGrid, type DatabaseGridProps } from "./database-grid";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let restore: () => void = () => {};
beforeAll(() => {
	restore = stubGridLayout();
	Element.prototype.scrollTo ??= () => {};
	Element.prototype.scrollIntoView ??= () => {};
	if (!("ResizeObserver" in globalThis)) {
		(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
			observe() {}
			unobserve() {}
			disconnect() {}
		};
	}
});
afterAll(() => restore());

function row(id: string, name: string, extra: Record<string, unknown> = {}): EntityRow {
	return {
		id,
		type: "brainstorm/Object/v1",
		properties: { name, ...extra },
		createdAt: 1,
		updatedAt: 1,
		deletedAt: null,
	};
}

const gridView: ListView = {
	id: "view_1",
	listId: "list_1",
	name: "All",
	icon: null,
	kind: ListViewKind.Grid,
	filters: null,
	sorts: [],
	groupBy: null,
	coverProperty: null,
	cardSubtitleProperty: null,
	columns: [{ propertyId: "note", visible: true }],
	defaultTypeUrl: null,
	defaultTemplate: null,
	pageSize: 50,
	layoutOptions: { rowHeight: "comfortable", showRowNumbers: false, pinFirstColumn: true },
};

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
	act(() => root?.unmount());
	host?.remove();
	root = null;
	host = null;
});

function mount(overrides: Partial<DatabaseGridProps> = {}): DatabaseGridProps {
	const rows = [row("a", "Alpha", { note: "one" }), row("b", "Beta", { note: "two", locked: true })];
	const props: DatabaseGridProps = {
		view: gridView,
		rows,
		allRows: rows,
		links: [],
		catalog: [],
		dictionaries: {},
		displayName: (key) => key,
		selectedIds: new Set(),
		pendingTitleEditId: null,
		onPendingTitleEditHandled: vi.fn(),
		manualOrder: true,
		emptyState: null,
		onViewChange: vi.fn(),
		onWrite: vi.fn(),
		onRejected: vi.fn(),
		onSelectionChange: vi.fn(),
		onCurrentChange: vi.fn(),
		onOpen: vi.fn(),
		onReorder: vi.fn(),
		recordMenu: vi.fn(() => null),
		dragItems: vi.fn(() => []),
		...overrides,
	};
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
	act(() =>
		root?.render(
			<BrainstormMenuProvider>
				<DatabaseGrid {...props} />
			</BrainstormMenuProvider>,
		),
	);
	return props;
}

describe("DatabaseGrid", () => {
	it("draws the view's rows with the record handle carrying the entity id", () => {
		mount();
		const handles = [...document.querySelectorAll<HTMLElement>(".db-grid__handle")];
		expect(handles.map((h) => h.dataset.entityId)).toEqual(["a", "b"]);
		expect(document.body.textContent).toContain("Alpha");
		expect(document.body.textContent).toContain("Beta");
	});

	it("does not rewrite the saved view just by mounting it", () => {
		const props = mount();
		expect(props.onViewChange).not.toHaveBeenCalled();
	});

	it("switching to another saved view never writes the previous view's state onto it", () => {
		const rows = [row("a", "Alpha", { note: "one", status: "todo" })];
		const board: ListView = {
			...changeViewKind(gridView, ListViewKind.Board),
			id: "view_board",
			name: "Board",
		};
		const upcoming: ListView = {
			...changeViewKind(gridView, ListViewKind.List),
			id: "view_upcoming",
			name: "Upcoming",
		};
		const props = mount({ view: board, rows, allRows: rows });
		act(() =>
			root?.render(
				<BrainstormMenuProvider>
					<DatabaseGrid {...props} view={upcoming} />
				</BrainstormMenuProvider>,
			),
		);
		const written = vi.mocked(props.onViewChange).mock.calls.map(([next]) => next);
		expect(written.filter((next) => next.id === upcoming.id && next.name !== "Upcoming")).toEqual([]);
		expect(
			written.filter((next) => next.id === upcoming.id && next.kind !== ListViewKind.List),
		).toEqual([]);
		expect(document.body.textContent).toContain("Alpha");
	});

	it("opens the shared object menu on right-click of one record", () => {
		const props = mount();
		const cell = [...document.querySelectorAll<HTMLElement>("[role='gridcell'], .fg-cell")].find(
			(el) => el.textContent?.includes("Alpha"),
		);
		expect(cell).toBeDefined();
		act(() => {
			cell?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
		});
		expect(props.recordMenu).toHaveBeenCalledWith([expect.objectContaining({ id: "a" })]);
	});

	it("reports a row click as the current record", () => {
		const props = mount();
		const cell = [...document.querySelectorAll<HTMLElement>("[role='gridcell'], .fg-cell")].find(
			(el) => el.textContent?.includes("Beta"),
		);
		act(() => {
			cell?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
			cell?.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
			cell?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
		});
		expect(props.onCurrentChange).toHaveBeenCalledWith("b");
	});

	it("places records on the calendar by their date property", () => {
		const today = new Date();
		today.setHours(12, 0, 0, 0);
		const rows = [row("a", "Alpha", { dueDate: today.getTime() }), row("b", "Beta")];
		mount({ view: changeViewKind(gridView, ListViewKind.Calendar), rows, allRows: rows });
		const placed = [...document.querySelectorAll<HTMLElement>("[data-record]")];
		expect(placed.map((el) => el.dataset.record)).toEqual(["a"]);
		expect(placed[0]?.textContent).toContain("Alpha");
	});

	it("colours calendar entries with the option's own accent, not the tag tint", () => {
		const today = new Date();
		today.setHours(12, 0, 0, 0);
		const rows = [row("a", "Alpha", { dueDate: today.getTime(), status: "s_hot" })];
		const calendar = changeViewKind(gridView, ListViewKind.Calendar);
		mount({
			view: {
				...calendar,
				columns: [{ propertyId: "status", visible: true }],
				layoutOptions: { ...calendar.layoutOptions, colorBy: "status" } as ListView["layoutOptions"],
			},
			rows,
			allRows: rows,
			catalog: [
				{
					key: "status",
					name: "Status",
					icon: null,
					valueType: ValueType.Text,
					vocabulary: { dictionaryId: "dict_status" },
				},
			],
			dictionaries: {
				dict_status: {
					id: "dict_status",
					name: "Status",
					items: [{ id: "s_hot", label: "Hot", icon: null, sortIndex: 0, colour: "#ff5500" }],
				},
			},
		});
		const dot = document.querySelector<HTMLElement>(".db-grid__calendar-dot");
		expect(dot?.style.background).toBe("rgb(255, 85, 0)");
	});

	it("draws a timeline bar for each dated record", () => {
		const today = new Date();
		today.setHours(12, 0, 0, 0);
		const rows = [row("a", "Alpha", { dueDate: today.getTime() })];
		const props = mount({
			view: changeViewKind(gridView, ListViewKind.Timeline),
			rows,
			allRows: rows,
		});
		expect(document.querySelector("[data-record='a']")).not.toBeNull();
		expect(props.onViewChange).not.toHaveBeenCalled();
	});

	it("Cmd-click adds a row to the selection (0.2.0 ignores modified clicks)", () => {
		const props = mount();
		const cell = [...document.querySelectorAll<HTMLElement>("[role='gridcell'], .fg-cell")].find(
			(el) => el.textContent?.includes("Beta"),
		);
		act(() => {
			cell?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }));
		});
		expect(props.onSelectionChange).toHaveBeenLastCalledWith(["b"]);
	});

	it("Enter on a row it cannot edit opens the record", () => {
		const props = mount({ selectedIds: new Set(["b"]) });
		const root = document.querySelector<HTMLElement>(".db-grid [tabindex='0']");
		act(() => {
			root?.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
			);
		});
		expect(props.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "b" }));
	});
});
