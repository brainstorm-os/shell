/**
 * `ListView` ⇄ fancy-grid `ViewState` (Grid-4).
 *
 * The saved `ListView/v1` entity stays the source of truth: it is what the
 * embedded-list block, the chart widget and other devices read. The grid gets
 * a `ViewState` derived from it, and every change the grid reports is folded
 * back onto the saved view it came from.
 *
 * The fold is field-by-field against the base: a field whose derived value is
 * unchanged keeps the base's own spelling, so fields the grid cannot express
 * (filters, sorts, manual order, a column's rollup or formula, layout options
 * with no grid counterpart) and alternative spellings of the same state (an
 * absent `wrap` and `false`, `Earliest` and `Min`) are never rewritten. That
 * is the property `view-state.test.ts` pins: every saved view survives
 * `viewStateToListView(listViewToViewState(v), v)` unchanged.
 *
 * Membership and order stay with the app (`compileView`): the grid receives
 * the filtered, sorted rows and an empty filter and sort of its own, because
 * the predicate language is shared with the entities service and the
 * embedded block, and a second evaluator would let them disagree.
 */

import {
	AggregateKind,
	Align,
	type CalendarRange,
	CardAspect,
	CardCover,
	type CardSize,
	ChartKind,
	ChartSort,
	type ChartState,
	DateBucket,
	FilterOperator,
	type GroupByState,
	GroupOrder,
	RowHeight,
	TimelineScale,
	type TimelineState,
	ViewKind,
	type ViewProperty,
	type ViewState,
} from "@brainstorm-os/sdk/fancy-grid";
import { AggregationKind } from "../logic/aggregations";
import { TITLE_COLUMN_ID } from "../logic/column-layout";
import {
	type BoardLayoutOptions,
	type CalendarLayoutOptions,
	CalendarWeekStart,
	type ChartLayoutOptions,
	ChartType,
	type ColumnSpec,
	ColumnWrap,
	GalleryCoverSource,
	type GalleryLayoutOptions,
	type GridLayoutOptions,
	GroupOrderMode,
	type ListView,
	ListViewKind,
	type TimelineLayoutOptions,
} from "../types/list-view";

/** The grid's id for the empty group; `""` is the saved view's. */
export const GRID_EMPTY_GROUP = "__empty__";

/** The hidden reference property a timeline draws its arrows from: the
 *  records each record waits for, through the view's dependency link types. */
export const TIMELINE_DEPENDENCY_KEY = "__dependsOn__";

const FILTER_ROOT_ID = "root";

const VIEW_KIND: Record<ListViewKind, ViewKind> = {
	[ListViewKind.Grid]: ViewKind.Grid,
	[ListViewKind.List]: ViewKind.List,
	[ListViewKind.Gallery]: ViewKind.Gallery,
	[ListViewKind.Board]: ViewKind.Board,
	[ListViewKind.Calendar]: ViewKind.Calendar,
	[ListViewKind.Timeline]: ViewKind.Timeline,
	[ListViewKind.Chart]: ViewKind.Chart,
};

export function viewKindOf(kind: ListViewKind): ViewKind {
	return VIEW_KIND[kind];
}

/* ── Column aggregations ─────────────────────────────────────────────── */

const TO_GRID_AGGREGATE: Record<AggregationKind, AggregateKind> = {
	[AggregationKind.None]: AggregateKind.None,
	[AggregationKind.CountAll]: AggregateKind.Count,
	[AggregationKind.CountValues]: AggregateKind.CountValues,
	[AggregationKind.CountEmpty]: AggregateKind.CountEmpty,
	[AggregationKind.CountUnique]: AggregateKind.CountDistinct,
	[AggregationKind.Sum]: AggregateKind.Sum,
	[AggregationKind.Average]: AggregateKind.Average,
	[AggregationKind.Median]: AggregateKind.Median,
	[AggregationKind.Min]: AggregateKind.Min,
	[AggregationKind.Max]: AggregateKind.Max,
	[AggregationKind.Range]: AggregateKind.Range,
	[AggregationKind.CheckedCount]: AggregateKind.CountNotEmpty,
	[AggregationKind.CheckedPercent]: AggregateKind.PercentNotEmpty,
	[AggregationKind.Earliest]: AggregateKind.Min,
	[AggregationKind.Latest]: AggregateKind.Max,
};

