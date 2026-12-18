// @vitest-environment happy-dom
import { createRecordStore } from "@brainstorm-os/sdk/fancy-grid";
import { stubGridLayout } from "@brainstorm-os/sdk/fancy-grid/testing";
import { BrainstormMenuProvider } from "@brainstorm-os/sdk/menus";
import { closeObjectMenu } from "@brainstorm-os/sdk/object-menu";
import type { OpenObjectMenuOptions } from "@brainstorm-os/sdk/object-menu";
import { EMPTY_GROUP } from "@react-fancy-grid/core/engine";
import { GridStore } from "@react-fancy-grid/core/grid";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type BoardLaneLabels, buildBoardLanes } from "../logic/board-lanes";
import { BOOKMARK_ENTITY_TYPE, type Bookmark } from "../types/bookmark";
import { BookmarkGrouping, BookmarkSurface } from "../types/surface";
import {
	BookmarkBoard,
	BookmarkCardList,
	LANE_DND_TYPE,
	applyTagPatches,
	bookmarkBoardConfig,
	cardGridBase,
} from "./bookmark-grids";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LABELS: BoardLaneLabels = {
	savedPeriod: (period) => `period:${period}`,
	unknownDomain: () => "Unknown domain",
	unknownSite: () => "Unknown site",
	unknownAuthor: () => "Unknown author",
};

const bookmark = (id: string, tags: string[] = [], extra: Partial<Bookmark> = {}): Bookmark => ({
	id,
	url: `https://${id}.example.test/`,
	title: `Bookmark ${id}`,
	faviconUrl: null,
	coverImageUrl: null,
	tags,
	savedAt: 1,
	readAt: null,
	archivedAt: null,
	colorHint: null,
	createdAt: 1,
	updatedAt: 1,
	...extra,
});

const menuFor = (id: string): OpenObjectMenuOptions => ({
	target: { entityId: id, entityType: BOOKMARK_ENTITY_TYPE, label: `Bookmark ${id}` },
	runtime: { capabilities: [], services: {} },
	extraItems: [{ id: "edit-tags", label: "Edit tags", run: () => {} }],
});

let restoreLayout: () => void;
beforeAll(() => {
	restoreLayout = stubGridLayout({ item: { width: 280, height: 104 } });
});
afterAll(() => restoreLayout());

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
	root = createRoot(host);
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
	closeObjectMenu();
	document.body.replaceChildren();
});

async function settle(): Promise<void> {
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
}

function cardFor(id: string): HTMLElement | null {
	return host.querySelector<HTMLElement>(`.bookmarks__card[data-entity-id="${id}"]`);
}

/**
 * A board grid over an in-memory store, driven the way the board's drag layer
 * drives it: `reorderRecords(ids, before, toGroup, after, fromGroup)`.
 */
async function tagBoard(records: Bookmark[]) {
	const store = createRecordStore(records);
	const mutate = vi.fn((id: string, fn: (b: Bookmark) => Bookmark) => {
		store.set(store.getSnapshot().map((b) => (b.id === id ? fn(b) : b)));
	});
	const config = bookmarkBoardConfig({
		base: cardGridBase(store, () => {}),
		lanes: buildBoardLanes(records, BookmarkGrouping.Tags, {
			order: [],
			host: () => null,
			now: 0,
			labels: LABELS,
		}),
		grouping: BookmarkGrouping.Tags,
		name: "Tag board",
		render: () => null,
		mutateBookmark: mutate,
		onReorderLane: () => {},
	});
	const grid = new GridStore<Bookmark>(config, { openMenu: () => {}, closeMenus: () => {} });
	const unmount = grid.mount();
	await Promise.resolve();
	const tagsOf = (id: string) => store.getSnapshot().find((b) => b.id === id)?.tags;
	const move = async (id: string, from: string, to: string) => {
		grid.reorderRecords([id], null, to, undefined, from);
		await new Promise((resolve) => setTimeout(resolve, 0));
	};
	return { grid, mutate, tagsOf, move, unmount };
}

