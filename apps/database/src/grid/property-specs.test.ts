import {
	AGENT_PROVENANCE_PROPERTY_KEY,
	DateGranularity,
	type Dictionary,
	type PropertyDef,
	PropertyFormat,
	ValueType,
} from "@brainstorm-os/sdk-types";
import {
	EMPTY_GROUP,
	PropertyKind,
	type PropertySpec,
	type RecordPatch,
	groupIdsOf,
	moveToGroup,
} from "@brainstorm-os/sdk/fancy-grid";
import { chipColours } from "@brainstorm-os/sdk/property-ui/pure";
import { describe, expect, it } from "vitest";
import { TITLE_COLUMN_ID } from "../logic/column-layout";
import type { EntityRow } from "../logic/in-memory-entities";
import {
	LockedRecordError,
	keepStoredYear,
	reorderedIds,
	storedPatches,
	yearlyOccurrence,
} from "./database-grid";
import { type PropertySpecInput, buildPropertySpecs, optionOf, toEpochMs } from "./property-specs";

function row(id: string, properties: Record<string, unknown>): EntityRow {
	return { id, type: "brainstorm/Task/v1", properties, createdAt: 1, updatedAt: 1, deletedAt: null };
}

const def = (key: string, extra: Partial<PropertyDef>): PropertyDef => ({
	key,
	name: key,
	icon: null,
	valueType: ValueType.Text,
	...extra,
});

const tagsDict: Dictionary = {
	id: "dict_tags",
	name: "Tags",
	items: [
		{ id: "t_red", label: "Red", icon: null, sortIndex: 1, colour: "#ff0000" },
		{
			id: "t_bad",
			label: "Bad",
			icon: null,
			sortIndex: 2,
			colour: "red); background: url(https://x)",
		},
		{ id: "t_token", label: "Token", icon: null, sortIndex: 3, colour: "accent" },
		{ id: "t_old", label: "Old", icon: null, sortIndex: 0, archivedAt: 5 },
	],
};

const catalog: PropertyDef[] = [
	def("status", { vocabulary: { dictionaryId: "dict_tags" } }),
	def("tags", { vocabulary: { dictionaryId: "dict_tags" }, count: { min: 0, max: 10 } }),
	def("due", { valueType: ValueType.Date, granularity: DateGranularity.DateTime }),
	def("points", { valueType: ValueType.Number }),
	def("done", { valueType: ValueType.Boolean }),
	def("site", { format: PropertyFormat.Url }),
	def("notes", { valueType: ValueType.RichText }),
	def("owner", { valueType: ValueType.EntityRef, allowedTypes: ["brainstorm/Person/v1"] }),
	def("total", { valueType: ValueType.Number, format: PropertyFormat.Formula }),
];

function input(overrides: Partial<PropertySpecInput> = {}): PropertySpecInput {
	const rows = overrides.rows ?? [row("a", { name: "Alpha", tags: ["t_red", "t_token"] })];
	return {
		columns: [
			{ propertyId: "status", visible: true },
			{ propertyId: "tags", visible: true },
			{ propertyId: "due", visible: true },
			{ propertyId: "points", visible: true },
			{ propertyId: "done", visible: true },
			{ propertyId: "site", visible: true },
			{ propertyId: "notes", visible: true },
			{ propertyId: "owner", visible: true },
			{ propertyId: "total", visible: true },
			{ propertyId: AGENT_PROVENANCE_PROPERTY_KEY, visible: true },
			{ propertyId: "createdAt", visible: true },
			{ propertyId: "calc", visible: true, formula: { expression: "{points} * 2", name: "Double" } },
		],
		extraKeys: [],
		rows,
		byId: new Map(rows.map((r) => [r.id, r] as const)),
		catalog,
		dictionaries: { dict_tags: tagsDict },
		displayName: (key) => key,
		...overrides,
	};
}

const specOf = (specs: PropertySpec<EntityRow>[], key: string): PropertySpec<EntityRow> => {
	const spec = specs.find((s) => s.key === key);
	if (!spec) throw new Error(`no spec ${key}`);
	return spec;
};

const isReadonly = (spec: PropertySpec<EntityRow>, r: EntityRow): boolean =>
	typeof spec.readonly === "function" ? spec.readonly(r) : spec.readonly === true;

