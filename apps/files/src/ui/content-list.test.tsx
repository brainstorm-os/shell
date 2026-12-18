// @vitest-environment jsdom
/**
 * The folder-contents list on fancy-grid (Grid-5): the Files row drawn in the
 * grid's list and gallery layouts, the store's selection driven by click and
 * arrows, Enter / double-click opening, rows dragging out natively (BS-7) and
 * onto folders, OS files still uploading, group sections, and the empty state.
 */

import { stubGridLayout } from "@brainstorm-os/sdk/fancy-grid/testing";
import { act, useState } from "react";
import { type Mock, afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_FILE_FILTERS } from "../logic/filters";
import { RenameStatus } from "../logic/rename";
import { SelectionModifier } from "../logic/selection";
import type { FilesStore } from "../store/use-files-store";
import { mountGrid, settle, unmountGrids } from "../test/grid-harness";
import { type Entity, FILE_TYPE, FOLDER_TYPE } from "../types/entity";
import { TileSize, ViewMode } from "../view-mode";
import { ContentList } from "./content-list";

const DND_MIME = "application/x-brainstorm-entity";

beforeAll(() => {
	stubGridLayout();
	globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0) as unknown as number;
});
afterEach(unmountGrids);
afterAll(() => {
	vi.restoreAllMocks();
});

function entity(id: string, name: string, type: Entity["type"] = FILE_TYPE): Entity {
	return {
		id,
		type,
		properties: type === FOLDER_TYPE ? { name, members: [] } : { name, size: 1024 },
		createdAt: 0,
		updatedAt: 0,
		deletedAt: null,
	} as Entity;
}

const FOLDER = entity("f1", "Projects", FOLDER_TYPE);
const NOTES = entity("e1", "notes.txt");
const PHOTO = entity("e2", "photo.png");
const ROWS = [FOLDER, NOTES, PHOTO];

type Section = { key: string; label: string; startIndex: number; count: number };

type Spies = {
	selectRow: Mock<(id: string, modifier: SelectionModifier) => void>;
	moveIds: Mock<(sourceId: string, destId: string, ids: string[]) => { ok: boolean }>;
	copyIds: Mock<(destId: string, ids: string[]) => { ok: boolean }>;
	uploadDroppedFiles: Mock<(files: File[]) => Promise<void>>;
	newFolder: Mock<() => void>;
	onOpen: Mock<(entity: Entity) => void>;
};

function spies(): Spies {
	return {
		selectRow: vi.fn(),
		moveIds: vi.fn(() => ({ ok: true })),
		copyIds: vi.fn(() => ({ ok: true })),
		uploadDroppedFiles: vi.fn(async () => {}),
		newFolder: vi.fn(),
		onOpen: vi.fn(),
	};
}

function Harness({
	rows,
	mode,
	sections,
	spy,
}: {
	rows: Entity[];
	mode: ViewMode;
	sections: Section[] | null;
	spy: Spies;
}) {
	const [selection, setSelection] = useState<{ selected: Set<string>; anchorId: string | null }>({
		selected: new Set(),
		anchorId: null,
	});
	const store = {
		viewMode: mode,
		tileSize: TileSize.Medium,
		visibleRows: rows,
		visibleSections: sections,
		selection,
		selectRow: (id: string, modifier: SelectionModifier) => {
			spy.selectRow(id, modifier);
			setSelection((prev) => {
				if (modifier !== SelectionModifier.Toggle) return { selected: new Set([id]), anchorId: id };
				const selected = new Set(prev.selected);
				selected.add(id);
				return { selected, anchorId: id };
			});
		},
		nav: { current: "root" },
		rename: { status: RenameStatus.Idle },
		listColumns: [],
		openerForType: () => null,
		uploadDroppedFiles: spy.uploadDroppedFiles,
		moveIds: spy.moveIds,
		copyIds: spy.copyIds,
		addMembers: vi.fn(),
		filters: DEFAULT_FILE_FILTERS,
		duplicatesActive: false,
		searchQuery: "",
		clearFilters: vi.fn(),
		newFolder: spy.newFolder,
	} as unknown as FilesStore;
	return (
		<ContentList
			store={store}
			runtime={undefined}
			onOpen={spy.onOpen}
			onCollision={() => {}}
			onCycle={() => {}}
			onEditIcon={() => {}}
			onEditCover={() => {}}
			onMoveTo={() => {}}
			onSaveToDisk={undefined}
		/>
	);
}

