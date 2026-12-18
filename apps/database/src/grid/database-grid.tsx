/**
 * The Database's views on `@react-fancy-grid/core` (Grid-4 / Grid-6): grid,
 * list, board, gallery, chart, calendar and timeline are one grid whose
 * active view is the saved `ListView`, adapted by `view-state.ts`.
 *
 * What stays with the app, and why:
 *   - membership and order: `rows` arrive filtered and sorted by
 *     `compileView` (the predicate contract shared with the entities
 *     service and the embedded block), so the grid's own filter, sort and
 *     search are off, and a manual reorder writes the view's `manualOrder`;
 *   - the header chrome (view tabs, "+ New", filter bar, view settings),
 *     the selection bar with bulk edit, the inspector, and undo;
 *   - every write: the store source's `update` turns a grid patch into the
 *     stored shape (`writeValue`), refuses locked records, and hands the
 *     patch to the app's optimistic `persistEntityPatches`;
 *   - cross-app drag out (a grip beside the record's icon) and in (a board
 *     column takes an object dropped from another app), and OS file drops,
 *     which bubble to the stage's own handler.
 */

import {
	type Dictionary,
	DragPayloadKind,
	type ObjectDragItem,
	type ObjectDragPayload,
	type PropertyDef,
} from "@brainstorm-os/sdk-types";
import { isEntityLocked } from "@brainstorm-os/sdk/entity-lock";
import { useFancyGridLocale, withBrainstormGrid } from "@brainstorm-os/sdk/fancy-grid";
import { Icon, IconName } from "@brainstorm-os/sdk/icon";
import {
	DropSemantic,
	effectForSemantic,
	useDragSource,
	useDropTarget,
} from "@brainstorm-os/sdk/object-dnd";
import type { OpenObjectMenuOptions } from "@brainstorm-os/sdk/object-menu";
import { useShortcut } from "@brainstorm-os/sdk/shortcut";
import { dndKitDrag } from "@react-fancy-grid/core/drag";
import {
	GridView,
	ListView as ListLayout,
	createFancyGrid,
	storeOf,
} from "@react-fancy-grid/core/grid";
import {
	BoardView,
	CalendarView,
	ChartView,
	GalleryView,
	TimelineView,
} from "@react-fancy-grid/core/layouts";
import {
	CardSize,
	type ChartData,
	type GridConfig,
	type GridCtx,
	GridHeight,
	PropertyKind,
	type PropertySpec,
	type RecordPatch,
	RowOpenTrigger,
	SourceKind,
	type TimelineScale,
	ViewKind,
	type ViewState,
} from "@react-fancy-grid/core/types";
import "@react-fancy-grid/core/runtime.css";
import "@brainstorm-os/sdk/fancy-grid.css";
import {
	type MouseEvent,
	type PointerEvent,
	type ReactElement,
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
} from "react";
import { t } from "../i18n";
import { TITLE_COLUMN_ID } from "../logic/column-layout";
import type { EntityRow, LinkRow } from "../logic/in-memory-entities";
import { readPropertyPath } from "../logic/in-memory-entities";
import { dependencyEdges } from "../logic/timeline-deps";
import { DomSlot } from "../react/dom-slot";
import { readFirstMedia, useFirstMediaVersion } from "../react/use-first-media";
import { useStableCallback } from "../react/use-stable-callback";
import { entityIcon, entityTitle } from "../render/cells";
import {
	type BoardLayoutOptions,
	type CalendarLayoutOptions,
	CalendarRecurring,
	type ChartLayoutOptions,
	GalleryCoverSource,
	type GalleryLayoutOptions,
	type GridLayoutOptions,
	type ListLayoutOptions,
	type ListView,
	ListViewKind,
	TimelineDensity,
	type TimelineLayoutOptions,
} from "../types/list-view";
import { coverUrlFor } from "./covers";
import { type PropertySpecs, buildPropertySpecs, toEpochMs } from "./property-specs";
import {
	CHART_KINDS,
	TIMELINE_DEPENDENCY_KEY,
	listViewToViewState,
	savedGroupKey,
	timelineScaleOf,
	viewKindOf,
	viewStateToListView,
	withSessionState,
} from "./view-state";