describe("buildPropertySpecs", () => {
	it("maps each value type to its grid kind", () => {
		const { specs } = buildPropertySpecs(input());
		const kinds = Object.fromEntries(specs.map((s) => [s.key, s.kind]));
		expect(kinds).toMatchObject({
			[TITLE_COLUMN_ID]: PropertyKind.Text,
			status: PropertyKind.Select,
			tags: PropertyKind.MultiSelect,
			due: PropertyKind.Date,
			points: PropertyKind.Number,
			done: PropertyKind.Checkbox,
			site: PropertyKind.Url,
			notes: PropertyKind.LongText,
			owner: PropertyKind.Reference,
			total: PropertyKind.Custom,
			calc: PropertyKind.Custom,
			[AGENT_PROVENANCE_PROPERTY_KEY]: PropertyKind.Custom,
			createdAt: PropertyKind.Custom,
		});
		expect(specOf(specs, TITLE_COLUMN_ID).primary).toBe(true);
		expect(specOf(specs, "calc").name).toBe("Double");
	});

	it("paints a hex option as the shared chip tint, never as a solid fill", () => {
		// A solid accent under the theme's text colour fails contrast on dark
		// themes (white on amber is ~2:1); the chip tint holds on every theme.
		expect(optionOf({ id: "a", label: "A", icon: null, sortIndex: 0, colour: "#00ff00" }).color).toBe(
			chipColours("#00ff00").background,
		);
		const { specs } = buildPropertySpecs(input());
		const status = specOf(specs, "status");
		if (status.kind !== PropertyKind.Select) throw new Error();
		const options =
			typeof status.options === "function" ? status.options({} as never) : status.options;
		expect(options.map((o) => [o.id, o.color])).toEqual([
			["t_red", chipColours("#ff0000").background],
			["t_bad", undefined],
			["t_token", undefined],
			["t_old", undefined],
		]);
	});

	it("reads an option's accent only when it is a hex", () => {
		const { accentOf } = buildPropertySpecs(input());
		expect(accentOf("status", "t_red")).toBe("#ff0000");
		expect(accentOf("status", "t_bad")).toBeUndefined();
		expect(accentOf("status", "t_token")).toBeUndefined();
		expect(accentOf("status", "missing")).toBeUndefined();
		expect(accentOf("unknown", "t_red")).toBeUndefined();
	});

	it("writes each kind back in the stored shape", () => {
		const { writeValue } = buildPropertySpecs(input());
		expect(writeValue(TITLE_COLUMN_ID, "  Renamed ")).toEqual(["name", "Renamed"]);
		expect(writeValue("due", "2026-03-01T10:00:00.000Z")).toEqual([
			"due",
			Date.parse("2026-03-01T10:00:00.000Z"),
		]);
		expect(writeValue("due", null)).toEqual(["due", null]);
		expect(writeValue("tags", ["t_red"])).toEqual(["tags", ["t_red"]]);
		expect(writeValue("status", "")).toEqual(["status", null]);
		expect(writeValue("points", "1,200")).toEqual(["points", 1200]);
		expect(writeValue("done", true)).toEqual(["done", true]);
		expect(writeValue("notes", "hello")).toEqual(["notes", { text: "hello" }]);
		expect(writeValue("owner", ["p1", "p2"])).toEqual(["owner", "p1"]);
	});

	it("refuses to write computed, reserved and system keys", () => {
		const { writeValue, specs } = buildPropertySpecs(input());
		const r = row("a", {});
		for (const key of ["calc", "total", AGENT_PROVENANCE_PROPERTY_KEY, "createdAt", "nope"]) {
			expect(writeValue(key, "x")).toBeNull();
		}
		for (const key of ["calc", "total", AGENT_PROVENANCE_PROPERTY_KEY, "createdAt"]) {
			expect(isReadonly(specOf(specs, key), r)).toBe(true);
		}
	});

	it("makes a locked record read-only", () => {
		const unlocked = row("u", {});
		const locked = row("l", { locked: true });
		const { specs } = buildPropertySpecs(input());
		for (const spec of specs) {
			expect(isReadonly(spec, locked)).toBe(true);
		}
		expect(isReadonly(specOf(specs, "points"), unlocked)).toBe(false);
	});

	it("keeps rich text with structure read-only so plain editing cannot flatten it", () => {
		const { specs } = buildPropertySpecs(input());
		const notes = specOf(specs, "notes");
		expect(isReadonly(notes, row("a", { notes: { text: "x", state: { root: {} } } }))).toBe(true);
		expect(isReadonly(notes, row("b", { notes: { text: "x" } }))).toBe(false);
	});

	it("reads dates as epoch ms whatever shape they were stored in", () => {
		expect(toEpochMs(5)).toBe(5);
		expect(toEpochMs({ at: 7, granularity: DateGranularity.Date })).toBe(7);
		expect(toEpochMs("2026-01-02")).toBe(Date.parse("2026-01-02"));
		expect(toEpochMs("nonsense")).toBeNull();
	});

	it("offers a select-like text column as a select of its values, and leaves prose as text", () => {
		const rows = [
			row("a", { stage: "Lead" }),
			row("b", { stage: "Won" }),
			row("c", { stage: "Lead" }),
		];
		const { specs, writeValue } = buildPropertySpecs(
			input({
				rows,
				catalog: [],
				columns: [
					{ propertyId: "stage", visible: true },
					{ propertyId: "summary", visible: true },
				],
			}),
		);
		expect(specOf(specs, "stage").kind).toBe(PropertyKind.Select);
		expect(writeValue("stage", "Lost")).toEqual(["stage", "Lost"]);
		const prose = buildPropertySpecs(
			input({
				rows: [row("a", { summary: "one" }), row("b", { summary: "two" })],
				catalog: [],
				columns: [{ propertyId: "summary", visible: true }],
			}),
		);
		expect(specOf(prose.specs, "summary").kind).toBe(PropertyKind.Text);
	});

	it("creates a new option in the property's dictionary", async () => {
		const saved: Dictionary[] = [];
		const { specs } = buildPropertySpecs(input({ saveDictionary: async (d) => void saved.push(d) }));
		const status = specOf(specs, "status");
		if (status.kind !== PropertyKind.Select || !status.onOptionCreate) throw new Error();
		const option = await status.onOptionCreate("Blue", {} as never);
		expect(option.name).toBe("Blue");
		expect(saved[0]?.items.map((i) => i.label)).toContain("Blue");
	});
});

