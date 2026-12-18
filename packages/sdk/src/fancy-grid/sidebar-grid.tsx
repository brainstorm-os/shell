/**
 * `<SidebarGrid>` — the master/detail sidebar list (Notes, Contacts, Books)
 * on fancy-grid: one list view of host-drawn rows, optional computed
 * sections, the open record controlled by the host, and the shared object
 * menu on right-click and on each row's ⋯.
 *
 * The host hands over records already filtered and in display order; rows
 * keep that order inside each section, and sections appear in the order
 * their first record does.
 */

import { FancyGrid } from "@react-fancy-grid/core/grid";
import {
	type GridConfig,
	type GridCtx,
	GridMenu,
	type KeyboardConfig,
	type LifecycleConfig,
	PropertyKind,
	type PropertySpec,
	RowOpenTrigger,
	SourceKind,
	type StoreSource,
	ViewKind,
} from "@react-fancy-grid/core/types";
import {
	type MouseEvent as ReactMouseEvent,
	type ReactNode,
	useCallback,
	useLayoutEffect,
	useMemo,
	useRef,
} from "react";
import { ObjectMenuMoreButton, type OpenObjectMenuOptions } from "../object-menu";
import { matchesChord } from "../shortcut/chord";
import { withBrainstormGrid } from "./bridge";
import { useFancyGridLocale } from "./locale";

export type SidebarGridSection = {
	/** Stable within one render; records sharing it share a heading. */
	id: string;
	label: string;
};

export type SidebarGridProps<TRecord> = {
	/** Grid id, unique per surface. */
	id: string;
	/** The list's accessible name. */
	label: string;
	/** Already filtered, in display order. */
	records: readonly TRecord[];
	getId: (record: TRecord) => string;
	/** Plain text of a row, for the grid's own title cell. */
	getTitle: (record: TRecord) => string;
	/** A row's content. Keep it referentially stable: rows redraw when it changes. */
	render: (record: TRecord) => ReactNode;
	/** Height the virtualiser assumes before a row is measured. */
	rowHeight: number;
	/** Puts each record under a heading; leave out for a flat list. Keep it stable too. */
	sectionOf?: ((record: TRecord) => SidebarGridSection) | undefined;
	/** The record open beside the list. */
	currentId: string | null;
	/** A click, Enter, or an arrow key landed on a record. */
	onOpen: (id: string) => void;
	/** A click with ⌘/Ctrl/Shift/Alt held. Return true when it was handled. */
	onModifiedClick?: ((id: string, event: ReactMouseEvent) => boolean) | undefined;
	/** The shared object menu for a row, on right-click and its ⋯; `null` for none. */
	recordMenu?: ((record: TRecord) => OpenObjectMenuOptions | null) | undefined;
	/** Accessible name of the row ⋯. Required with `recordMenu`. */
	moreActionsLabel?: string | undefined;
	/** A row is dragged out of the list (to an editor, another app). */
	onDragStart?: ((record: TRecord, dataTransfer: DataTransfer) => void) | undefined;
	/** Shown when there are no records. */
	emptyState?: ReactNode;
	className?: string | undefined;
};

const TITLE_KEY = "title";
const SECTION_KEY = "section";
const SECTIONED_VIEW = "sections";
const FLAT_VIEW = "flat";
const SECTION_HEIGHT = 30;
const ENTER_CHORD = "Enter";
const NAVIGATION_KEYS = new Set([
	"ArrowUp",
	"ArrowDown",
	"Home",
	"End",
	"PageUp",
	"PageDown",
	ENTER_CHORD,
]);

type Sections = {
	byRecord: Map<string, string>;
	labels: Map<string, string>;
	order: Map<string, number>;
};

function indexSections<TRecord>(
	records: readonly TRecord[],
	getId: (record: TRecord) => string,
	sectionOf: ((record: TRecord) => SidebarGridSection) | undefined,
): Sections {
	const sections: Sections = { byRecord: new Map(), labels: new Map(), order: new Map() };
	if (!sectionOf) return sections;
	for (const record of records) {
		const section = sectionOf(record);
		sections.byRecord.set(getId(record), section.id);
		if (!sections.order.has(section.id)) {
			sections.order.set(section.id, sections.order.size);
			sections.labels.set(section.id, section.label);
		}
	}
	return sections;
}

