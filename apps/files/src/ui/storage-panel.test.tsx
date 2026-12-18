// @vitest-environment jsdom
/**
 * The Storage inventory on fancy-grid (Grid-3): one row per stored blob with
 * its kind and size, an upload bound to a File entity opening in Preview from
 * its row or from its name button (the keyboard path), everything else inert.
 */

import { type StoredAsset, StoredAssetKind } from "@brainstorm-os/sdk-types";
import { stubGridLayout } from "@brainstorm-os/sdk/fancy-grid/testing";
import { act } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { gridCell, gridRows, mountGrid, settle } from "../test/grid-harness";
import { StoragePanel } from "./storage-panel";

beforeAll(() => stubGridLayout());
afterAll(() => {
	vi.restoreAllMocks();
});

function asset(overrides: Partial<StoredAsset>): StoredAsset {
	return {
		id: "a1",
		kind: StoredAssetKind.Upload,
		name: "report.pdf",
		mime: "application/pdf",
		sizeBytes: 2048,
		url: "brainstorm://asset/a1",
		...overrides,
	} as StoredAsset;
}

const UPLOAD = asset({ id: "a1", name: "report.pdf", entityId: "file-1" });
const COVER = asset({
	id: "c1",
	kind: StoredAssetKind.Cover,
	name: "cover.png",
	mime: "image/png",
	sizeBytes: -1,
});

async function mount(items: StoredAsset[], onOpen = vi.fn()) {
	const handle = await mountGrid(
		<StoragePanel loadInventory={async () => items} onOpen={onOpen} onClose={() => {}} />,
	);
	await settle();
	return handle;
}

describe("StoragePanel", () => {
	it("lists every stored blob with its kind and size, and the running total", async () => {
		const handle = await mount([UPLOAD, COVER]);
		const panel = document.querySelector('[data-testid="storage-panel"]') ?? handle.container;
		expect(panel.textContent).toContain("2 items · 2.0 KB");
		const rows = gridRows(panel);
		expect(rows).toHaveLength(2);
		expect(gridCell(rows[0], "name")?.textContent).toBe("report.pdf");
		expect(gridCell(rows[0], "kind")?.textContent).toBe("File");
		expect(gridCell(rows[0], "sizeBytes")?.textContent).toBe("2.0 KB");
		expect(gridCell(rows[1], "kind")?.textContent).toBe("Cover");
		expect(gridCell(rows[1], "sizeBytes")?.textContent).toBe("—");
		expect(rows[1]?.querySelector("img.storage-row__thumb")?.getAttribute("src")).toBe(COVER.url);
		await handle.unmount();
	});

	it("an upload bound to a File opens in Preview from its name button", async () => {
		const onOpen = vi.fn();
		const handle = await mount([UPLOAD, COVER], onOpen);
		const rows = gridRows(document);
		const open = rows[0]?.querySelector<HTMLButtonElement>("button.storage-row__open");
		expect(open?.title).toBe("Open in Preview");
		expect(rows[1]?.querySelector("button.storage-row__open")).toBeNull();
		await act(async () => {
			open?.click();
		});
		expect(onOpen).toHaveBeenCalledTimes(1);
		expect(onOpen).toHaveBeenCalledWith(UPLOAD);
		await handle.unmount();
	});

	it("a click on the row opens an openable upload and leaves the rest inert", async () => {
		const onOpen = vi.fn();
		const handle = await mount([UPLOAD, COVER], onOpen);
		const [upload, cover] = gridRows(document);
		await act(async () => {
			gridCell(cover, "kind")?.click();
		});
		expect(onOpen).not.toHaveBeenCalled();
		await act(async () => {
			gridCell(upload, "kind")?.click();
		});
		expect(onOpen).toHaveBeenCalledWith(UPLOAD);
		await handle.unmount();
	});

	it("says so when nothing uses storage, with no table", async () => {
		const handle = await mount([]);
		expect(document.body.textContent).toContain("Nothing is using vault storage yet.");
		expect(document.querySelector(".storage-table")).toBeNull();
		await handle.unmount();
	});
});