/** The saved spelling of each aggregate the grid offers. `PercentEmpty` has
 *  none, so `GRID_AGGREGATES_BY_KIND` never offers it. */
const FROM_GRID_AGGREGATE: Partial<Record<AggregateKind, AggregationKind>> = {
	[AggregateKind.None]: AggregationKind.None,
	[AggregateKind.Count]: AggregationKind.CountAll,
	[AggregateKind.CountValues]: AggregationKind.CountValues,
	[AggregateKind.CountEmpty]: AggregationKind.CountEmpty,
	[AggregateKind.CountDistinct]: AggregationKind.CountUnique,
	[AggregateKind.Sum]: AggregationKind.Sum,
	[AggregateKind.Average]: AggregationKind.Average,
	[AggregateKind.Median]: AggregationKind.Median,
	[AggregateKind.Min]: AggregationKind.Min,
	[AggregateKind.Max]: AggregationKind.Max,
	[AggregateKind.Range]: AggregationKind.Range,
	[AggregateKind.CountNotEmpty]: AggregationKind.CheckedCount,
	[AggregateKind.PercentNotEmpty]: AggregationKind.CheckedPercent,
};

function isAggregationKind(value: string): value is AggregationKind {
	return Object.values<string>(AggregationKind).includes(value);
}

export function gridAggregateOf(aggregation: string | undefined): AggregateKind | undefined {
	return aggregation !== undefined && isAggregationKind(aggregation)
		? TO_GRID_AGGREGATE[aggregation]
		: undefined;
}

export function savedAggregationOf(kind: AggregateKind): AggregationKind {
	return FROM_GRID_AGGREGATE[kind] ?? AggregationKind.None;
}

/** Aggregates whose saved spelling exists, so a footer choice always round
 *  trips. Indexed by what the column holds. */
export enum AggregateFamily {
	Number = "number",
	Date = "date",
	Checkbox = "checkbox",
	Other = "other",
}

const COUNTS = [
	AggregateKind.Count,
	AggregateKind.CountValues,
	AggregateKind.CountEmpty,
	AggregateKind.CountDistinct,
];

export const GRID_AGGREGATES_BY_KIND: Record<AggregateFamily, AggregateKind[]> = {
	[AggregateFamily.Number]: [
		...COUNTS,
		AggregateKind.Sum,
		AggregateKind.Average,
		AggregateKind.Median,
		AggregateKind.Min,
		AggregateKind.Max,
		AggregateKind.Range,
	],
	[AggregateFamily.Date]: [...COUNTS, AggregateKind.Min, AggregateKind.Max],
	[AggregateFamily.Checkbox]: [
		AggregateKind.Count,
		AggregateKind.CountNotEmpty,
		AggregateKind.CountEmpty,
		AggregateKind.PercentNotEmpty,
	],
	[AggregateFamily.Other]: COUNTS,
};

/* ── Columns ─────────────────────────────────────────────────────────── */

function isAlign(value: unknown): value is Align {
	return typeof value === "string" && Object.values<string>(Align).includes(value);
}

/** A column's alignment rides in `displayOverride.align`: `ColumnSpec` has no
 *  field of its own for it, and the override bag is per-view display state. */
function alignOf(column: ColumnSpec): Align | undefined {
	const align = column.displayOverride?.align;
	return isAlign(align) ? align : undefined;
}

function wrapOf(column: ColumnSpec): boolean | undefined {
	if (column.wrap === ColumnWrap.Wrap) return true;
	if (column.wrap === ColumnWrap.NoWrap) return false;
	return undefined;
}

export function viewPropertyOf(column: ColumnSpec): ViewProperty {
	const align = alignOf(column);
	const aggregate = gridAggregateOf(column.aggregation);
	const wrap = wrapOf(column);
	return {
		key: column.propertyId,
		visible: column.visible,
		...(column.width !== undefined ? { width: column.width } : {}),
		...(align ? { align } : {}),
		...(aggregate ? { aggregate } : {}),
		...(column.label ? { label: column.label } : {}),
		...(column.iconOnly ? { iconOnly: true } : {}),
		...(wrap !== undefined ? { wrap } : {}),
	};
}

