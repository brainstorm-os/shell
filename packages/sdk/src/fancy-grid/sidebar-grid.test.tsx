// @vitest-environment jsdom
import { type ReactNode, act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { OpenObjectMenuOptions } from "../object-menu";

const openObjectMenu = vi.fn(async () => {});
const closeObjectMenu = vi.fn();
vi.mock("../object-menu/open-object-menu", () => ({ openObjectMenu, closeObjectMenu }));

const { BrainstormMenuProvider } = await import("../menus");
const { SidebarGrid } = await import("./sidebar-grid");
type Props = import("./sidebar-grid").SidebarGridProps<Item>;
const { stubGridLayout } = await import("./testing");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Item = { id: string; name: string; shelf: string };

const ITEMS: Item[] = [
	{ id: "b", name: "Beta", shelf: "Later" },
	{ id: "a", name: "Alpha", shelf: "Now" },
	{ id: "c", name: "Gamma", shelf: "Later" },
];

const getId = (item: Item) => item.id;
const getTitle = (item: Item) => item.name;
const renderItem = (item: Item) => <span className="row-name">{item.name}</span>;
const byShelf = (item: Item) => ({ id: item.shelf.toLowerCase(), label: item.shelf });

let restoreLayout: () => void;
let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
	restoreLayout = stubGridLayout();
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe(): void {}
			unobserve(): void {}
			disconnect(): void {}
		},
	);
});

afterAll(() => {
	restoreLayout();
	vi.unstubAllGlobals();
});

afterEach(() => {
	act(() => root?.unmount());
	host?.remove();
	root = null;
	host = null;
	openObjectMenu.mockClear();
});

function props(overrides: Partial<Props> = {}): Props {
	return {
		id: "test",
		label: "Items",
		records: ITEMS,
		getId,
		getTitle,
		render: renderItem,
		rowHeight: 34,
		currentId: null,
		onOpen: vi.fn(),
		...overrides,
	};
}

function wrap(node: ReactNode): ReactNode {
	return <BrainstormMenuProvider>{node}</BrainstormMenuProvider>;
}

function mount(p: Props): HTMLDivElement {
	host = document.createElement("div");
	document.body.appendChild(host);
	root = createRoot(host);
	act(() => root?.render(wrap(<SidebarGrid {...p} />)));
	return host;
}

function rerender(p: Props): void {
	act(() => root?.render(wrap(<SidebarGrid {...p} />)));
}

function grid(el: HTMLElement): HTMLElement {
	const found = el.querySelector<HTMLElement>('[role="grid"]');
	if (!found) throw new Error("grid not rendered");
	return found;
}

function names(el: HTMLElement): string[] {
	return [...el.querySelectorAll(".row-name")].map((n) => n.textContent ?? "");
}

function rowOf(el: HTMLElement, name: string): HTMLElement {
	const row = [...el.querySelectorAll<HTMLElement>(".fg-list-row")].find((r) =>
		r.textContent?.includes(name),
	);
	if (!row) throw new Error(`no row for ${name}`);
	return row;
}

function press(el: HTMLElement, key: string): void {
	act(() => {
		el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
	});
}