async function mount(
	options: { rows?: Entity[]; mode?: ViewMode; sections?: Section[] | null } = {},
) {
	const spy = spies();
	const handle = await mountGrid(
		<Harness
			rows={options.rows ?? ROWS}
			mode={options.mode ?? ViewMode.List}
			sections={options.sections ?? null}
			spy={spy}
		/>,
	);
	await settle();
	return { ...handle, spy };
}

function rows(): HTMLElement[] {
	return Array.from(document.querySelectorAll<HTMLElement>('[data-testid="content-row"]'));
}

function row(id: string): HTMLElement {
	const el = document.querySelector<HTMLElement>(`[data-testid="content-row"][data-id="${id}"]`);
	if (!el) throw new Error(`no row ${id}`);
	return el;
}

function line(id: string): HTMLElement {
	const el = row(id).closest<HTMLElement>("[data-line]");
	if (!el) throw new Error(`no grid line for ${id}`);
	return el;
}

function grid(): HTMLElement {
	const el = document.querySelector<HTMLElement>('[data-testid="content-list"] [role="grid"]');
	if (!el) throw new Error("no grid");
	return el;
}

async function key(target: HTMLElement, init: KeyboardEventInit) {
	const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
	await act(async () => {
		target.dispatchEvent(event);
	});
	return event;
}

function fakeTransfer(types: string[], data: Record<string, string> = {}, files: File[] = []) {
	const store = { ...data };
	return {
		get types() {
			return Array.from(new Set([...types, ...Object.keys(store)]));
		},
		files,
		items: [],
		effectAllowed: "all",
		dropEffect: "none",
		setData: (type: string, value: string) => {
			store[type] = value;
		},
		getData: (type: string) => store[type] ?? "",
		setDragImage: vi.fn(),
	};
}

async function drag(
	target: HTMLElement,
	type: string,
	dataTransfer: ReturnType<typeof fakeTransfer>,
	init: MouseEventInit = {},
) {
	const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
	Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
	await act(async () => {
		target.dispatchEvent(event);
	});
	return event;
}