const TITLE_DEFAULT: ColumnSpec = { propertyId: TITLE_COLUMN_ID, visible: true };

function columnsWithTitle(columns: ReadonlyArray<ColumnSpec>): ReadonlyArray<ColumnSpec> {
	return columns.some((c) => c.propertyId === TITLE_COLUMN_ID)
		? columns
		: [TITLE_DEFAULT, ...columns];
}

function withAlign(column: ColumnSpec, align: Align | undefined): ColumnSpec {
	const { align: _old, ...rest } = column.displayOverride ?? {};
	const displayOverride = align ? { ...rest, align } : rest;
	const { displayOverride: _bag, ...spec } = column;
	return Object.keys(displayOverride).length > 0 || column.displayOverride
		? { ...spec, displayOverride }
		: spec;
}

function omit<T extends object, K extends keyof T>(value: T, key: K): T {
	const { [key]: _gone, ...rest } = value;
	return rest as T;
}

/** Fold one grid column onto its saved spec, rewriting only what changed. */
function columnFromViewProperty(property: ViewProperty, base: ColumnSpec): ColumnSpec {
	const was = viewPropertyOf(base);
	let next: ColumnSpec = { ...base, visible: property.visible };
	if (was.width !== property.width) {
		next = property.width === undefined ? omit(next, "width") : { ...next, width: property.width };
	}
	if (was.align !== property.align) next = withAlign(next, property.align);
	if (was.aggregate !== property.aggregate) {
		next =
			property.aggregate === undefined
				? omit(next, "aggregation")
				: { ...next, aggregation: savedAggregationOf(property.aggregate) };
	}
	if (was.label !== property.label) {
		next = property.label ? { ...next, label: property.label } : omit(next, "label");
	}
	if (was.iconOnly !== property.iconOnly) {
		next = property.iconOnly ? { ...next, iconOnly: true } : omit(next, "iconOnly");
	}
	if (was.wrap !== property.wrap) {
		next =
			property.wrap === undefined
				? omit(next, "wrap")
				: { ...next, wrap: property.wrap ? ColumnWrap.Wrap : ColumnWrap.NoWrap };
	}
	return next;
}

function sameColumn(a: ColumnSpec, b: ColumnSpec): boolean {
	return JSON.stringify(viewPropertyOf(a)) === JSON.stringify(viewPropertyOf(b));
}

/**
 * The saved columns after the grid's column list. Order follows the grid;
 * a column the grid does not list (a property it was not given) stays where
 * it was, after the column that preceded it. A property the grid lists but
 * the view never had joins only when shown. Name keeps its implicit first
 * place unless it was moved or changed.
 */
export function columnsFromViewProperties(
	properties: ReadonlyArray<ViewProperty>,
	base: ReadonlyArray<ColumnSpec>,
): ColumnSpec[] {
	const saved = new Map(base.map((c) => [c.propertyId, c] as const));
	const out: ColumnSpec[] = [];
	properties.forEach((property, index) => {
		const known = saved.get(property.key);
		if (property.key === TITLE_COLUMN_ID && !known) {
			const title = columnFromViewProperty(property, TITLE_DEFAULT);
			if (index === 0 && sameColumn(title, TITLE_DEFAULT)) return;
			out.push(title);
			return;
		}
		if (known) {
			out.push(columnFromViewProperty(property, known));
			return;
		}
		if (property.visible) {
			out.push(columnFromViewProperty(property, { propertyId: property.key, visible: true }));
		}
	});
	const listed = new Set(properties.map((p) => p.key));
	base.forEach((column, index) => {
		if (listed.has(column.propertyId)) return;
		let at = 0;
		for (let j = index - 1; j >= 0; j -= 1) {
			const before = base[j];
			const found = before ? out.findIndex((c) => c.propertyId === before.propertyId) : -1;
			if (found >= 0) {
				at = found + 1;
				break;
			}
		}
		out.splice(at, 0, column);
	});
	return out;
}

/* ── Groups ──────────────────────────────────────────────────────────── */

export function gridGroupId(wireKey: string): string {
	return wireKey === "" ? GRID_EMPTY_GROUP : wireKey;
}

export function savedGroupKey(groupId: string): string {
	return groupId === GRID_EMPTY_GROUP ? "" : groupId;
}