describe("SidebarGrid", () => {
	it("draws the host's rows in the host's order, named by the label", () => {
		const el = mount(props());
		expect(grid(el).getAttribute("aria-label")).toBe("Items");
		expect(names(el)).toEqual(["Beta", "Alpha", "Gamma"]);
		expect(el.querySelector(".fg-group")).toBeNull();
	});

	it("puts records under sections ordered by their first record", () => {
		const el = mount(props({ sectionOf: byShelf }));
		const headings = [...el.querySelectorAll(".fg-group-toggle")].map((h) =>
			h.textContent?.replace(/\d+$/, ""),
		);
		expect(headings).toEqual(["Later", "Now"]);
		expect(names(el)).toEqual(["Beta", "Gamma", "Alpha"]);
	});

	it("follows live records and section changes", () => {
		const el = mount(props({ sectionOf: byShelf }));
		rerender(props({ records: [...ITEMS, { id: "d", name: "Delta", shelf: "Now" }] }));
		expect(names(el)).toEqual(["Beta", "Alpha", "Gamma", "Delta"]);
		expect(el.querySelector(".fg-group")).toBeNull();
	});

	it("marks the record open beside the list, and moves the mark when the host does", () => {
		const el = mount(props({ currentId: "a" }));
		expect(rowOf(el, "Alpha").getAttribute("aria-current")).toBe("true");
		rerender(props({ currentId: "c" }));
		expect(rowOf(el, "Alpha").getAttribute("aria-current")).toBeNull();
		expect(rowOf(el, "Gamma").getAttribute("aria-current")).toBe("true");
	});

	it("opens a clicked record, and the open one again when it is clicked", () => {
		const onOpen = vi.fn();
		const el = mount(props({ currentId: "a", onOpen }));
		act(() => rowOf(el, "Gamma").querySelector<HTMLElement>(".row-name")?.click());
		expect(onOpen).toHaveBeenLastCalledWith("c");
		act(() => rowOf(el, "Alpha").querySelector<HTMLElement>(".row-name")?.click());
		expect(onOpen).toHaveBeenLastCalledWith("a");
	});

	it("hands a modified click to the host instead of opening in place", () => {
		const onOpen = vi.fn();
		const onModifiedClick = vi.fn(() => true);
		const el = mount(props({ onOpen, onModifiedClick }));
		act(() => {
			rowOf(el, "Gamma")
				.querySelector(".row-name")
				?.dispatchEvent(new MouseEvent("click", { bubbles: true, metaKey: true }));
		});
		expect(onModifiedClick).toHaveBeenCalledWith("c", expect.anything());
		expect(onOpen).not.toHaveBeenCalled();
	});

	it("moves the open record with the arrow keys, starting from the host's current one", () => {
		const onOpen = vi.fn();
		const el = mount(props({ currentId: "a", onOpen }));
		press(grid(el), "ArrowDown");
		expect(onOpen).toHaveBeenLastCalledWith("c");
		rerender(props({ currentId: "c", onOpen }));
		press(grid(el), "ArrowUp");
		expect(onOpen).toHaveBeenLastCalledWith("a");
	});

	it("skips section headings when moving with the arrow keys", () => {
		const onOpen = vi.fn();
		const el = mount(props({ sectionOf: byShelf, currentId: "c", onOpen }));
		press(grid(el), "ArrowDown");
		expect(onOpen).toHaveBeenLastCalledWith("a");
	});

	it("opens the current record on Enter", () => {
		const onOpen = vi.fn();
		const el = mount(props({ currentId: "b", onOpen }));
		press(grid(el), "Enter");
		expect(onOpen).toHaveBeenCalledWith("b");
	});

	it("opens the shared object menu on right-click and from each row's ⋯", () => {
		const options = {
			target: { entityId: "c", entityType: "t", label: "Gamma" },
			runtime: null,
		} as OpenObjectMenuOptions;
		const recordMenu = vi.fn((item: Item) => (item.id === "c" ? options : null));
		const el = mount(props({ recordMenu, moreActionsLabel: "More" }));
		const row = rowOf(el, "Gamma");
		act(() => {
			row.dispatchEvent(
				new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 9 }),
			);
		});
		expect(openObjectMenu).toHaveBeenCalledWith({ x: 5, y: 9 }, options);
		const more = row.querySelector<HTMLButtonElement>(".bs-object-menu__more");
		expect(more?.getAttribute("aria-label")).toBe("More");
		act(() => more?.click());
		expect(openObjectMenu).toHaveBeenCalledTimes(2);
		expect(openObjectMenu).toHaveBeenLastCalledWith(
			expect.anything(),
			expect.objectContaining({ ...options, anchor: more }),
		);
	});

	it("draws no ⋯ without a record menu", () => {
		const el = mount(props());
		expect(el.querySelector(".bs-object-menu__more")).toBeNull();
	});

	it("shows the host's empty state when there are no records", () => {
		const el = mount(props({ records: [], emptyState: <p className="nothing">Nothing yet</p> }));
		expect(el.querySelector(".nothing")?.textContent).toBe("Nothing yet");
	});

	it("puts the host's drag data on a row dragged out of the list", () => {
		const onDragStart = vi.fn((item: Item, dataTransfer: DataTransfer) => {
			dataTransfer.setData("text/plain", item.name);
		});
		const el = mount(props({ onDragStart }));
		const row = rowOf(el, "Beta");
		const name = row.querySelector(".row-name");
		act(() => {
			name?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
		});
		const data = new Map<string, string>();
		const dataTransfer = {
			setData: (type: string, value: string) => data.set(type, value),
			effectAllowed: "",
			types: [],
		} as unknown as DataTransfer;
		const drag = new Event("dragstart", { bubbles: true }) as DragEvent;
		Object.defineProperty(drag, "dataTransfer", { value: dataTransfer });
		act(() => row.dispatchEvent(drag));
		expect(onDragStart).toHaveBeenCalledWith(ITEMS[0], dataTransfer);
		expect(data.get("text/plain")).toBe("Beta");
	});
});
