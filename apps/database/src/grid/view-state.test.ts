/**
 * Property tests for the `ListView` ⇄ `ViewState` adapter (Grid-4).
 *
 * 1. Every saved view survives the trip through the grid unchanged:
 *    `viewStateToListView(listViewToViewState(v), v)` deep-equals `v`.
 * 2. Every change the grid can make survives the trip back:
 *    `listViewToViewState(viewStateToListView(s', v))` reproduces the edited
 *    state `s'` on every field the saved view carries.
 *
 * The generator is seeded (mulberry32), so a failure prints a seed that
 * replays it.
 */

import { IconKind } from "@brainstorm-os/sdk-types";
import {
	AggregateKind,
	Align,
	CardAspect,
	CardCover,
	CardSize,
	ChartKind,
	GroupOrder,
	RowHeight,
	TimelineScale,
	type ViewState,
} from "@brainstorm-os/sdk/fancy-grid";
import { describe, expect, it } from "vitest";
import { AggregationKind } from "../logic/aggregations";
import { TITLE_COLUMN_ID } from "../logic/column-layout";
import {
	CalendarRange,
	CalendarRecurring,
	CalendarWeekStart,
	ChartType,
	type ColumnSpec,
	ColumnWrap,
	EmptyPlacement,
	FilterGroupOp,
	FilterNodeKind,
	GalleryCoverSource,
	GroupOrderMode,
	type LayoutOptions,
	type ListView,
	ListViewKind,
	SortDirection,
	TimelineDensity,
} from "../types";
import {
	CHART_KINDS,
	GRID_AGGREGATES_BY_KIND,
	GRID_EMPTY_GROUP,
	TIMELINE_DEPENDENCY_KEY,
	columnsFromViewProperties,
	gridAggregateOf,
	listViewToViewState,
	savedAggregationOf,
	viewStateToListView,
	withSessionState,
} from "./view-state";

type Rng = () => number;