const TO_GROUP_ORDER: Record<GroupOrderMode, GroupOrder> = {
	[GroupOrderMode.Default]: GroupOrder.Manual,
	[GroupOrderMode.CountAsc]: GroupOrder.CountAsc,
	[GroupOrderMode.CountDesc]: GroupOrder.CountDesc,
};

const FROM_GROUP_ORDER: Record<GroupOrder, GroupOrderMode> = {
	[GroupOrder.Manual]: GroupOrderMode.Default,
	[GroupOrder.CountAsc]: GroupOrderMode.CountAsc,
	[GroupOrder.CountDesc]: GroupOrderMode.CountDesc,
};

function boardGroupBy(view: ListView): GroupByState | undefined {
	if (!view.groupBy) return undefined;
	const layout = view.layoutOptions as BoardLayoutOptions;
	const orderMode = layout.groupOrderMode ? TO_GROUP_ORDER[layout.groupOrderMode] : undefined;
	return {
		key: view.groupBy.propertyId,
		collapsed: (layout.collapsedGroups ?? []).map(gridGroupId),
		hidden: [],
		order: (layout.groupOrder ?? []).map(gridGroupId),
		...(orderMode ? { orderMode } : {}),
		...(layout.collapseEmptyColumns ? { hideEmpty: true } : {}),
		...(layout.swimlaneBy ? { laneKey: layout.swimlaneBy } : {}),
		...(layout.collapsedLanes ? { collapsedLanes: layout.collapsedLanes.map(gridGroupId) } : {}),
	};
}

function sameList(
	a: ReadonlyArray<string> | undefined,
	b: ReadonlyArray<string> | undefined,
): boolean {
	if (a === undefined || b === undefined) return a === b;
	return a.length === b.length && a.every((v, i) => v === b[i]);
}

function boardFromState(state: ViewState, base: ListView): ListView {
	const was = boardGroupBy(base);
	const now = state.groupBy;
	let view = base;
	if (was?.key !== now?.key) view = { ...view, groupBy: now ? { propertyId: now.key } : null };
	if (!now) return view;
	let layout = view.layoutOptions as BoardLayoutOptions;
	if (!sameList(was?.collapsed ?? [], now.collapsed)) {
		layout = { ...layout, collapsedGroups: now.collapsed.map(savedGroupKey) };
	}
	if (!sameList(was?.order ?? [], now.order)) {
		layout = { ...layout, groupOrder: now.order.map(savedGroupKey) };
	}
	if (was?.orderMode !== now.orderMode) {
		layout = now.orderMode
			? { ...layout, groupOrderMode: FROM_GROUP_ORDER[now.orderMode] }
			: omit(layout, "groupOrderMode");
	}
	if ((was?.hideEmpty === true) !== (now.hideEmpty === true)) {
		layout = { ...layout, collapseEmptyColumns: now.hideEmpty === true };
	}
	if (was?.laneKey !== now.laneKey) layout = { ...layout, swimlaneBy: now.laneKey ?? null };
	if (!sameList(was?.collapsedLanes, now.collapsedLanes)) {
		layout = now.collapsedLanes
			? { ...layout, collapsedLanes: now.collapsedLanes.map(savedGroupKey) }
			: omit(layout, "collapsedLanes");
	}
	return layout === view.layoutOptions ? view : { ...view, layoutOptions: layout };
}

/* ── Grid layout ─────────────────────────────────────────────────────── */

const TO_ROW_HEIGHT: Record<GridLayoutOptions["rowHeight"], RowHeight> = {
	compact: RowHeight.Short,
	comfortable: RowHeight.Medium,
	tall: RowHeight.Tall,
};

const FROM_ROW_HEIGHT: Record<RowHeight, GridLayoutOptions["rowHeight"]> = {
	[RowHeight.Short]: "compact",
	[RowHeight.Medium]: "comfortable",
	[RowHeight.Tall]: "tall",
};

function gridFromState(state: ViewState, base: ListView): ListView {
	const layout = base.layoutOptions as GridLayoutOptions;
	let next = layout;
	if (state.frozenCount > 0 !== layout.pinFirstColumn) {
		next = { ...next, pinFirstColumn: state.frozenCount > 0 };
	}
	if (TO_ROW_HEIGHT[layout.rowHeight] !== state.rowHeight) {
		next = { ...next, rowHeight: FROM_ROW_HEIGHT[state.rowHeight] };
	}
	if ((layout.wrap === true) !== state.wrap) next = { ...next, wrap: state.wrap };
	return next === layout ? base : { ...base, layoutOptions: next };
}