const DatabaseFancyGrid = createFancyGrid({
	layouts: {
		[ViewKind.Grid]: GridView,
		[ViewKind.List]: ListLayout,
		[ViewKind.Board]: BoardView,
		[ViewKind.Gallery]: GalleryView,
		[ViewKind.Chart]: ChartView,
		[ViewKind.Calendar]: CalendarView,
		[ViewKind.Timeline]: TimelineView,
	},
	drag: dndKitDrag,
});

/** The grid's id; also the `data-fg-grid-id` tests and the stage query by. */
export const DATABASE_GRID_ID = "database";

const ALL_GROUP_KINDS = Object.values(PropertyKind);

const LIST_ROW_HEIGHT: Record<ListLayoutOptions["density"], number> = {
	compact: 32,
	comfortable: 40,
};

const TIMELINE_ROW_HEIGHT: Record<TimelineDensity, number> = {
	[TimelineDensity.Compact]: 24,
	[TimelineDensity.Comfortable]: 36,
};

/** Half a year either side of today: where a yearly date (a birthday) is shown. */
const HALF_YEAR_MS = 183 * 24 * 60 * 60 * 1000;

/** This year's occurrence of a yearly date, within half a year of `now`. */
export function yearlyOccurrence(ms: number, now: number = Date.now()): number {
	const at = new Date(ms);
	const today = new Date(now);
	const candidate = new Date(at);
	candidate.setFullYear(today.getFullYear());
	if (candidate.getTime() < now - HALF_YEAR_MS) candidate.setFullYear(today.getFullYear() + 1);
	else if (candidate.getTime() > now + HALF_YEAR_MS) candidate.setFullYear(today.getFullYear() - 1);
	return candidate.getTime();
}

/** A yearly calendar shows this year's occurrence; a move keeps the stored year. */
export function keepStoredYear(stored: unknown, moved: unknown): unknown {
	const from = toEpochMs(stored);
	if (from === null || typeof moved !== "number") return moved;
	const at = new Date(moved);
	at.setFullYear(new Date(from).getFullYear());
	return at.getTime();
}

export type DatabaseGridProps = {
	view: ListView;
	/** The view's rows, filtered and in display order. */
	rows: ReadonlyArray<EntityRow>;
	/** Every entity: reference pickers, rollups, dependency arrows. */
	allRows: ReadonlyArray<EntityRow>;
	links: ReadonlyArray<LinkRow>;
	catalog: ReadonlyArray<PropertyDef>;
	dictionaries: Readonly<Record<string, Dictionary>>;
	displayName: (key: string) => string;
	selectedIds: ReadonlySet<string>;
	/** A record whose title should open for editing (a fresh row, Rename). */
	pendingTitleEditId: string | null;
	onPendingTitleEditHandled: () => void;
	/** Rows can be dragged into a manual order (the view has no sort). */
	manualOrder: boolean;
	emptyState: ReactNode;
	/** The Number chart: the app's single figure (`ChartType.Number`). */
	numberChart?: ReactElement | null;
	onViewChange: (next: ListView) => void;
	onWrite: (patches: Array<{ id: string; patch: Record<string, unknown> }>) => void | Promise<void>;
	/** A write was refused (a locked record). */
	onRejected: (reason: unknown) => void;
	onSelectionChange: (ids: string[]) => void;
	onCurrentChange: (id: string | null) => void;
	onOpen: (entity: EntityRow) => void;
	onReorder: (orderedIds: string[]) => void;
	recordMenu: (records: EntityRow[]) => OpenObjectMenuOptions | null;
	dragItems: (entity: EntityRow) => ObjectDragItem[];
	/** An object from another app dropped on a board column. */
	onDropObject?: ((groupKey: string, payload: ObjectDragPayload) => void) | undefined;
	saveDictionary?: ((dict: Dictionary) => Promise<void>) | undefined;
};

/** Keys a layout reads that may not be among the view's columns. */
function layoutKeys(view: ListView): string[] {
	const keys: Array<string | null | undefined> = [view.groupBy?.propertyId, view.coverProperty];
	switch (view.kind) {
		case ListViewKind.Board:
			keys.push((view.layoutOptions as BoardLayoutOptions).swimlaneBy);
			break;
		case ListViewKind.Calendar: {
			const layout = view.layoutOptions as CalendarLayoutOptions;
			keys.push(layout.primaryDateProperty, layout.colorBy);
			break;
		}
		case ListViewKind.Timeline: {
			const layout = view.layoutOptions as TimelineLayoutOptions;
			keys.push(
				layout.primaryDateProperty,
				layout.endDateProperty,
				layout.swimlaneBy,
				layout.colorBy,
				layout.labelProperty,
			);
			break;
		}
		case ListViewKind.Chart:
			keys.push((view.layoutOptions as ChartLayoutOptions).valueProperty);
			break;
		default:
			break;
	}
	return keys.filter((k): k is string => typeof k === "string" && k.length > 0);
}

