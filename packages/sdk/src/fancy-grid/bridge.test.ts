// @vitest-environment jsdom
import { type GridConfig, type GridCtx, GridIcon } from "@react-fancy-grid/core/types";
import { afterEach, describe, expect, it, vi } from "vitest";

const openObjectMenu = vi.fn(async () => {});
vi.mock("../object-menu", () => ({ openObjectMenu }));

const { objectMenuOnContextMenu, withBrainstormGrid } = await import("./bridge");
const { BRAINSTORM_GRID_ICONS } = await import("./icons");

type Row = { id: string };
const ctx = {} as GridCtx<Row>;
const base = { id: "t", properties: [] } as unknown as GridConfig<Row>;
const menuOptions = { target: { entityId: "e1" } } as never;

function rightClick(): MouseEvent {
	return new MouseEvent("contextmenu", { clientX: 40, clientY: 60, cancelable: true });
}

afterEach(() => openObjectMenu.mockClear());

describe("objectMenuOnContextMenu", () => {
	it("opens the shared object menu at the cursor and stops the grid's own menu", () => {
		const event = rightClick();
		const handled = objectMenuOnContextMenu<Row>(() => menuOptions)([{ id: "a" }], event, ctx);
		expect(handled).toBe(true);
		expect(event.defaultPrevented).toBe(true);
		expect(openObjectMenu).toHaveBeenCalledWith({ x: 40, y: 60 }, menuOptions);
	});

	it("leaves the grid's own row menu when the host has no menu for the records", () => {
		const event = rightClick();
		const resolve = vi.fn(() => null);
		const records = [{ id: "a" }, { id: "b" }];
		expect(objectMenuOnContextMenu<Row>(resolve)(records, event, ctx)).toBe(false);
		expect(resolve).toHaveBeenCalledWith(records, ctx);
		expect(event.defaultPrevented).toBe(false);
		expect(openObjectMenu).not.toHaveBeenCalled();
	});

	it("reports a menu that fails to open instead of leaving an unhandled rejection", async () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		openObjectMenu.mockRejectedValueOnce(new Error("boom"));
		objectMenuOnContextMenu<Row>(() => menuOptions)([{ id: "a" }], rightClick(), ctx);
		await vi.waitFor(() => expect(error).toHaveBeenCalled());
		error.mockRestore();
	});
});

describe("withBrainstormGrid", () => {
	it("adds the SDK icons, keeping the host's own", () => {
		const own = { icon: () => null };
		const config = withBrainstormGrid<Row>({ ...base, icons: { [GridIcon.Search]: own } });
		expect(config.icons?.[GridIcon.Search]).toBe(own);
		expect(config.icons?.[GridIcon.Delete]).toBe(BRAINSTORM_GRID_ICONS[GridIcon.Delete]);
	});

	it("layers the host's strings over the locale pack, and sets none for English", () => {
		expect(withBrainstormGrid<Row>(base).locale).toBeUndefined();
		const config = withBrainstormGrid<Row>(
			{ ...base, locale: { search: "Find" } },
			{ locale: { search: "Suchen", filter: "Filtern" } },
		);
		expect(config.locale).toEqual({ search: "Find", filter: "Filtern" });
	});

	it("wires the object menu without replacing a host handler or other lifecycle hooks", () => {
		const onRecordOpen = vi.fn();
		const wired = withBrainstormGrid<Row>(
			{ ...base, lifecycle: { onRecordOpen } },
			{ recordMenu: () => menuOptions },
		);
		expect(wired.lifecycle?.onRecordOpen).toBe(onRecordOpen);
		expect(wired.lifecycle?.onRecordContextMenu).toBeTypeOf("function");

		const own = vi.fn(() => true);
		const kept = withBrainstormGrid<Row>(
			{ ...base, lifecycle: { onRecordContextMenu: own } },
			{ recordMenu: () => menuOptions },
		);
		expect(kept.lifecycle?.onRecordContextMenu).toBe(own);
	});

	it("leaves the config it was given untouched", () => {
		const config = { ...base };
		withBrainstormGrid<Row>(config, { recordMenu: () => menuOptions });
		expect(config).toEqual(base);
	});
});
