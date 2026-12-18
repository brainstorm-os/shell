import { describe, expect, it } from "vitest";
import type { EntityRow } from "../logic/in-memory-entities";
import { GalleryCoverSource } from "../types/list-view";
import { coverUrlFor, paintToImageUrl, safeColour } from "./covers";

const tokens: Record<string, string> = { "--accent": "#3366ff", "--evil": "red; x" };
const read = (name: string) => tokens[name] ?? "";

const entity = (properties: Record<string, unknown>): EntityRow => ({
	id: "ent_A",
	type: "brainstorm/Object/v1",
	properties,
	createdAt: 1,
	updatedAt: 1,
	deletedAt: null,
});

describe("covers", () => {
	it("keeps plain colours and resolves theme tokens", () => {
		expect(safeColour("#a1b2c3", read)).toBe("#a1b2c3");
		expect(safeColour("rgb(1, 2, 3)", read)).toBe("rgb(1, 2, 3)");
		expect(safeColour("var(--accent)", read)).toBe("#3366ff");
	});

	it("drops anything that is not a plain colour", () => {
		for (const bad of ["red", "var(--evil)", "url(x)", '#fff"/><script>', "var(--x, red)"]) {
			expect(safeColour(bad, read)).toBeNull();
		}
		expect(paintToImageUrl("linear-gradient(135deg, #fff, url(x))", read)).toBeNull();
	});

	it("turns the cover gradient into an SVG data URL", () => {
		const url = paintToImageUrl("linear-gradient(135deg, #f5cdb6, #e0815f)", read);
		expect(url?.startsWith("data:image/svg+xml,")).toBe(true);
		expect(decodeURIComponent(url ?? "")).toContain('stop-color="#e0815f"');
	});

	it("gives every card the seeded band unless the view turns covers off", () => {
		expect(
			coverUrlFor(entity({}), { coverSource: undefined, coverProperty: null, firstMedia: null }, read),
		).toMatch(/^data:image\/svg\+xml,/);
		expect(
			coverUrlFor(
				entity({}),
				{ coverSource: GalleryCoverSource.None, coverProperty: null, firstMedia: null },
				read,
			),
		).toBeNull();
		expect(
			coverUrlFor(
				entity({}),
				{
					coverSource: GalleryCoverSource.FirstMedia,
					coverProperty: null,
					firstMedia: "brainstorm://media/a.png",
				},
				read,
			),
		).toBe("brainstorm://media/a.png");
	});
});