describe("board moves (BS-1)", () => {
	it("moving a multi-select card to another column keeps its other tags", () => {
		const { specs, writeValue } = buildPropertySpecs(input());
		const tags = specOf(specs, "tags");
		const card = row("a", { tags: ["t_red", "t_token"] });
		const value = tags.getValue?.(card);
		expect(groupIdsOf(value, tags)).toEqual(["t_red", "t_token"]);
		const moved = moveToGroup(value, tags, "t_red", "t_bad");
		expect(writeValue("tags", moved)).toEqual(["tags", ["t_token", "t_bad"]]);
		const toEmpty = moveToGroup(value, tags, "t_token", EMPTY_GROUP);
		expect(writeValue("tags", toEmpty)).toEqual(["tags", ["t_red"]]);
	});
});

describe("storedPatches", () => {
	const built = buildPropertySpecs(input());
	const a = row("a", { points: 1 });
	const locked = row("l", { locked: true });
	const byId = new Map([
		["a", a],
		["l", locked],
	]);
	const isLocked = (r: EntityRow) => r.properties.locked === true;
	const patch = (id: string, changes: Record<string, unknown>): RecordPatch<EntityRow> => ({
		id,
		changes,
		next: a,
	});

	it("drops keys the grid may not write and keeps the rest", () => {
		expect(
			storedPatches(
				[patch("a", { points: 3, [AGENT_PROVENANCE_PROPERTY_KEY]: { app: "x" }, calc: 9 })],
				byId,
				built,
				isLocked,
			),
		).toEqual([{ id: "a", patch: { points: 3 } }]);
	});

	it("refuses a write to a locked record", () => {
		expect(() => storedPatches([patch("l", { points: 3 })], byId, built, isLocked)).toThrow(
			LockedRecordError,
		);
	});
});

describe("helpers", () => {
	it("moves ids in front of another, or to the end", () => {
		expect(reorderedIds(["a", "b", "c", "d"], ["d"], "b")).toEqual(["a", "d", "b", "c"]);
		expect(reorderedIds(["a", "b", "c"], ["a"], null)).toEqual(["b", "c", "a"]);
	});

	it("shows a yearly date on its occurrence within half a year of today", () => {
		const now = Date.parse("2026-12-18T12:00:00Z");
		const birthday = Date.parse("1990-01-05T12:00:00Z");
		expect(new Date(yearlyOccurrence(birthday, now)).getUTCFullYear()).toBe(2027);
		const summer = Date.parse("1990-07-05T12:00:00Z");
		expect(new Date(yearlyOccurrence(summer, now)).getUTCFullYear()).toBe(2026);
	});

	it("moving a yearly date keeps the year it was stored with", () => {
		const stored = Date.parse("1990-01-05T12:00:00Z");
		const moved = Date.parse("2027-01-09T12:00:00Z");
		const kept = new Date(keepStoredYear(stored, moved) as number);
		expect(kept.getFullYear()).toBe(1990);
		expect(kept.getDate()).toBe(new Date(moved).getDate());
		expect(keepStoredYear(null, moved)).toBe(moved);
	});
});