function mulberry32(seed: number): Rng {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const pick = <T>(rng: Rng, items: readonly T[]): T => {
	const item = items[Math.floor(rng() * items.length)];
	if (item === undefined) throw new Error("pick from empty list");
	return item;
};
const chance = (rng: Rng, p = 0.5): boolean => rng() < p;
const maybe = <T>(rng: Rng, make: () => T): T | undefined => (chance(rng) ? make() : undefined);
const int = (rng: Rng, min: number, max: number): number =>
	min + Math.floor(rng() * (max - min + 1));
const word = (rng: Rng): string =>
	pick(rng, ["status", "owner", "due", "tags", "points", "x", "Ünï", ""]);

const KEYS = [
	"status",
	"owner",
	"due",
	"start",
	"tags",
	"points",
	"done",
	"notes",
	"title",
	"name",
];

function column(rng: Rng, propertyId: string): ColumnSpec {
	const spec: ColumnSpec = { propertyId, visible: chance(rng, 0.8) };
	const width = maybe(rng, () => int(rng, 40, 600));
	if (width !== undefined) spec.width = width;
	if (chance(rng, 0.3)) {
		spec.displayOverride = chance(rng)
			? { align: pick(rng, Object.values(Align)) }
			: { align: "sideways", tint: word(rng) };
	}
	if (chance(rng, 0.3)) {
		spec.aggregation = chance(rng, 0.9) ? pick(rng, Object.values(AggregationKind)) : "bogus";
	}
	if (chance(rng, 0.3)) spec.label = word(rng);
	if (chance(rng, 0.2)) spec.iconOnly = chance(rng);
	if (chance(rng, 0.3)) spec.wrap = pick(rng, Object.values(ColumnWrap));
	if (chance(rng, 0.1)) {
		spec.rollup = { relationKey: "rel", targetPropertyKey: "points", aggregation: "sum", name: "R" };
	} else if (chance(rng, 0.1)) {
		spec.formula = { expression: "{points} * 2", name: "F" };
	}
	return spec;
}

function columns(rng: Rng): ColumnSpec[] {
	const ids = KEYS.filter(() => chance(rng, 0.5));
	if (chance(rng, 0.4)) ids.splice(int(rng, 0, ids.length), 0, TITLE_COLUMN_ID);
	return ids.map((id) => column(rng, id));
}

const groupKeys = (rng: Rng): string[] =>
	["", "todo", "doing", "done", GRID_EMPTY_GROUP.slice(2)].filter(() => chance(rng, 0.4));

function layoutFor(rng: Rng, kind: ListViewKind): LayoutOptions {
	switch (kind) {
		case ListViewKind.Grid:
			return {
				rowHeight: pick(rng, ["compact", "comfortable", "tall"] as const),
				showRowNumbers: chance(rng),
				pinFirstColumn: chance(rng),
				...(chance(rng) ? { wrap: chance(rng) } : {}),
			};
		case ListViewKind.List:
			return { density: pick(rng, ["compact", "comfortable"] as const), showIcon: chance(rng) };
		case ListViewKind.Gallery:
			return {
				thumbnailSize: pick(rng, ["small", "medium", "large"] as const),
				cardAspectRatio: pick(rng, ["square", "video", "portrait"] as const),
				showFilename: chance(rng),
				...(chance(rng) ? { coverSource: pick(rng, Object.values(GalleryCoverSource)) } : {}),
				...(chance(rng) ? { hideFieldLabels: chance(rng) } : {}),
			};
		case ListViewKind.Board:
			return {
				columnWidth: int(rng, 200, 400),
				collapseEmptyColumns: chance(rng),
				cardPreview: pick(rng, ["minimal", "rich"] as const),
				...(chance(rng) ? { groupOrder: groupKeys(rng) } : {}),
				...(chance(rng) ? { swimlaneBy: chance(rng) ? pick(rng, KEYS) : null } : {}),
				...(chance(rng) ? { groupOrderMode: pick(rng, Object.values(GroupOrderMode)) } : {}),
				...(chance(rng) ? { collapsedGroups: groupKeys(rng) } : {}),
				...(chance(rng) ? { collapsedLanes: groupKeys(rng) } : {}),
			};
		case ListViewKind.Calendar:
			return {
				range: pick(rng, Object.values(CalendarRange)),
				startWeekOn: pick(rng, Object.values(CalendarWeekStart)),
				primaryDateProperty: chance(rng, 0.8) ? "due" : "",
				colorBy: chance(rng) ? "status" : null,
				...(chance(rng) ? { dateRangeStart: "start", dateRangeEnd: "due" } : {}),
				...(chance(rng) ? { recurring: CalendarRecurring.Yearly } : {}),
			};
		case ListViewKind.Timeline:
			return {
				primaryDateProperty: chance(rng, 0.8) ? "start" : "",
				endDateProperty: chance(rng) ? "due" : null,
				swimlaneBy: chance(rng) ? "owner" : null,
				pxPerDay: pick(rng, [0.5, 1, 2.5, 3, 7, 12, 20, 24, 40, 80]),
				showNow: chance(rng),
				showWeekends: chance(rng),
				dependencyLinkTypes: chance(rng) ? ["blocks"] : [],
				showDependencies: chance(rng),
				density: pick(rng, Object.values(TimelineDensity)),
				colorBy: chance(rng) ? "status" : null,
				labelProperty: chance(rng) ? "title" : null,
			};
		case ListViewKind.Chart:
			return {
				chartType: pick(rng, Object.values(ChartType)),
				aggregation: chance(rng, 0.9) ? pick(rng, Object.values(AggregationKind)) : "bogus",
				valueProperty: chance(rng) ? "points" : null,
				...(chance(rng) ? { showTable: chance(rng) } : {}),
			};
	}
}

function randomView(rng: Rng): ListView {
	const kind = pick(rng, Object.values(ListViewKind));
	const view: ListView = {
		id: `view_${int(rng, 0, 1e6)}`,
		listId: "list_1",
		name: word(rng),
		icon: chance(rng) ? { kind: IconKind.Emoji, value: "📚" } : null,
		kind,
		filters: chance(rng)
			? {
					kind: FilterNodeKind.Group,
					op: FilterGroupOp.And,
					children: [{ kind: FilterNodeKind.Predicate, predicate: { $eq: { status: "todo" } } }],
				}
			: null,
		sorts: chance(rng)
			? [
					{
						propertyId: "due",
						direction: pick(rng, Object.values(SortDirection)),
						emptyPlacement: pick(rng, Object.values(EmptyPlacement)),
					},
				]
			: [],
		groupBy: chance(rng, 0.6) ? { propertyId: pick(rng, KEYS) } : null,
		coverProperty: chance(rng) ? "cover" : null,
		cardSubtitleProperty: chance(rng) ? "owner" : null,
		columns: columns(rng),
		defaultTypeUrl: chance(rng) ? "brainstorm/Task/v1" : null,
		defaultTemplate: null,
		pageSize: int(rng, 10, 200),
		layoutOptions: layoutFor(rng, kind),
	};
	if (chance(rng, 0.3)) view.manualOrder = ["a", "b"];
	return view;
}

const RUNS = 2000;

function forEachSeed(check: (rng: Rng, seed: number) => void): void {
	for (let seed = 1; seed <= RUNS; seed += 1) {
		const rng = mulberry32(seed);
		try {
			check(rng, seed);
		} catch (error) {
			throw new Error(`seed ${seed}: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
}

/** The grid edits a user can make, on the fields the saved view carries. */
function editState(rng: Rng, state: ViewState, view: ListView): ViewState {
	let next: ViewState = { ...state, properties: state.properties.map((p) => ({ ...p })) };
	const edits = int(rng, 1, 4);
	for (let i = 0; i < edits; i += 1) {
		const props = next.properties;
		const at = int(rng, 0, Math.max(0, props.length - 1));
		const target = props[at];
		switch (int(rng, 0, 9)) {
			case 0:
				if (target && target.key !== TITLE_COLUMN_ID) target.visible = !target.visible;
				break;
			case 1:
				if (target) target.width = int(rng, 60, 500);
				break;
			case 2:
				if (target) {
					const family = pick(rng, Object.values(GRID_AGGREGATES_BY_KIND));
					target.aggregate = pick(rng, family);
				}
				break;
			case 3:
				if (target && chance(rng)) target.label = "Alias";
				else if (target) props[at] = { key: target.key, visible: target.visible };
				break;
			case 4:
				if (target) target.wrap = chance(rng);
				break;
			case 5: {
				if (props.length > 1) {
					const [moved] = props.splice(at, 1);
					if (moved) props.splice(int(rng, 0, props.length), 0, moved);
				}
				break;
			}
			case 6:
				next = { ...next, name: "Renamed" };
				break;
			case 7:
				if (view.kind === ListViewKind.Grid) {
					next = {
						...next,
						frozenCount: next.frozenCount > 0 ? 0 : 1,
						rowHeight: pick(rng, Object.values(RowHeight)),
						wrap: !next.wrap,
					};
				}
				break;
			case 8:
				next = kindEdit(rng, next);
				break;
			case 9:
				if (target) target.align = pick(rng, Object.values(Align));
				break;
		}
	}
	return next;
}

function kindEdit(rng: Rng, state: ViewState): ViewState {
	if (state.groupBy) {
		return {
			...state,
			groupBy: {
				...state.groupBy,
				collapsed: chance(rng) ? ["todo", GRID_EMPTY_GROUP] : [],
				order: chance(rng) ? ["done", "todo"] : state.groupBy.order,
				orderMode: pick(rng, Object.values(GroupOrder)),
				...(chance(rng) ? { hideEmpty: true } : {}),
				...(chance(rng) ? { laneKey: "owner" } : {}),
				collapsedLanes: chance(rng) ? [GRID_EMPTY_GROUP] : [],
			},
		};
	}
	if (state.card) {
		return {
			...state,
			card: {
				size: pick(rng, Object.values(CardSize)),
				cover: pick(rng, [CardCover.None, CardCover.Computed]),
				aspect: pick(rng, Object.values(CardAspect)),
				...(chance(rng) ? { hideLabels: true } : {}),
			},
		};
	}
	if (state.chart) {
		const { yKey: _y, ...chart } = state.chart;
		return {
			...state,
			chart: {
				...chart,
				kind: pick(rng, [...CHART_KINDS, ChartKind.Custom]),
				xKey: "status",
				...(chance(rng) ? { yKey: "points" } : {}),
				aggregate: pick(rng, [AggregateKind.Count, AggregateKind.Sum, AggregateKind.Max]),
			},
		};
	}
	if (state.calendar) {
		return { ...state, calendar: { dateKey: "start", range: state.calendar.range, weekStart: 0 } };
	}
	if (state.timeline) {
		return {
			...state,
			timeline: {
				...state.timeline,
				startKey: "due",
				scale: pick(rng, Object.values(TimelineScale)),
				showToday: !state.timeline.showToday,
				colorKey: "owner",
			},
		};
	}
	return state;
}

/** Drop `undefined` keys so states compare by what they say. */
function clean<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

describe("ListView ⇄ ViewState", () => {
	it("every saved view survives the round trip with nothing lost", () => {
		forEachSeed((rng) => {
			const view = randomView(rng);
			const back = viewStateToListView(listViewToViewState(view), view);
			expect(back).toEqual(view);
			expect(back).toBe(view);
		});
	});

	it("every grid edit survives the trip through the saved view", () => {
		forEachSeed((rng) => {
			const view = randomView(rng);
			const edited = editState(rng, listViewToViewState(view), view);
			const saved = viewStateToListView(edited, view);
			expect(viewStateToListView(listViewToViewState(saved), saved)).toBe(saved);
			expect(clean(listViewToViewState(saved))).toEqual(clean(edited));
		});
	});

	it("the grid gets no filter or sort of its own; the saved ones stay", () => {
		forEachSeed((rng) => {
			const view = randomView(rng);
			const state = listViewToViewState(view);
			expect(state.filter.rules).toEqual([]);
			expect(state.sorts).toEqual([]);
			expect(state.manualOrder).toBeUndefined();
			const back = viewStateToListView({ ...state, name: "x" }, view);
			expect(back.filters).toBe(view.filters);
			expect(back.sorts).toBe(view.sorts);
			expect(back.manualOrder).toBe(view.manualOrder);
		});
	});
});

describe("columns", () => {
	it("keeps a column the grid was not given where it was", () => {
		const base: ColumnSpec[] = [
			{ propertyId: "a", visible: true },
			{ propertyId: "gone", visible: true, formula: { expression: "1", name: "One" } },
			{ propertyId: "b", visible: true },
		];
		const out = columnsFromViewProperties(
			[
				{ key: TITLE_COLUMN_ID, visible: true },
				{ key: "a", visible: true },
				{ key: "b", visible: true },
			],
			base,
		);
		expect(out.map((c) => c.propertyId)).toEqual(["a", "gone", "b"]);
		expect(out[1]).toBe(base[1]);
	});

	it("adds a newly shown property and ignores one the grid lists hidden", () => {
		const out = columnsFromViewProperties(
			[
				{ key: TITLE_COLUMN_ID, visible: true },
				{ key: "shown", visible: true, width: 120 },
				{ key: "hidden", visible: false },
			],
			[],
		);
		expect(out).toEqual([{ propertyId: "shown", visible: true, width: 120 }]);
	});

	it("records Name only once it moves or changes", () => {
		const moved = columnsFromViewProperties(
			[
				{ key: "a", visible: true },
				{ key: TITLE_COLUMN_ID, visible: true },
			],
			[{ propertyId: "a", visible: true }],
		);
		expect(moved.map((c) => c.propertyId)).toEqual(["a", TITLE_COLUMN_ID]);
		const resized = columnsFromViewProperties(
			[{ key: TITLE_COLUMN_ID, visible: true, width: 300 }],
			[],
		);
		expect(resized).toEqual([{ propertyId: TITLE_COLUMN_ID, visible: true, width: 300 }]);
	});

	it("maps the board's empty group and the timeline's dependency arrows", () => {
		const board: ListView = {
			...randomView(mulberry32(7)),
			kind: ListViewKind.Board,
			groupBy: { propertyId: "status" },
			layoutOptions: {
				columnWidth: 280,
				collapseEmptyColumns: true,
				cardPreview: "rich",
				collapsedGroups: [""],
				swimlaneBy: "owner",
			},
		};
		const state = listViewToViewState(board);
		expect(state.groupBy).toMatchObject({
			key: "status",
			collapsed: [GRID_EMPTY_GROUP],
			hideEmpty: true,
			laneKey: "owner",
		});
		const timeline: ListView = {
			...board,
			kind: ListViewKind.Timeline,
			layoutOptions: {
				primaryDateProperty: "start",
				endDateProperty: "due",
				swimlaneBy: null,
				pxPerDay: 12,
				showNow: true,
				showWeekends: false,
				dependencyLinkTypes: ["blocks"],
				showDependencies: true,
				density: TimelineDensity.Compact,
				colorBy: null,
				labelProperty: null,
			},
		};
		expect(listViewToViewState(timeline).timeline).toMatchObject({
			startKey: "start",
			endKey: "due",
			scale: TimelineScale.Week,
			dependencyKey: TIMELINE_DEPENDENCY_KEY,
		});
	});
});

describe("aggregations", () => {
	it("maps each saved aggregation to the grid aggregate that computes the same thing", () => {
		const cases: Array<[AggregationKind, AggregateKind]> = [
			[AggregationKind.CountAll, AggregateKind.Count],
			[AggregationKind.CountUnique, AggregateKind.CountDistinct],
			[AggregationKind.CheckedCount, AggregateKind.CountNotEmpty],
			[AggregationKind.CheckedPercent, AggregateKind.PercentNotEmpty],
			[AggregationKind.Earliest, AggregateKind.Min],
			[AggregationKind.Latest, AggregateKind.Max],
		];
		for (const [saved, grid] of cases) expect(gridAggregateOf(saved)).toBe(grid);
		expect(gridAggregateOf("bogus")).toBeUndefined();
	});

	it("offers only aggregates the saved view can name", () => {
		for (const family of Object.values(GRID_AGGREGATES_BY_KIND)) {
			for (const kind of family) expect(gridAggregateOf(savedAggregationOf(kind))).toBe(kind);
		}
	});
});

describe("withSessionState", () => {
	it("carries hidden groups and opened rows over a re-derive of the same view", () => {
		const view: ListView = {
			...randomView(mulberry32(3)),
			kind: ListViewKind.Board,
			groupBy: { propertyId: "status" },
			layoutOptions: { columnWidth: 280, collapseEmptyColumns: false, cardPreview: "rich" },
		};
		const derived = listViewToViewState(view);
		const last: ViewState = {
			...derived,
			expanded: ["r1"],
			groupBy: { key: "status", collapsed: [], hidden: ["done"], order: [] },
		};
		const merged = withSessionState(derived, last);
		expect(merged.groupBy?.hidden).toEqual(["done"]);
		expect(merged.expanded).toEqual(["r1"]);
		expect(withSessionState(derived, { ...last, id: "other" })).toBe(derived);
	});
});