/** Keys a calendar or timeline places records by: always dates to the grid. */
function dateKeys(view: ListView): string[] {
	if (view.kind === ListViewKind.Calendar) {
		const key = (view.layoutOptions as CalendarLayoutOptions).primaryDateProperty;
		return key ? [key] : [];
	}
	if (view.kind === ListViewKind.Timeline) {
		const layout = view.layoutOptions as TimelineLayoutOptions;
		return [layout.primaryDateProperty, layout.endDateProperty].filter(
			(k): k is string => typeof k === "string" && k.length > 0,
		);
	}
	return [];
}

function asDateSpec(spec: PropertySpec<EntityRow>, yearly: boolean): PropertySpec<EntityRow> {
	const read = (row: EntityRow): number | null => {
		const ms = toEpochMs(readPropertyPath(row, spec.key));
		return ms !== null && yearly ? yearlyOccurrence(ms) : ms;
	};
	const { cell: _cell, ...rest } = spec as PropertySpec<EntityRow> & { cell?: unknown };
	return {
		...(rest as Omit<PropertySpec<EntityRow>, "kind" | "cell">),
		kind: PropertyKind.Date,
		getValue: read,
	} as PropertySpec<EntityRow>;
}

function dependencySpec(
	view: ListView,
	allRows: ReadonlyArray<EntityRow>,
	links: ReadonlyArray<LinkRow>,
): PropertySpec<EntityRow> | null {
	if (view.kind !== ListViewKind.Timeline) return null;
	const layout = view.layoutOptions as TimelineLayoutOptions;
	if (!layout.showDependencies || layout.dependencyLinkTypes.length === 0) return null;
	const waitsFor = new Map<string, string[]>();
	const ids = new Set(allRows.map((r) => r.id));
	for (const edge of dependencyEdges(ids, links, layout.dependencyLinkTypes)) {
		const list = waitsFor.get(edge.toId) ?? [];
		list.push(edge.fromId);
		waitsFor.set(edge.toId, list);
	}
	const byId = new Map(allRows.map((r) => [r.id, r] as const));
	return {
		key: TIMELINE_DEPENDENCY_KEY,
		kind: PropertyKind.Reference,
		name: t("brainstorm.database.grid.dependsOn"),
		hidden: true,
		readonly: true,
		getValue: (row) => waitsFor.get(row.id) ?? [],
		search: () => [],
		resolve: (refs) =>
			refs.map((id) => {
				const row = byId.get(id);
				return { id, name: row ? entityTitle(row) : id };
			}),
	};
}

/** The record's icon, with the grip that starts a cross-app drag of it. */
function RecordHandle({
	row,
	dragItems,
	onPress,
}: {
	row: EntityRow;
	dragItems: (entity: EntityRow) => ObjectDragItem[];
	onPress: (id: string) => void;
}): ReactElement {
	const { dragHandleProps, dragging } = useDragSource({ getItems: () => dragItems(row) });
	// The drag session takes the pointer-down, so the grid never sees the
	// press that would focus it and make the record current (0.2.0).
	const onPointerDown = (event: PointerEvent<HTMLSpanElement>): void => {
		dragHandleProps.onPointerDown(event);
		event.currentTarget.closest<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
		onPress(row.id);
	};
	return (
		<span
			className="db-grid__handle"
			data-entity-id={row.id}
			data-dragging={dragging ? "true" : undefined}
		>
			<span
				className="db-grid__grip"
				data-fg-interactive=""
				data-testid="db-grid-grip"
				aria-label={t("brainstorm.database.grid.dragObject", { name: entityTitle(row) })}
				data-bs-tooltip={t("brainstorm.database.grid.dragObject", { name: entityTitle(row) })}
				{...dragHandleProps}
				onPointerDown={onPointerDown}
			>
				<Icon name={IconName.DragHandle} size={14} />
			</span>
			<DomSlot
				className="db-grid__icon"
				build={() => entityIcon(row, 16)}
				deps={[row.id, row.properties.icon]}
			/>
		</span>
	);
}

