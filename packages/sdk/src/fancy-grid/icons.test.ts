import { GridIcon } from "@react-fancy-grid/core/types";
import { describe, expect, it } from "vitest";
import { BRAINSTORM_GRID_ICONS, GRID_ICONS_ON_PACKAGE_DEFAULT, GRID_ICON_NAMES } from "./icons";

describe("fancy-grid icons", () => {
	it("decides every GridIcon: an SDK glyph or the package default, never both", () => {
		const mapped = new Set(Object.keys(GRID_ICON_NAMES));
		const onDefault = new Set<string>(GRID_ICONS_ON_PACKAGE_DEFAULT);
		const undecided = Object.values(GridIcon).filter(
			(icon) => !mapped.has(icon) && !onDefault.has(icon),
		);
		const both = [...mapped].filter((icon) => onDefault.has(icon));
		expect(undecided).toEqual([]);
		expect(both).toEqual([]);
	});

	it("hands the grid one IconParam per mapped glyph", () => {
		expect(Object.keys(BRAINSTORM_GRID_ICONS).sort()).toEqual(Object.keys(GRID_ICON_NAMES).sort());
		for (const param of Object.values(BRAINSTORM_GRID_ICONS)) {
			expect(typeof (param as { icon: unknown }).icon).toBe("function");
		}
	});

	it("shares one icon component per SDK glyph", () => {
		expect(BRAINSTORM_GRID_ICONS[GridIcon.SortDesc]).toBe(BRAINSTORM_GRID_ICONS[GridIcon.Dropdown]);
	});
});