describe("ContentList", () => {
	it("draws every entity as a Files row inside the grid's list layout", async () => {
		const handle = await mount();
		const list = document.querySelector('[data-testid="content-list"]');
		expect(list?.getAttribute("data-view-mode")).toBe(ViewMode.List);
		expect(grid().getAttribute("aria-label")).toBe("Folder contents");
		expect(rows().map((r) => r.querySelector(".content-row__name")?.textContent)).toEqual([
			"Projects",
			"notes.txt",
			"photo.png",
		]);
		expect(row("f1").dataset.folder).toBe("true");
		expect(row("e1").dataset.folder).toBeUndefined();
		await handle.unmount();
	});

	it("a click selects the row through the store; a modifier click extends it", async () => {
		const handle = await mount();
		await act(async () => {
			row("e1").click();
		});
		expect(handle.spy.selectRow).toHaveBeenCalledWith("e1", SelectionModifier.None);
		expect(row("e1").dataset.selected).toBe("true");
		expect(document.activeElement).toBe(grid());
		await act(async () => {
			row("e2").dispatchEvent(new MouseEvent("click", { bubbles: true, metaKey: true }));
		});
		expect(handle.spy.selectRow).toHaveBeenLastCalledWith("e2", SelectionModifier.Toggle);
		expect(row("e1").dataset.selected).toBe("true");
		expect(row("e2").dataset.selected).toBe("true");
		await handle.unmount();
	});

	it("arrows move the selection and Enter opens the row under the cursor", async () => {
		const handle = await mount();
		await act(async () => {
			row("f1").click();
		});
		await key(grid(), { key: "ArrowDown" });
		expect(handle.spy.selectRow).toHaveBeenLastCalledWith("e1", SelectionModifier.None);
		expect(row("e1").dataset.selected).toBe("true");
		const enter = await key(grid(), { key: "Enter" });
		expect(enter.defaultPrevented).toBe(true);
		expect(handle.spy.onOpen).toHaveBeenCalledWith(NOTES);
		await handle.unmount();
	});

	it("Enter with nothing under the cursor falls through to the app's bindings", async () => {
		const handle = await mount();
		const enter = await key(grid(), { key: "Enter" });
		expect(enter.defaultPrevented).toBe(false);
		expect(handle.spy.onOpen).not.toHaveBeenCalled();
		await handle.unmount();
	});

	it("a double-click opens", async () => {
		const handle = await mount();
		await act(async () => {
			row("e2").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
		});
		expect(handle.spy.onOpen).toHaveBeenCalledWith(PHOTO);
		await handle.unmount();
	});

	it("a row drags out natively carrying the selected ids (BS-7)", async () => {
		const handle = await mount();
		await act(async () => {
			row("e1").click();
		});
		await act(async () => {
			row("e2").dispatchEvent(new MouseEvent("click", { bubbles: true, metaKey: true }));
		});
		const target = row("e2");
		await act(async () => {
			target.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
		});
		expect(line("e2").draggable).toBe(true);
		const transfer = fakeTransfer([]);
		const start = await drag(line("e2"), "dragstart", transfer);
		expect(start.defaultPrevented).toBe(false);
		expect(JSON.parse(transfer.getData(DND_MIME))).toEqual({ ids: ["e1", "e2"], sourceId: "root" });
		expect(transfer.getData("text/plain")).toBe("photo.png");
		expect(transfer.effectAllowed).toBe("copyMove");
		expect(transfer.setDragImage).toHaveBeenCalled();
		await handle.unmount();
	});

	it("a row dropped on a folder moves, or with Alt copies", async () => {
		const handle = await mount();
		const payload = JSON.stringify({ ids: ["e1", "f1"], sourceId: "root" });
		const over = await drag(row("f1"), "dragover", fakeTransfer([DND_MIME], { [DND_MIME]: payload }));
		expect(over.defaultPrevented).toBe(true);
		expect(line("f1").hasAttribute("data-drop-target")).toBe(true);
		await drag(row("f1"), "drop", fakeTransfer([DND_MIME], { [DND_MIME]: payload }));
		expect(handle.spy.moveIds).toHaveBeenCalledWith("root", "f1", ["e1"]);

		await drag(row("f1"), "dragover", fakeTransfer([DND_MIME], { [DND_MIME]: payload }), {
			altKey: true,
		});
		await drag(row("f1"), "drop", fakeTransfer([DND_MIME], { [DND_MIME]: payload }), {
			altKey: true,
		});
		expect(handle.spy.copyIds).toHaveBeenCalledWith("f1", ["e1"]);

		await drag(row("e2"), "drop", fakeTransfer([DND_MIME], { [DND_MIME]: payload }));
		expect(handle.spy.moveIds).toHaveBeenCalledTimes(1);
		await handle.unmount();
	});

	it("files dragged in from the OS upload through the content area", async () => {
		const handle = await mount();
		const file = new File(["x"], "dropped.txt");
		const list = document.querySelector<HTMLElement>('[data-testid="content-list"]');
		if (!list) throw new Error("no list");
		await drag(row("e1"), "dragenter", fakeTransfer(["Files"], {}, [file]));
		expect(list.dataset.osDrop).toBe("true");
		await drag(row("e1"), "drop", fakeTransfer(["Files"], {}, [file]));
		expect(handle.spy.uploadDroppedFiles).toHaveBeenCalledWith([file]);
		expect(handle.spy.moveIds).not.toHaveBeenCalled();
		await handle.unmount();
	});

	it("groups the list into the store's sections, in its order", async () => {
		const handle = await mount({
			sections: [
				{ key: "folders", label: "Folders", startIndex: 0, count: 1 },
				{ key: "files", label: "Files", startIndex: 1, count: 2 },
			],
		});
		const headers = Array.from(document.querySelectorAll("[data-group-header]")).map(
			(h) => h.querySelector(".fg-group-toggle")?.textContent,
		);
		expect(headers.map((h) => h?.replace(/\d+$/, "").trim())).toEqual(["Folders", "Files"]);
		expect(rows()).toHaveLength(3);
		await handle.unmount();
	});

	it("tile modes draw the same rows as gallery cards", async () => {
		const handle = await mount({ mode: ViewMode.Gallery });
		expect(document.querySelector('[data-testid="content-list"] .fg-gallery')).not.toBeNull();
		expect(rows().map((r) => r.dataset.viewMode)).toEqual([
			ViewMode.Gallery,
			ViewMode.Gallery,
			ViewMode.Gallery,
		]);
		await act(async () => {
			row("f1").click();
		});
		await key(grid(), { key: "ArrowRight" });
		expect(handle.spy.selectRow).toHaveBeenLastCalledWith("e1", SelectionModifier.None);
		await handle.unmount();
	});

	it("an empty folder shows the new-folder empty state, still an upload zone", async () => {
		const handle = await mount({ rows: [] });
		expect(document.querySelector('[data-testid="content-list"]')).toBeNull();
		const empty = document.querySelector<HTMLElement>('[data-testid="content-empty"]');
		expect(empty?.dataset.osDrop).toBe("false");
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="content-empty-new-folder"]')?.click();
		});
		expect(handle.spy.newFolder).toHaveBeenCalledTimes(1);
		await handle.unmount();
	});
});