describe("tag board moves (BS-1)", () => {
	it("moving a card between tag lanes swaps that tag and keeps the others", async () => {
		const board = await tagBoard([bookmark("x", ["a", "b"]), bookmark("w", ["c"])]);
		await board.move("x", "a", "c");
		expect(board.tagsOf("x")).toEqual(["b", "c"]);
		board.unmount();
	});

	it("dropping onto a lane the card is already in drops the lane it left (as before the grid)", async () => {
		const board = await tagBoard([bookmark("x", ["a", "b"])]);
		await board.move("x", "a", "b");
		expect(board.tagsOf("x")).toEqual(["b"]);
		board.unmount();
	});

	it("a move within its own lane changes no tags", async () => {
		const board = await tagBoard([bookmark("x", ["a"]), bookmark("y", ["a"])]);
		await board.move("x", "a", "a");
		expect(board.mutate).not.toHaveBeenCalled();
		board.unmount();
	});

	it("Untagged → a tag adds it; a tag → Untagged removes only that tag", async () => {
		const board = await tagBoard([bookmark("u"), bookmark("x", ["a", "b"]), bookmark("w", ["a"])]);
		await board.move("u", EMPTY_GROUP, "a");
		expect(board.tagsOf("u")).toEqual(["a"]);
		await board.move("x", "a", EMPTY_GROUP);
		expect(board.tagsOf("x")).toEqual(["b"]);
		board.unmount();
	});

	it("a locked bookmark does not move", async () => {
		const board = await tagBoard([bookmark("x", ["a"], { locked: true }), bookmark("w", ["c"])]);
		await board.move("x", "a", "c");
		expect(board.mutate).not.toHaveBeenCalled();
		expect(board.tagsOf("x")).toEqual(["a"]);
		board.unmount();
	});
});

describe("applyTagPatches", () => {
	it("writes normalised tags and skips patches without a tags change", () => {
		const mutate = vi.fn();
		applyTagPatches(
			[
				{ id: "x", changes: { tags: ["B", "b", " c "] }, next: bookmark("x") },
				{ id: "y", changes: { title: "t" }, next: bookmark("y") },
			],
			mutate,
		);
		expect(mutate).toHaveBeenCalledTimes(1);
		const fn = mutate.mock.calls[0]?.[1] as (b: Bookmark) => Bookmark;
		expect(fn(bookmark("x", ["old"])).tags).toEqual(["b", "c"]);
	});
});

describe("BookmarkCardList", () => {
	async function renderList(
		bookmarks: Bookmark[],
		onOpenDetail = vi.fn(),
		menu: (id: string) => OpenObjectMenuOptions | null = menuFor,
	) {
		const resolved = vi.fn();
		const menuContextFor = (id: string) => () => {
			resolved(id);
			return menu(id);
		};
		await act(async () => {
			root.render(
				<BrainstormMenuProvider>
					<BookmarkCardList
						bookmarks={bookmarks}
						surface={BookmarkSurface.Inbox}
						onOpenDetail={onOpenDetail}
						menuContextFor={menuContextFor}
					/>
				</BrainstormMenuProvider>,
			);
		});
		await settle();
		return { onOpenDetail, resolved };
	}

	it("draws one card per bookmark, stamped with its entity id + type", async () => {
		await renderList([bookmark("a"), bookmark("b")]);
		expect(host.querySelectorAll(".fg-list-row .bookmarks__card")).toHaveLength(2);
		expect(cardFor("a")?.getAttribute("data-entity-type")).toBe(BOOKMARK_ENTITY_TYPE);
		expect(cardFor("b")?.querySelector(".bookmarks__card-title")?.textContent).toBe("Bookmark b");
	});

	it("a click on the card opens the bookmark's detail", async () => {
		const { onOpenDetail } = await renderList([bookmark("a"), bookmark("b")]);
		await act(async () => {
			cardFor("b")
				?.querySelector(".bookmarks__card-domain")
				?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		});
		expect(onOpenDetail).toHaveBeenCalledWith("b");
	});

	it("follows the live list: a bookmark added upstream appears", async () => {
		await renderList([bookmark("a")]);
		await renderList([bookmark("a"), bookmark("c")]);
		expect(cardFor("c")).not.toBeNull();
	});

	it("right-click opens the shared object menu resolved for that bookmark", async () => {
		const { resolved } = await renderList([bookmark("a"), bookmark("b")]);
		expect(resolved).not.toHaveBeenCalled();
		const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
		await act(async () => {
			cardFor("b")?.querySelector(".bookmarks__card-title")?.dispatchEvent(event);
			await Promise.resolve();
		});
		expect(resolved).toHaveBeenCalledWith("b");
		expect(event.defaultPrevented).toBe(true);
	});

	it("right-click is inert in preview mode (no menu context)", async () => {
		const { resolved } = await renderList([bookmark("a")], vi.fn(), () => null);
		const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
		await act(async () => {
			cardFor("a")?.dispatchEvent(event);
			await Promise.resolve();
		});
		expect(resolved).toHaveBeenCalledWith("a");
		expect(event.defaultPrevented).toBe(false);
	});
});

