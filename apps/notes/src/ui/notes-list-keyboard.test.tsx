// @vitest-environment jsdom
/**
 * The note sidebar on `<SidebarGrid>` (Grid-5): the list is one Tab stop (a
 * `grid` with `aria-activedescendant`), ArrowDown/Up move the open note from
 * note to note (date-section headings are skipped), Enter opens the current
 * note, modifier clicks open elsewhere, and a row drags out as an entity.
 */

import { NavigationMode } from "@brainstorm-os/sdk";
import { ENTITY_DRAG_MIME } from "@brainstorm-os/sdk/entity-drag";
import { stubGridLayout } from "@brainstorm-os/sdk/fancy-grid/testing";
import { BrainstormMenuProvider } from "@brainstorm-os/sdk/menus";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NOTE_TYPE } from "../store/entities-repository";
import type { StoredNote } from "../store/note";
import { NotesList, type NotesListProps } from "./notes-list";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = 86_400_000;

function note(id: string, updatedAt: number, extra: Partial<StoredNote> = {}): StoredNote {
	return {
		id,
		title: id,
		icon: null,
		cover: null,
		body: "",
		values: {} as StoredNote["values"],
		createdAt: 0,
		updatedAt,
		...extra,
	} as StoredNote;
}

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
});

function mount(overrides: Partial<NotesListProps>): HTMLDivElement {
	const props: NotesListProps = {
		notes: new Map(),
		selectedId: null,
		onSelect: vi.fn(),
		runtime: null,
		onRemoveNote: vi.fn(),
		...overrides,
	};
	if (!host) {
		host = document.createElement("div");
		document.body.appendChild(host);
		root = createRoot(host);
	}
	act(() =>
		root?.render(
			<BrainstormMenuProvider>
				<NotesList {...props} />
			</BrainstormMenuProvider>,
		),
	);
	return host;
}

function list(el: HTMLElement): HTMLElement {
	const grid = el.querySelector<HTMLElement>('[role="grid"]');
	if (!grid) throw new Error("note list not rendered");
	return grid;
}

function press(node: HTMLElement, key: string): void {
	act(() => {
		node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
	});
}

function titles(el: HTMLElement): string[] {
	return [...el.querySelectorAll(".notes__sidebar-title")].map((n) => n.textContent ?? "");
}

function headings(el: HTMLElement): string[] {
	return [...el.querySelectorAll(".fg-group-toggle")].map((h) =>
		(h.textContent ?? "").replace(/\d+$/, ""),
	);
}

function row(el: HTMLElement, title: string): HTMLElement {
	const found = [...el.querySelectorAll<HTMLElement>(".fg-list-row")].find(
		(r) => r.querySelector(".notes__sidebar-title")?.textContent === title,
	);
	if (!found) throw new Error(`no row ${title}`);
	return found;
}

// Two notes stamped "now" land in the same Today bucket: [Today, a, b].
function twoTodayNotes(): Map<string, StoredNote> {
	const now = Date.now();
	return new Map([
		["a", note("a", now)],
		["b", note("b", now - 1000)],
	]);
}

describe("NotesList keyboard (KBN-A-notes sidebar)", () => {
	it("renders the list as a single-tab-stop grid named for the region", () => {
		const el = mount({ notes: twoTodayNotes(), selectedId: "a" });
		expect(list(el).getAttribute("tabindex")).toBe("0");
		expect(list(el).getAttribute("aria-label")).toBe("Recent notes");
		expect(row(el, "a").getAttribute("aria-current")).toBe("true");
	});

	it("ArrowDown moves selection to the next note, skipping the date header", () => {
		const onSelect = vi.fn();
		const el = mount({ notes: twoTodayNotes(), selectedId: "a", onSelect });
		press(list(el), "ArrowDown");
		expect(onSelect).toHaveBeenCalledWith("b");
	});

	it("ArrowUp moves selection to the previous note", () => {
		const onSelect = vi.fn();
		const el = mount({ notes: twoTodayNotes(), selectedId: "b", onSelect });
		press(list(el), "ArrowUp");
		expect(onSelect).toHaveBeenCalledWith("a");
	});

	it("Enter activates (selects) the current note", () => {
		const onSelect = vi.fn();
		const el = mount({ notes: twoTodayNotes(), selectedId: "a", onSelect });
		press(list(el), "Enter");
		expect(onSelect).toHaveBeenCalledWith("a");
	});
});

describe("NotesList rows", () => {
	it("groups by recency, most recently edited first", () => {
		const now = Date.now();
		const notes = new Map([
			["old", note("old", now - 3 * DAY)],
			["new", note("new", now)],
		]);
		const el = mount({ notes });
		expect(headings(el)).toEqual(["Today", "Previous 7 days"]);
		expect(titles(el)).toEqual(["new", "old"]);
	});

	it("keeps search results flat, in relevance order", () => {
		const el = mount({ notes: twoTodayNotes(), order: ["b", "missing", "a"] });
		expect(headings(el)).toEqual([]);
		expect(titles(el)).toEqual(["b", "a"]);
	});

	it("shows the empty label when nothing matches", () => {
		const el = mount({ notes: twoTodayNotes(), order: [], emptyLabel: "No matches" });
		expect(el.querySelector(".notes__sidebar-empty")?.textContent).toBe("No matches");
	});

	it("reserves the icon slot on every row once any note has an icon", () => {
		const now = Date.now();
		const plain = mount({ notes: twoTodayNotes() });
		expect(plain.querySelectorAll(".notes__sidebar-icon")).toHaveLength(0);
		const notes = new Map([
			["a", note("a", now, { icon: { kind: "emoji", value: "📝" } as StoredNote["icon"] })],
			["b", note("b", now - 1000)],
		]);
		const el = mount({ notes });
		expect(el.querySelectorAll(".notes__sidebar-icon")).toHaveLength(2);
	});

	it("opens a plain click in place and a ⌘-click in a new tab", () => {
		const onSelect = vi.fn();
		const el = mount({ notes: twoTodayNotes(), onSelect });
		const title = row(el, "b").querySelector<HTMLElement>(".notes__sidebar-title");
		act(() => title?.click());
		expect(onSelect).toHaveBeenLastCalledWith("b");
		act(() => {
			row(el, "a")
				.querySelector(".notes__sidebar-title")
				?.dispatchEvent(new MouseEvent("click", { bubbles: true, metaKey: true }));
		});
		expect(onSelect).toHaveBeenLastCalledWith("a", NavigationMode.NewTab);
	});

	it("drags a row out as a note reference", () => {
		const el = mount({ notes: twoTodayNotes() });
		const target = row(el, "a");
		act(() => {
			target
				.querySelector(".notes__sidebar-title")
				?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
		});
		const data = new Map<string, string>();
		const dataTransfer = {
			setData: (type: string, value: string) => data.set(type, value),
			effectAllowed: "",
			types: [],
		} as unknown as DataTransfer;
		const drag = new Event("dragstart", { bubbles: true });
		Object.defineProperty(drag, "dataTransfer", { value: dataTransfer });
		act(() => target.dispatchEvent(drag));
		expect(JSON.parse(data.get(ENTITY_DRAG_MIME) ?? "{}")).toMatchObject({
			entityId: "a",
			entityType: NOTE_TYPE,
		});
		expect(dataTransfer.effectAllowed).toBe("copyLink");
	});

	it("carries the note ⋯ menu on every row", () => {
		const el = mount({ notes: twoTodayNotes() });
		const more = row(el, "a").querySelector(".bs-object-menu__more");
		expect(more?.getAttribute("aria-label")).toBe("Note actions");
	});
});