/* ── Gallery cards ───────────────────────────────────────────────────── */

const TO_ASPECT: Record<GalleryLayoutOptions["cardAspectRatio"], CardAspect> = {
	square: CardAspect.Square,
	video: CardAspect.Landscape,
	portrait: CardAspect.Portrait,
};

const FROM_ASPECT: Record<CardAspect, GalleryLayoutOptions["cardAspectRatio"]> = {
	[CardAspect.Square]: "square",
	[CardAspect.Landscape]: "video",
	[CardAspect.Portrait]: "portrait",
};

/** Every saved cover rule but "none" resolves per object through the SDK's
 *  `resolveCoverForView` (the view's cover property, else the object's own
 *  cover, or its first body image), so the grid sees one computed cover. */
function cardCoverOf(layout: GalleryLayoutOptions): CardCover {
	return layout.coverSource === GalleryCoverSource.None ? CardCover.None : CardCover.Computed;
}

function galleryCard(view: ListView): NonNullable<ViewState["card"]> {
	const layout = view.layoutOptions as GalleryLayoutOptions;
	return {
		size: layout.thumbnailSize as CardSize,
		cover: cardCoverOf(layout),
		aspect: TO_ASPECT[layout.cardAspectRatio],
		...(layout.hideFieldLabels ? { hideLabels: true } : {}),
	};
}

function galleryFromState(state: ViewState, base: ListView): ListView {
	const card = state.card;
	if (!card) return base;
	const layout = base.layoutOptions as GalleryLayoutOptions;
	let next = layout;
	let view = base;
	if ((layout.thumbnailSize as CardSize) !== card.size) {
		next = { ...next, thumbnailSize: card.size };
	}
	if (card.aspect && TO_ASPECT[layout.cardAspectRatio] !== card.aspect) {
		next = { ...next, cardAspectRatio: FROM_ASPECT[card.aspect] };
	}
	if (card.cover && cardCoverOf(layout) !== card.cover) {
		next =
			card.cover === CardCover.None
				? { ...next, coverSource: GalleryCoverSource.None }
				: { ...next, coverSource: GalleryCoverSource.Default };
		if (card.cover === CardCover.Property && card.coverKey) {
			view = { ...view, coverProperty: card.coverKey };
		}
	}
	if ((layout.hideFieldLabels === true) !== (card.hideLabels === true)) {
		next = { ...next, hideFieldLabels: card.hideLabels === true };
	}
	return next === layout ? view : { ...view, layoutOptions: next };
}

/* ── Chart ───────────────────────────────────────────────────────────── */

const TO_CHART_KIND: Record<ChartType, ChartKind> = {
	[ChartType.Bar]: ChartKind.Bar,
	[ChartType.Line]: ChartKind.Line,
	[ChartType.Pie]: ChartKind.Pie,
	[ChartType.Number]: ChartKind.Custom,
};

const FROM_CHART_KIND: Record<ChartKind, ChartType> = {
	[ChartKind.Bar]: ChartType.Bar,
	[ChartKind.BarHorizontal]: ChartType.Bar,
	[ChartKind.Line]: ChartType.Line,
	[ChartKind.Area]: ChartType.Line,
	[ChartKind.Pie]: ChartType.Pie,
	[ChartKind.Donut]: ChartType.Pie,
	[ChartKind.Custom]: ChartType.Number,
};

/** The chart kinds the saved view can name; the rest are never offered. */
export const CHART_KINDS: ChartKind[] = [ChartKind.Bar, ChartKind.Line, ChartKind.Pie];

function chartState(view: ListView): ChartState {
	const layout = view.layoutOptions as ChartLayoutOptions;
	return {
		kind: TO_CHART_KIND[layout.chartType],
		...(view.groupBy ? { xKey: view.groupBy.propertyId } : {}),
		...(layout.valueProperty ? { yKey: layout.valueProperty } : {}),
		aggregate: gridAggregateOf(layout.aggregation) ?? AggregateKind.Count,
		stacked: false,
		dateBucket: DateBucket.Month,
		sort: ChartSort.Natural,
		showValues: false,
		showLegend: true,
		showEmpty: true,
	};
}