/**
 * A Store source over a React value: the snapshot is whatever the host
 * rendered last, and subscribers hear about it once React has committed.
 */
function useSnapshotSource<TRecord>(
	snapshot: TRecord[],
	getId: (record: TRecord) => string,
): StoreSource<TRecord> {
	const live = useRef({ snapshot, getId, listeners: new Set<() => void>() });
	live.current.getId = getId;
	const source = useMemo<StoreSource<TRecord>>(
		() => ({
			kind: SourceKind.Store,
			getId: (record) => live.current.getId(record),
			getSnapshot: () => live.current.snapshot,
			subscribe: (listener) => {
				live.current.listeners.add(listener);
				return () => live.current.listeners.delete(listener);
			},
		}),
		[],
	);
	useLayoutEffect(() => {
		if (live.current.snapshot === snapshot) return;
		live.current.snapshot = snapshot;
		for (const listener of [...live.current.listeners]) listener();
	}, [snapshot]);
	return source;
}

function hasModifier(event: ReactMouseEvent): boolean {
	return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

export function SidebarGrid<TRecord>({
	id,
	label,
	records,
	getId,
	getTitle,
	render,
	rowHeight,
	sectionOf,
	currentId,
	onOpen,
	onModifiedClick,
	recordMenu,
	moreActionsLabel,
	onDragStart,
	emptyState,
	className,
}: SidebarGridProps<TRecord>): ReactNode {
	const locale = useFancyGridLocale();

	// A new array whenever the sections move, so the grid regroups even when
	// the records themselves did not change.
	const { snapshot, sections } = useMemo(
		() => ({
			snapshot: [...records],
			sections: indexSections(records, getId, sectionOf),
		}),
		[records, getId, sectionOf],
	);
	const source = useSnapshotSource(snapshot, getId);

	const live = useRef({ sections, getId, getTitle, currentId, onOpen });
	live.current = { sections, getId, getTitle, currentId, onOpen };

	const properties = useMemo<PropertySpec<TRecord>[]>(
		() => [
			{
				key: TITLE_KEY,
				kind: PropertyKind.Text,
				name: TITLE_KEY,
				primary: true,
				getValue: (record) => live.current.getTitle(record),
			},
			{
				key: SECTION_KEY,
				kind: PropertyKind.Text,
				name: SECTION_KEY,
				defaultHidden: true,
				getValue: (record) => live.current.sections.byRecord.get(live.current.getId(record)) ?? "",
				group: {
					getGroupId: (value: string) => value,
					getLabel: (sectionId: string) => live.current.sections.labels.get(sectionId) ?? sectionId,
					compare: (a: string, b: string) =>
						(live.current.sections.order.get(a) ?? 0) - (live.current.sections.order.get(b) ?? 0),
				},
			},
		],
		[],
	);

	const renderRow = useCallback(
		(record: TRecord) => {
			const recordId = getId(record);
			return (
				// biome-ignore lint/a11y/useKeyWithClickEvents: the grid owns the keyboard (arrows move, Enter opens) — kbn-onclick-exempt (this line must sit directly above <div>: both biome and the onclick audit read the element line).
				<div
					className="bs-sidebar-grid__row bs-object-menu__host bs-object-menu__host--row"
					onClick={(event) => {
						// A native drag claims the press, so the grid never focuses
						// itself on mousedown; focus it here so the arrow keys follow.
						const grid = event.currentTarget.closest<HTMLElement>(".fg-grid");
						grid?.focus({ preventScroll: true });
						if (hasModifier(event) && onModifiedClick?.(recordId, event)) event.stopPropagation();
					}}
				>
					<div className="bs-sidebar-grid__content">{render(record)}</div>
					{recordMenu && moreActionsLabel ? (
						<ObjectMenuMoreButton
							moreActionsLabel={moreActionsLabel}
							context={() => recordMenu(record)}
						/>
					) : null}
				</div>
			);
		},
		[getId, render, recordMenu, moreActionsLabel, onModifiedClick],
	);

	const keyboard = useMemo<KeyboardConfig<TRecord>>(
		() => ({
			onKeyDown: (event, ctx: GridCtx<TRecord>) => {
				if (!NAVIGATION_KEYS.has(event.key)) return false;
				// Arrow keys move from the active cell; start them from the
				// record open beside the list, wherever that came from.
				const current = live.current.currentId;
				if (current && ctx.activeCell?.recordId !== current && ctx.getRecord(current)) {
					ctx.setActiveCell({ recordId: current, key: TITLE_KEY });
				}
				if (!matchesChord(event.nativeEvent, ENTER_CHORD)) return false;
				const target = ctx.activeCell?.recordId ?? current;
				if (!target) return false;
				event.preventDefault();
				live.current.onOpen(target);
				return true;
			},
		}),
		[],
	);

	const lifecycle = useMemo<LifecycleConfig<TRecord>>(
		() => ({
			onCurrentRecordChange: (next) => {
				if (next) live.current.onOpen(next);
			},
			// Opening the record that is already current does not change it.
			onRecordOpen: (record) => {
				const recordId = live.current.getId(record);
				if (recordId === live.current.currentId) live.current.onOpen(recordId);
			},
			...(onDragStart
				? {
						onRecordDragStart: (dragged: TRecord[], dataTransfer: DataTransfer) => {
							const first = dragged[0];
							if (!first) return false;
							onDragStart(first, dataTransfer);
							return true;
						},
					}
				: {}),
		}),
		[onDragStart],
	);

	const config = useMemo<GridConfig<TRecord>>(
		() =>
			withBrainstormGrid<TRecord>(
				{
					// The view name is the grid's accessible name; uncontrolled views
					// keep the first one they saw, so a new label is a new grid.
					id: `${id}:${label}`,
					properties,
					source,
					currentRecordId: currentId,
					views: {
						initial: [
							{
								id: SECTIONED_VIEW,
								name: label,
								kind: ViewKind.List,
								groupBy: { key: SECTION_KEY, collapsed: [], hidden: [], order: [] },
							},
							{ id: FLAT_VIEW, name: label, kind: ViewKind.List },
						],
						activeId: sectionOf ? SECTIONED_VIEW : FLAT_VIEW,
						list: { render: renderRow, estimateHeight: () => rowHeight },
					},
					features: {
						columnResize: false,
						columnReorder: false,
						columnVisibility: false,
						columnRename: false,
						propertyEditing: false,
						frozen: false,
						rowSelection: false,
						rowReorder: false,
						rowExpansion: false,
						externalDrag: !!onDragStart,
						rangeSelection: false,
						clipboard: false,
						editing: false,
						grouping: { footers: false, dateBuckets: [], orders: [], lanes: false },
						aggregates: false,
						inlineCreate: false,
						search: false,
						filtering: false,
						filterRow: false,
						sorting: false,
						wrap: false,
						rowHeight: false,
						views: {
							create: false,
							rename: false,
							duplicate: false,
							remove: false,
							reorder: false,
							kinds: [ViewKind.List],
						},
						rowOpen: { trigger: RowOpenTrigger.RowClick },
					},
					chrome: {
						toolbar: false,
						filterBar: false,
						selectionBar: false,
						emptyState,
						metrics: { listRowHeight: rowHeight, groupHeight: SECTION_HEIGHT },
					},
					menus: { [GridMenu.RowContext]: false },
					keyboard,
					lifecycle,
				},
				{
					locale,
					...(recordMenu
						? {
								recordMenu: (menuRecords: TRecord[]) => {
									const first = menuRecords[0];
									return first ? recordMenu(first) : null;
								},
							}
						: {}),
				},
			),
		[
			id,
			label,
			properties,
			source,
			currentId,
			sectionOf,
			renderRow,
			rowHeight,
			onDragStart,
			emptyState,
			keyboard,
			lifecycle,
			locale,
			recordMenu,
		],
	);

	return (
		<FancyGrid
			config={config}
			className={className ? `bs-sidebar-grid ${className}` : "bs-sidebar-grid"}
		/>
	);
}