describe("BookmarkBoard", () => {
	async function renderBoard(
		bookmarks: Bookmark[],
		grouping: BookmarkGrouping,
		onReorderLane = vi.fn(),
	) {
		await act(async () => {
			root.render(
				<BrainstormMenuProvider>
					<BookmarkBoard
						bookmarks={bookmarks}
						surface={BookmarkSurface.Tags}
						grouping={grouping}
						tagOrder={[]}
						displayedTagOrderRef={{ current: [] }}
						labels={LABELS}
						onOpenDetail={() => {}}
						menuContextFor={(id) => () => menuFor(id)}
						mutateBookmark={() => {}}
						onReorderLane={onReorderLane}
					/>
				</BrainstormMenuProvider>,
			);
		});
		await settle();
		return { onReorderLane };
	}

	const heads = () =>
		[...host.querySelectorAll<HTMLElement>(".fg-board-head[data-group-header]")].map(
			(head) => head.dataset.groupHeader,
		);

	it("Tags: one lane per tag, busiest first, Untagged last; a card sits in every lane it is tagged with", async () => {
		await renderBoard(
			[bookmark("x", ["a", "b"]), bookmark("y", ["b"]), bookmark("z")],
			BookmarkGrouping.Tags,
		);
		expect(heads()).toEqual(["b", "a", EMPTY_GROUP]);
		expect(host.textContent).toContain("#b");
		expect(host.textContent).toContain("Untagged");
		expect(host.querySelectorAll('.bookmarks__card[data-entity-id="x"]')).toHaveLength(2);
		expect(host.querySelector(".bookmarks__board--tags")).not.toBeNull();
	});

	it("Domain: read-only lanes from the bookmarks' hosts, unknown hosts last under their own heading", async () => {
		await renderBoard(
			[
				bookmark("x"),
				{ ...bookmark("y"), url: "https://x.example.test/other" },
				{ ...bookmark("z"), url: "not a url" },
			],
			BookmarkGrouping.Domain,
		);
		expect(heads()).toHaveLength(2);
		expect(host.textContent).toContain("x.example.test");
		expect(host.textContent).toContain("Unknown domain");
		expect(host.querySelectorAll(".bookmarks__card")).toHaveLength(3);
		expect(host.querySelector(".bookmarks__board--tags")).toBeNull();
	});

	it("a tag lane dropped on another lane's head reorders the lanes", async () => {
		const { onReorderLane } = await renderBoard(
			[bookmark("x", ["a"]), bookmark("y", ["b"]), bookmark("z", ["b"])],
			BookmarkGrouping.Tags,
		);
		const target = host.querySelector('.fg-board-head[data-group-header="a"]');
		const dataTransfer = {
			types: [LANE_DND_TYPE],
			getData: (type: string) => (type === LANE_DND_TYPE ? "b" : ""),
			dropEffect: "move",
		};
		await act(async () => {
			for (const type of ["dragenter", "dragover", "drop"]) {
				const event = new Event(type, { bubbles: true, cancelable: true });
				Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
				target?.dispatchEvent(event);
			}
		});
		expect(onReorderLane).toHaveBeenCalledWith("b", "a");
	});
});