function chartFromState(state: ViewState, base: ListView): ListView {
	const chart = state.chart;
	if (!chart) return base;
	const was = chartState(base);
	const layout = base.layoutOptions as ChartLayoutOptions;
	let next = layout;
	let view = base;
	if (was.kind !== chart.kind) next = { ...next, chartType: FROM_CHART_KIND[chart.kind] };
	if (was.xKey !== chart.xKey)
		view = { ...view, groupBy: chart.xKey ? { propertyId: chart.xKey } : null };
	if (was.yKey !== chart.yKey) next = { ...next, valueProperty: chart.yKey ?? null };
	if (was.aggregate !== chart.aggregate) {
		next = { ...next, aggregation: savedAggregationOf(chart.aggregate) };
	}
	return next === layout ? view : { ...view, layoutOptions: next };
}

/* ── Calendar ────────────────────────────────────────────────────────── */

function calendarState(view: ListView): NonNullable<ViewState["calendar"]> {
	const layout = view.layoutOptions as CalendarLayoutOptions;
	return {
		...(layout.primaryDateProperty ? { dateKey: layout.primaryDateProperty } : {}),
		range: layout.range as string as CalendarRange,
		weekStart: layout.startWeekOn === CalendarWeekStart.Sunday ? 0 : 1,
	};
}

function calendarFromState(state: ViewState, base: ListView): ListView {
	const calendar = state.calendar;
	if (!calendar) return base;
	const was = calendarState(base);
	const layout = base.layoutOptions as CalendarLayoutOptions;
	let next = layout;
	if (was.dateKey !== calendar.dateKey) {
		next = { ...next, primaryDateProperty: calendar.dateKey ?? "" };
	}
	if (was.range !== calendar.range) {
		next = { ...next, range: calendar.range as string as CalendarLayoutOptions["range"] };
	}
	if (calendar.weekStart !== undefined && was.weekStart !== calendar.weekStart) {
		next = {
			...next,
			startWeekOn: calendar.weekStart === 0 ? CalendarWeekStart.Sunday : CalendarWeekStart.Monday,
		};
	}
	return next === layout ? base : { ...base, layoutOptions: next };
}

/* ── Timeline ────────────────────────────────────────────────────────── */

/** The saved zoom is continuous (px per day); the grid's is a scale. */
const SCALE_PX_PER_DAY: Record<TimelineScale, number> = {
	[TimelineScale.Day]: 40,
	[TimelineScale.Week]: 12,
	[TimelineScale.Month]: 3,
	[TimelineScale.Quarter]: 1,
};

export function timelineScaleOf(pxPerDay: number): TimelineScale {
	if (pxPerDay >= 24) return TimelineScale.Day;
	if (pxPerDay >= 6) return TimelineScale.Week;
	if (pxPerDay >= 1.5) return TimelineScale.Month;
	return TimelineScale.Quarter;
}

function timelineState(view: ListView): TimelineState {
	const layout = view.layoutOptions as TimelineLayoutOptions;
	const arrows = layout.showDependencies && layout.dependencyLinkTypes.length > 0;
	return {
		...(layout.primaryDateProperty ? { startKey: layout.primaryDateProperty } : {}),
		...(layout.endDateProperty ? { endKey: layout.endDateProperty } : {}),
		...(layout.swimlaneBy ? { laneKey: layout.swimlaneBy } : {}),
		scale: timelineScaleOf(layout.pxPerDay),
		showToday: layout.showNow,
		showWeekends: layout.showWeekends,
		...(layout.colorBy ? { colorKey: layout.colorBy } : {}),
		...(arrows ? { dependencyKey: TIMELINE_DEPENDENCY_KEY } : {}),
	};
}