/** The option colour a calendar bar takes from `colorBy`. */
function CalendarEntry({
	row,
	colour,
}: {
	row: EntityRow;
	colour: string | undefined;
}): ReactElement {
	return (
		<span className="db-grid__calendar-entry">
			{colour ? (
				<span className="db-grid__calendar-dot" style={{ background: colour }} aria-hidden="true" />
			) : null}
			<span className="db-grid__calendar-title">{entityTitle(row)}</span>
		</span>
	);
}

/** A record store over the rows the app hands in on each render. */
function useRowSource(rows: ReadonlyArray<EntityRow>) {
	const rowsRef = useRef(rows);
	const snapshotRef = useRef<EntityRow[]>([...rows]);
	const listeners = useRef(new Set<() => void>());
	if (rowsRef.current !== rows) {
		rowsRef.current = rows;
		snapshotRef.current = [...rows];
	}
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new rows array is the change to announce.
	useLayoutEffect(() => {
		for (const listener of [...listeners.current]) listener();
	}, [rows]);
	return useMemo(
		() => ({
			getSnapshot: () => snapshotRef.current,
			subscribe: (listener: () => void) => {
				listeners.current.add(listener);
				return () => listeners.current.delete(listener);
			},
		}),
		[],
	);
}

function sameRow(a: EntityRow, b: EntityRow): boolean {
	if (a === b) return true;
	if (a.updatedAt !== b.updatedAt || a.deletedAt !== b.deletedAt || a.type !== b.type) return false;
	const ak = Object.keys(a.properties);
	if (ak.length !== Object.keys(b.properties).length) return false;
	return ak.every((k) => a.properties[k] === b.properties[k]);
}

/** Turn the grid's patches into stored writes; a locked record or a key the
 *  grid may not write is refused before anything reaches the vault. */
export function storedPatches(
	patches: ReadonlyArray<RecordPatch<EntityRow>>,
	byId: ReadonlyMap<string, EntityRow>,
	specs: PropertySpecs,
	isLocked: (row: EntityRow) => boolean,
): Array<{ id: string; patch: Record<string, unknown> }> {
	const out: Array<{ id: string; patch: Record<string, unknown> }> = [];
	for (const { id, changes } of patches) {
		const row = byId.get(id);
		if (!row) continue;
		if (isLocked(row)) throw new LockedRecordError(id);
		const patch: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(changes)) {
			const write = specs.writeValue(key, value);
			if (write) patch[write[0]] = write[1];
		}
		if (Object.keys(patch).length > 0) out.push({ id, patch });
	}
	return out;
}

export class LockedRecordError extends Error {
	constructor(readonly entityId: string) {
		super(`record ${entityId} is locked`);
		this.name = "LockedRecordError";
	}
}

/** The manual order after moving `ids` in front of `beforeId` (null: the end). */
export function reorderedIds(
	current: ReadonlyArray<string>,
	ids: ReadonlyArray<string>,
	beforeId: string | null,
): string[] {
	const moving = new Set(ids);
	const rest = current.filter((id) => !moving.has(id));
	const at = beforeId === null ? rest.length : rest.indexOf(beforeId);
	rest.splice(at < 0 ? rest.length : at, 0, ...ids);
	return rest;
}

function sameIds(a: ReadonlyArray<string>, b: ReadonlySet<string>): boolean {
	return a.length === b.size && a.every((id) => b.has(id));
}