function timelineFromState(state: ViewState, base: ListView): ListView {
	const timeline = state.timeline;
	if (!timeline) return base;
	const was = timelineState(base);
	const layout = base.layoutOptions as TimelineLayoutOptions;
	let next = layout;
	if (was.startKey !== timeline.startKey) {
		next = { ...next, primaryDateProperty: timeline.startKey ?? "" };
	}
	if (was.endKey !== timeline.endKey) next = { ...next, endDateProperty: timeline.endKey ?? null };
	if (was.laneKey !== timeline.laneKey) next = { ...next, swimlaneBy: timeline.laneKey ?? null };
	if (was.scale !== timeline.scale) next = { ...next, pxPerDay: SCALE_PX_PER_DAY[timeline.scale] };
	if (was.showToday !== timeline.showToday) next = { ...next, showNow: timeline.showToday };
	if (was.showWeekends !== timeline.showWeekends) {
		next = { ...next, showWeekends: timeline.showWeekends };
	}
	if (was.colorKey !== timeline.colorKey) next = { ...next, colorBy: timeline.colorKey ?? null };
	if (was.dependencyKey !== timeline.dependencyKey) {
		next = { ...next, showDependencies: timeline.dependencyKey !== undefined };
	}
	return next === layout ? base : { ...base, layoutOptions: next };
}

/* ── The whole view ──────────────────────────────────────────────────── */

export function listViewToViewState(view: ListView): ViewState {
	const grid = view.kind === ListViewKind.Grid ? (view.layoutOptions as GridLayoutOptions) : null;
	const groupBy = view.kind === ListViewKind.Board ? boardGroupBy(view) : undefined;
	return {
		id: view.id,
		name: view.name,
		kind: VIEW_KIND[view.kind],
		properties: columnsWithTitle(view.columns).map(viewPropertyOf),
		filter: { id: FILTER_ROOT_ID, operator: FilterOperator.And, rules: [] },
		sorts: [],
		frozenCount: grid?.pinFirstColumn ? 1 : 0,
		rowHeight: grid ? TO_ROW_HEIGHT[grid.rowHeight] : RowHeight.Medium,
		wrap: grid?.wrap === true,
		...(groupBy ? { groupBy } : {}),
		...(view.kind === ListViewKind.Gallery ? { card: galleryCard(view) } : {}),
		...(view.kind === ListViewKind.Chart ? { chart: chartState(view) } : {}),
		...(view.kind === ListViewKind.Calendar ? { calendar: calendarState(view) } : {}),
		...(view.kind === ListViewKind.Timeline ? { timeline: timelineState(view) } : {}),
	};
}

/**
 * Fold a grid `ViewState` back onto the saved view it was derived from. The
 * kind never changes here: switching layouts goes through the app's view
 * settings (`applyViewConfig`), which also builds the new kind's layout
 * options, so the grid is only ever offered the current kind.
 */
export function viewStateToListView(state: ViewState, base: ListView): ListView {
	let view = base;
	if (state.name !== base.name) view = { ...view, name: state.name };
	const columns = columnsFromViewProperties(state.properties, base.columns);
	if (JSON.stringify(columns) !== JSON.stringify(base.columns)) view = { ...view, columns };
	switch (base.kind) {
		case ListViewKind.Grid:
			return gridFromState(state, view);
		case ListViewKind.Board:
			return boardFromState(state, view);
		case ListViewKind.Gallery:
			return galleryFromState(state, view);
		case ListViewKind.Chart:
			return chartFromState(state, view);
		case ListViewKind.Calendar:
			return calendarFromState(state, view);
		case ListViewKind.Timeline:
			return timelineFromState(state, view);
		case ListViewKind.List:
			return view;
	}
}

/**
 * Grid state the saved view has no field for, carried over from the grid's
 * last report so it survives a re-derive: hidden and date-bucketed groups,
 * rows opened in place, the filter row. Session-only by design.
 */
export function withSessionState(derived: ViewState, last: ViewState | undefined): ViewState {
	if (!last || last.id !== derived.id) return derived;
	let next = derived;
	if (derived.groupBy && last.groupBy && last.groupBy.key === derived.groupBy.key) {
		next = {
			...next,
			groupBy: {
				...derived.groupBy,
				hidden: last.groupBy.hidden,
				...(last.groupBy.dateBucket ? { dateBucket: last.groupBy.dateBucket } : {}),
			},
		};
	}
	if (last.expanded) next = { ...next, expanded: last.expanded };
	if (last.filterRow !== undefined) next = { ...next, filterRow: last.filterRow };
	return next;
}