export function DatabaseGrid(props: DatabaseGridProps): ReactElement {
	const { view, rows, allRows, links, selectedIds } = props;
	const locale = useFancyGridLocale();
	const source = useRowSource(rows);

	const onViewChange = useStableCallback(props.onViewChange);
	const onWrite = useStableCallback(props.onWrite);
	const onRejected = useStableCallback(props.onRejected);
	const onSelectionChange = useStableCallback(props.onSelectionChange);
	const onCurrentChange = useStableCallback(props.onCurrentChange);
	const onOpen = useStableCallback(props.onOpen);
	const onReorder = useStableCallback(props.onReorder);
	const recordMenu = useStableCallback(props.recordMenu);
	const dragItems = useStableCallback(props.dragItems);
	const onDropObject = useStableCallback(props.onDropObject ?? (() => undefined));
	const hasDropObject = props.onDropObject !== undefined;
	const saveDictionary = props.saveDictionary;

	const byId = useMemo(() => new Map(allRows.map((r) => [r.id, r] as const)), [allRows]);

	const specs = useMemo(() => {
		const built = buildPropertySpecs({
			columns: view.columns,
			extraKeys: layoutKeys(view),
			rows,
			byId,
			catalog: props.catalog,
			dictionaries: props.dictionaries,
			displayName: props.displayName,
			saveDictionary,
		});
		const yearly =
			view.kind === ListViewKind.Calendar &&
			(view.layoutOptions as CalendarLayoutOptions).recurring === CalendarRecurring.Yearly;
		const forced = new Set(dateKeys(view));
		const specList = built.specs.map((spec) =>
			forced.has(spec.key) && (spec.kind !== PropertyKind.Date || yearly)
				? asDateSpec(spec, yearly)
				: spec,
		);
		const deps = dependencySpec(view, allRows, links);
		if (deps) specList.push(deps);
		return { ...built, specs: specList };
	}, [
		view,
		rows,
		byId,
		allRows,
		links,
		props.catalog,
		props.dictionaries,
		props.displayName,
		saveDictionary,
	]);

	const lastState = useRef<ViewState | undefined>(undefined);
	const viewState = useMemo(
		() => withSessionState(listViewToViewState(view), lastState.current),
		[view],
	);

	const ctxRef = useRef<GridCtx<EntityRow> | null>(null);
	const onPendingTitleEditHandled = useStableCallback(props.onPendingTitleEditHandled);

	const coverOn =
		view.kind === ListViewKind.Gallery &&
		(view.layoutOptions as GalleryLayoutOptions).coverSource === GalleryCoverSource.FirstMedia;
	const mediaVersion = useFirstMediaVersion(coverOn);

	const currentId = selectedIds.size === 1 ? ([...selectedIds][0] ?? null) : null;

	// biome-ignore lint/correctness/useExhaustiveDependencies: mediaVersion re-reads first-media covers once one resolves.
	const config = useMemo((): GridConfig<EntityRow> => {
		const kind = viewKindOf(view.kind);
		const grouped =
			view.kind === ListViewKind.Board ||
			view.kind === ListViewKind.Chart ||
			view.kind === ListViewKind.Timeline;
		const gridLayout =
			view.kind === ListViewKind.Grid ? (view.layoutOptions as GridLayoutOptions) : null;
		const listLayout =
			view.kind === ListViewKind.List ? (view.layoutOptions as ListLayoutOptions) : null;
		const boardLayout =
			view.kind === ListViewKind.Board ? (view.layoutOptions as BoardLayoutOptions) : null;
		const timelineLayout =
			view.kind === ListViewKind.Timeline ? (view.layoutOptions as TimelineLayoutOptions) : null;
		const galleryLayout =
			view.kind === ListViewKind.Gallery ? (view.layoutOptions as GalleryLayoutOptions) : null;
		const calendarLayout =
			view.kind === ListViewKind.Calendar ? (view.layoutOptions as CalendarLayoutOptions) : null;
		const colourSpec = calendarLayout?.colorBy
			? specs.specs.find((s) => s.key === calendarLayout.colorBy)
			: undefined;
		const labelKey = timelineLayout?.labelProperty ?? null;

		const yearlyKey =
			calendarLayout?.recurring === CalendarRecurring.Yearly
				? calendarLayout.primaryDateProperty
				: null;
		return withBrainstormGrid<EntityRow>(
			{
				id: DATABASE_GRID_ID,
				properties: specs.specs,
				source: {
					kind: SourceKind.Store,
					getId: (row) => row.id,
					getSnapshot: source.getSnapshot,
					subscribe: source.subscribe,
					isEqual: sameRow,
					update: async (patches) => {
						const writes = storedPatches(patches, byId, specs, isEntityLocked);
						if (yearlyKey) {
							for (const write of writes) {
								if (!(yearlyKey in write.patch)) continue;
								const row = byId.get(write.id);
								write.patch[yearlyKey] = keepStoredYear(
									row ? readPropertyPath(row, yearlyKey) : null,
									write.patch[yearlyKey],
								);
							}
						}
						if (writes.length > 0) await onWrite(writes);
					},
					...(props.manualOrder
						? {
								reorder: (ids: string[], beforeId: string | null) =>
									onReorder(
										reorderedIds(
											source.getSnapshot().map((r) => r.id),
											ids,
											beforeId,
										),
									),
							}
						: {}),
				},
				views: {
					value: [viewState],
					activeId: view.id,
					onChange: (views, activeId, ctx) => {
						const next = views.find((v) => v.id === activeId) ?? views[0];
						if (!next) return;
						lastState.current = next;
						ctxRef.current = ctx;
						const saved = viewStateToListView(next, view);
						if (saved !== view) onViewChange(saved);
					},
					cards: {
						getCover: (row) =>
							coverUrlFor(row, {
								coverSource: galleryLayout?.coverSource,
								coverProperty: view.coverProperty,
								firstMedia: coverOn ? readFirstMedia(row) : null,
							}),
					},
					chart: {
						kinds: CHART_KINDS,
						label: t("brainstorm.database.settings.chart.number"),
						render: (_data: ChartData) => props.numberChart ?? null,
					},
					calendar: {
						render: (row) => {
							const value = colourSpec ? readPropertyPath(row, colourSpec.key) : undefined;
							const options =
								colourSpec && "options" in colourSpec
									? typeof colourSpec.options === "function"
										? undefined
										: colourSpec.options
									: undefined;
							const colour =
								typeof value === "string" ? options?.find((o) => o.id === value)?.color : undefined;
							return <CalendarEntry row={row} colour={colour} />;
						},
					},
					...(labelKey
						? {
								timeline: {
									render: (row: EntityRow) => {
										const label = readPropertyPath(row, labelKey);
										return typeof label === "string" && label.length > 0 ? label : entityTitle(row);
									},
								},
							}
						: {}),
				},
				features: {
					filtering: false,
					filterRow: false,
					sorting: false,
					search: false,
					propertyEditing: false,
					inlineCreate: false,
					rowExpansion: false,
					externalDrag: false,
					rowReorder: props.manualOrder,
					frozen: { count: gridLayout?.pinFirstColumn ? 1 : 0, max: 1 },
					grouping: grouped ? { allowedKinds: ALL_GROUP_KINDS, lanes: true } : false,
					views: {
						create: false,
						rename: false,
						duplicate: false,
						remove: false,
						reorder: false,
						kinds: [kind],
					},
					rowOpen: { trigger: RowOpenTrigger.RowClick },
				},
				chrome: {
					toolbar: false,
					filterBar: false,
					selectionBar: false,
					height: GridHeight.Fill,
					emptyState: props.emptyState,
					rowNumbers: gridLayout?.showRowNumbers === true,
					getRecordIcon: (row, ctx) => {
						ctxRef.current = ctx;
						return listLayout?.showIcon === false ? null : (
							<RecordHandle row={row} dragItems={dragItems} onPress={(id) => ctx.setCurrentRecord(id)} />
						);
					},
					metrics: {
						...(listLayout ? { listRowHeight: LIST_ROW_HEIGHT[listLayout.density] } : {}),
						...(boardLayout
							? {
									boardColumnWidth: {
										[CardSize.Small]: boardLayout.columnWidth,
										[CardSize.Medium]: boardLayout.columnWidth,
										[CardSize.Large]: boardLayout.columnWidth,
									},
								}
							: {}),
						...(timelineLayout
							? {
									timelineRowHeight: TIMELINE_ROW_HEIGHT[timelineLayout.density],
									timelineDayWidth: {
										[timelineScaleOf(timelineLayout.pxPerDay)]: timelineLayout.pxPerDay,
									} as Partial<Record<TimelineScale, number>>,
								}
							: {}),
					},
				},
				currentRecordId: currentId,
				lifecycle: {
					onCurrentRecordChange: (id) => onCurrentChange(id),
					onSelectionChange: (ids, ctx) => {
						ctxRef.current = ctx;
						onSelectionChange(ids);
					},
					onRecordOpen: (row) => onOpen(row),
					onError: (error) => onRejected(error),
				},
			},
			{
				locale,
				recordMenu: (records) => recordMenu(records),
			},
		);
	}, [
		view,
		viewState,
		specs,
		source,
		byId,
		currentId,
		locale,
		props.manualOrder,
		props.emptyState,
		props.numberChart,
		coverOn,
		mediaVersion,
		onViewChange,
		onWrite,
		onRejected,
		onSelectionChange,
		onCurrentChange,
		onOpen,
		onReorder,
		recordMenu,
		dragItems,
	]);

	useEffect(() => {
		const ctx = ctxRef.current;
		if (!ctx) return;
		if (sameIds(ctx.selection, selectedIds)) return;
		if (selectedIds.size <= 1 && ctx.selection.length === 0) return;
		ctx.setSelection(selectedIds.size <= 1 ? [] : [...selectedIds]);
	}, [selectedIds]);

	// fancy-grid 0.2.0 leaves the keyboard cursor where it was when the
	// current record changes from outside (inspector prev / next, a click
	// the host turned into a selection); the next arrow would start there.
	useEffect(() => {
		const ctx = ctxRef.current;
		if (!ctx || !currentId || ctx.activeCell?.recordId === currentId) return;
		if (!ctx.getRecord(currentId)) return;
		ctx.setActiveCell({
			recordId: currentId,
			key: ctx.activeCell?.key ?? ctx.columns[0]?.key ?? TITLE_COLUMN_ID,
		});
	}, [currentId]);

	const pendingTitleEditId = props.pendingTitleEditId;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a fresh record arrives with a later rows array; retry then.
	useEffect(() => {
		const ctx = ctxRef.current;
		if (!pendingTitleEditId || !ctx?.getRecord(pendingTitleEditId)) return;
		ctx.startEdit({ recordId: pendingTitleEditId, key: TITLE_COLUMN_ID });
		onPendingTitleEditHandled();
	}, [pendingTitleEditId, rows, onPendingTitleEditHandled]);

	const boardDrop = useDropTarget({
		nativeDisabled: true,
		accepts: (info) =>
			hasDropObject &&
			view.kind === ListViewKind.Board &&
			info.payloadKind === DragPayloadKind.Object &&
			groupAt(info.point) !== null,
		dropEffectFor: () => effectForSemantic(DropSemantic.SetProperty),
		onDrop: (payload, info) => {
			const group = groupAt(info.point);
			if (group !== null) onDropObject(savedGroupKey(group), payload);
		},
	});

	const hostRef = useRef<HTMLDivElement | null>(null);
	// 0.2.0 does nothing on Enter over a cell it cannot edit; open the record.
	useShortcut(
		"Enter",
		() => {
			const ctx = ctxRef.current;
			const id = ctx?.activeCell?.recordId ?? ctx?.currentRecordId ?? null;
			if (!ctx || ctx.editingCell || !id) return;
			const row = byId.get(id);
			if (row) onOpen(row);
		},
		{ target: { kind: "scope", ref: hostRef } },
	);
	const groupAt = useCallback((point: { x: number; y: number }): string | null => {
		const host = hostRef.current;
		if (!host || typeof document === "undefined") return null;
		const hit = document.elementFromPoint(point.x, point.y);
		if (!hit || !host.contains(hit)) return null;
		return hit.closest<HTMLElement>("[data-board-group]")?.dataset.boardGroup ?? null;
	}, []);
	const setHost = useCallback(
		(element: HTMLDivElement | null) => {
			hostRef.current = element;
			boardDrop.dropRef(element);
		},
		[boardDrop.dropRef],
	);

	// 0.2.0 ignores a modified click on a row; it extends the selection here,
	// the way the old views did (Cmd / Ctrl toggles, Shift selects a range).
	const onModifiedClick = (event: MouseEvent<HTMLDivElement>): void => {
		const ctx = ctxRef.current;
		if (!ctx || event.button !== 0) return;
		if (!(event.metaKey || event.ctrlKey || event.shiftKey)) return;
		const target = event.target as Element;
		if (target.closest("[data-fg-interactive], .fg-gutter, input, button, [contenteditable]")) return;
		const lineId = target.closest<HTMLElement>("[data-line]")?.dataset.line;
		const store = storeOf(ctx);
		const line = lineId ? store.lineOf({ recordId: "", lineId }) : undefined;
		if (!line) return;
		if (ctx.selection.length === 0 && currentId && currentId !== line.recordId)
			ctx.setSelection([currentId]);
		store.toggleSelection(line.recordId, event.shiftKey);
	};

	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: the grid owns the keyboard; Space / Shift+arrows select there.
		<div
			ref={setHost}
			onClick={onModifiedClick}
			className="db-grid"
			data-view-kind={view.kind}
			data-drop-over={boardDrop.isOver ? "true" : undefined}
		>
			<DatabaseFancyGrid config={config} />
		</div>
	);
}
