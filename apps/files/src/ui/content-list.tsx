/**
 * The folder-contents list, drawn by `@react-fancy-grid/core` (Grid-5): List
 * mode is the grid's list layout, the tile modes (Icon list, Grid, Gallery)
 * its gallery layout; both draw every record as the Files row below
 * (`views.list.render` / `views.cards.render`) — 9.8.6 inline rename, the
 * per-row object menu via the shared `<ObjectMenuTrigger>`, the DND-4/5
 * grips.
 *
 * The Files store owns selection; the grid's current record follows its
 * anchor, so arrows / a click move both. Enter opens, as a double-click
 * does. Rows drag out natively through the grid (BS-7,
 * `lifecycle.onRecordDragStart`) and onto folders (`onRecordDrop`); files
 * from the OS drop on the content area's upload zone around it.
 */

import { DragPayloadKind } from "@brainstorm-os/sdk-types";
import { CompositeHost, CompositeKey, Orientation, pickKeymap } from "@brainstorm-os/sdk/a11y";
import { EmptyState } from "@brainstorm-os/sdk/empty-state";
import {
	useFancyGridLocale,
	useRecordStore,
	withBrainstormGrid,
} from "@brainstorm-os/sdk/fancy-grid";
import { Icon, IconName } from "@brainstorm-os/sdk/icon";
import {
	DropSemantic,
	effectForSemantic,
	useDragSource,
	useDropTarget,
} from "@brainstorm-os/sdk/object-dnd";
import { ObjectMenuTrigger } from "@brainstorm-os/sdk/object-menu";
import { useOsFileDrop } from "@brainstorm-os/sdk/os-file-drop";
import { matchesChord } from "@brainstorm-os/sdk/shortcut";
import {
	CardSize,
	GridMenu,
	PropertyKind,
	type PropertySpec,
	RowOpenTrigger,
	SourceKind,
	ViewKind,
	createFancyGrid,
	defineGrid,
} from "@react-fancy-grid/core";
import { GalleryView, GridView, ListView } from "@react-fancy-grid/core/layouts";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { t } from "../i18n";
import { useFilesT } from "../i18n-hooks";
import { dragItemsForEntry } from "../logic/drag-items";
import { hasActiveFilters } from "../logic/filters";
import {
	DEFAULT_LIST_COLUMNS,
	ListColumn,
	listIconTrack,
	listRowTemplate,
} from "../logic/list-columns";
import { RenameStatus } from "../logic/rename";
import { initialSelectionRange } from "../logic/rename";
import { SelectionModifier } from "../logic/selection";
import { CONTENT_LIST_OPEN_CHORD } from "../shortcuts";
import type { FilesStore } from "../store/use-files-store";
import { type Entity, FILE_TYPE, FOLDER_TYPE, readName } from "../types/entity";
import type { BrainstormRuntime } from "../types/runtime";
import { TileSize, ViewMode, isListMode } from "../view-mode";
import { formatBytes, formatTimeAgo, typeLabel } from "./entity-view";
import { filesObjectMenuContext } from "./object-menu-context";
import { RowGlyph } from "./row-glyph";

const DND_MIME = "application/x-brainstorm-entity";

/** Native HTML5 drag falls back to the browser's default drag image — a
 *  snapshot of the (transparent-background) row composited onto white, which
 *  reads as a stray white box following the cursor. Replace it with a small
 *  solid themed pill (file name + a count badge for a multi-selection). The
 *  element is appended off-screen, snapshotted by the browser during
 *  `dragstart`, then removed on the next frame. */
function applyDragImage(dataTransfer: DataTransfer, label: string, count: number): void {
	const ghost = document.createElement("div");
	ghost.className = "files-drag-image";
	const text = document.createElement("span");
	text.className = "files-drag-image__label";
	text.textContent = label;
	ghost.appendChild(text);
	if (count > 1) {
		const badge = document.createElement("span");
		badge.className = "files-drag-image__count";
		badge.textContent = String(count);
		ghost.appendChild(badge);
	}
	document.body.appendChild(ghost);
	dataTransfer.setDragImage(ghost, 12, 12);
	requestAnimationFrame(() => ghost.remove());
}

/** List-mode row pitch: the painted row is 1px shorter (styles.css) so
 *  adjacent selected / hovered rows keep a gutter. */
const LIST_ROW_HEIGHT = 36;
const LIST_ICON_SIZE = 18;

/** Tile geometry per size preset (9.8.11) — min width drives how many tiles
 *  share a row, height + icon scale with it so density changes feel uniform. */
type TileMetrics = { minWidth: number; height: number; icon: number };
type TileMetricsBySize = Record<TileSize, TileMetrics>;
const GRID_METRICS: TileMetricsBySize = {
	[TileSize.Small]: { minWidth: 96, height: 108, icon: 32 },
	[TileSize.Medium]: { minWidth: 120, height: 132, icon: 40 },
	[TileSize.Large]: { minWidth: 152, height: 164, icon: 52 },
};
const GALLERY_METRICS: TileMetricsBySize = {
	[TileSize.Small]: { minWidth: 144, height: 168, icon: 48 },
	[TileSize.Medium]: { minWidth: 180, height: 204, icon: 64 },
	[TileSize.Large]: { minWidth: 228, height: 256, icon: 84 },
};
/** Icon-list (9.8.10): Finder's "as Icons in a list" density — rows with a
 *  larger leading glyph that wrap into columns. Only the column width scales
 *  with the size preset; the row keeps its height and glyph. */
const ICON_LIST_METRICS: TileMetricsBySize = {
	[TileSize.Small]: { minWidth: 160, height: 48, icon: 28 },
	[TileSize.Medium]: { minWidth: 200, height: 48, icon: 28 },
	[TileSize.Large]: { minWidth: 248, height: 48, icon: 28 },
};

/** The tile modes draw through the grid's gallery layout; List alone is a
 *  one-lane list. */
function tileMetricsFor(mode: ViewMode): TileMetricsBySize | null {
	if (mode === ViewMode.Gallery) return GALLERY_METRICS;
	if (mode === ViewMode.Grid) return GRID_METRICS;
	if (mode === ViewMode.IconList) return ICON_LIST_METRICS;
	return null;
}

function iconSizeFor(mode: ViewMode, tileSize: TileSize): number {
	return tileMetricsFor(mode)?.[tileSize].icon ?? LIST_ICON_SIZE;
}

const CARD_SIZE: Record<TileSize, CardSize> = {
	[TileSize.Small]: CardSize.Small,
	[TileSize.Medium]: CardSize.Medium,
	[TileSize.Large]: CardSize.Large,
};

const FancyGrid = createFancyGrid({
	layouts: {
		[ViewKind.Grid]: GridView,
		[ViewKind.List]: ListView,
		[ViewKind.Gallery]: GalleryView,
	},
});

const NAME_KEY = "name";
const SECTION_KEY = "section";
const VIEW_ID = "contents";
const TILE_KEYMAP = pickKeymap(Orientation.Grid, CompositeHost.Listbox);

/** DND-5 (scope D) — read a stored file's decrypted bytes back through the asset
 *  protocol (the same source thumbnails use). PREFETCHED on pointerdown so the
 *  bytes are ready by `dragstart`: `webContents.startDrag` must reach main while
 *  the OS drag gesture is still live, so the slow part (the fetch) must NOT sit
 *  in the `dragstart` critical path. Returns null on missing service/asset.
 *  Exported for the DND-6 "Save to disk…" keyboard twin (same byte source as
 *  the drag-out grip). */
export async function fetchExportBytes(entity: Entity): Promise<Uint8Array | null> {
	const assetId = entity.properties.assetId;
	if (typeof assetId !== "string" || assetId === "") return null;
	try {
		const res = await fetch(`brainstorm://asset/${assetId}`);
		const bytes = new Uint8Array(await res.arrayBuffer());
		return bytes.length > 0 ? bytes : null;
	} catch {
		return null;
	}
}

function modifierFrom(event: React.MouseEvent): SelectionModifier {
	if (event.shiftKey) return SelectionModifier.Range;
	if (event.metaKey || event.ctrlKey) return SelectionModifier.Toggle;
	return SelectionModifier.None;
}

export type ContentListProps = {
	store: FilesStore;
	runtime: BrainstormRuntime | undefined;
	onOpen: (entity: Entity) => void;
	onCollision: (draft: string) => void;
	onCycle: (movingId: string, destId: string) => void;
	onEditIcon: (folderId: string) => void;
	onEditCover: (folderId: string) => void;
	/** DND-6 — see `ContentRowProps.onMoveTo` / `.onSaveToDisk`. */
	onMoveTo: (entity: Entity, anchor: HTMLElement | null) => void;
	onSaveToDisk: ((entity: Entity) => void) | undefined;
};

/** Section membership for the grouped list: the grid groups by a
 *  `section` property whose value is the store's section key, labelled and
 *  ordered as the store computed them. */
type Sections = {
	keyOf: ReadonlyMap<string, string>;
	labelOf: ReadonlyMap<string, string>;
	orderOf: ReadonlyMap<string, number>;
};

function sectionsFor(store: FilesStore): Sections | null {
	const sections = store.visibleSections;
	if (!sections) return null;
	const keyOf = new Map<string, string>();
	const labelOf = new Map<string, string>();
	const orderOf = new Map<string, number>();
	sections.forEach((section, index) => {
		labelOf.set(section.key, section.label);
		orderOf.set(section.key, index);
		for (let i = 0; i < section.count; i += 1) {
			const entity = store.visibleRows[section.startIndex + i];
			if (entity) keyOf.set(entity.id, section.key);
		}
	});
	return { keyOf, labelOf, orderOf };
}

function sectionsSignature(store: FilesStore): string {
	return (
		store.visibleSections
			?.map((section) => `${section.key}\u0000${section.label}\u0000${section.count}`)
			.join("\u0001") ?? ""
	);
}

/** The previous array while every element is the same object: the store
 *  rebuilds `visibleRows` on each render when grouped, and a new array would
 *  make the grid re-query an unchanged folder. */
function useStableRows(rows: Entity[]): Entity[] {
	const previous = useRef(rows);
	const prior = previous.current;
	if (prior !== rows && (prior.length !== rows.length || rows.some((row, i) => row !== prior[i]))) {
		previous.current = rows;
	}
	return previous.current;
}

const entityId = (entity: Entity): string => entity.id;

export function ContentList(props: ContentListProps) {
	const { store, onOpen } = props;
	const mode = store.viewMode;
	const tiles = tileMetricsFor(mode);
	const tile = tiles?.[store.tileSize] ?? null;
	const rows = useStableRows(store.visibleRows);
	const tr = useFilesT();
	const locale = useFancyGridLocale();
	/** Alt held over an intra-app drop = copy (membership-add), else move. */
	const copyDrop = useRef(false);
	const latest = useRef(props);
	latest.current = props;

	const iconTrack = useMemo(
		() => listIconTrack(iconSizeFor(mode, store.tileSize)),
		[mode, store.tileSize],
	);

	// 9.8.15 — Finder/OS drag-in upload, through the shared
	// `@brainstorm-os/sdk/os-file-drop` zone (9.8.17): EXTERNAL files only —
	// internal row drags ride DND_MIME and are ignored here.
	const osDrop = useOsFileDrop({
		onFiles: (files) => void store.uploadDroppedFiles(files),
		ignoreTypes: [DND_MIME],
	});

	// Sections are a List-mode layout; tile modes flow as one run.
	const signature = tiles ? "" : sectionsSignature(store);
	const grouped = signature !== "";
	// biome-ignore lint/correctness/useExhaustiveDependencies: `signature` + `rows` are the section content; `store` is a new object every render
	const sections = useMemo(() => (grouped ? sectionsFor(store) : null), [signature, rows]);

	const properties = useMemo<PropertySpec<Entity>[]>(
		() => [
			{
				key: NAME_KEY,
				kind: PropertyKind.Text,
				name: tr("brainstorm.files.sort.name"),
				primary: true,
				getValue: readName,
			},
			{
				key: SECTION_KEY,
				kind: PropertyKind.Custom,
				name: SECTION_KEY,
				// Not `hidden`: the grid only groups by an offered property. The rows
				// are host-drawn, so no layout shows it as a field.
				getValue: (entity) => sections?.keyOf.get(entity.id) ?? "",
				cell: { render: (key: string) => key },
				group: {
					getGroupId: (key: string) => key,
					getLabel: (key) => sections?.labelOf.get(key) ?? key,
					compare: (a, b) => (sections?.orderOf.get(a) ?? 0) - (sections?.orderOf.get(b) ?? 0),
				},
			},
		],
		[tr, sections],
	);

	const records = useRecordStore(rows);
	const source = useMemo(
		() => ({ kind: SourceKind.Store as const, getId: entityId, ...records }),
		[records],
	);

	const rowProps = {
		store,
		runtime: props.runtime,
		onOpen,
		onCollision: props.onCollision,
		onCycle: props.onCycle,
		onEditIcon: props.onEditIcon,
		onEditCover: props.onEditCover,
		onMoveTo: props.onMoveTo,
		onSaveToDisk: props.onSaveToDisk,
		iconTrack,
	};
	const render = (entity: Entity) => <ContentRow entity={entity} {...rowProps} />;

	const config = withBrainstormGrid(
		defineGrid<Entity>({
			id: "files-content",
			properties,
			source,
			currentRecordId: store.selection.anchorId,
			views: {
				initial: [
					{
						id: VIEW_ID,
						name: tr("brainstorm.files.contentList.label"),
						kind: tiles ? ViewKind.Gallery : ViewKind.List,
						...(tiles ? { card: { size: CARD_SIZE[store.tileSize] } } : {}),
						...(grouped ? { groupBy: { key: SECTION_KEY, collapsed: [], hidden: [], order: [] } } : {}),
					},
				],
				list: { render, estimateHeight: () => LIST_ROW_HEIGHT },
				cards: { render, ...(tile ? { estimateHeight: () => tile.height } : {}) },
			},
			features: {
				views: false,
				search: false,
				filtering: false,
				sorting: false,
				aggregates: false,
				editing: false,
				inlineCreate: false,
				rowSelection: false,
				rowReorder: false,
				rangeSelection: false,
				clipboard: false,
				columnResize: false,
				columnReorder: false,
				columnVisibility: false,
				frozen: false,
				rowHeight: false,
				rowExpansion: false,
				rowOpen: { trigger: RowOpenTrigger.RowClick },
				externalDrag: { accept: [DND_MIME] },
			},
			chrome: {
				toolbar: false,
				filterBar: false,
				selectionBar: false,
				metrics: {
					listRowHeight: LIST_ROW_HEIGHT,
					...(tiles
						? {
								galleryCardWidth: {
									[CardSize.Small]: tiles[TileSize.Small].minWidth,
									[CardSize.Medium]: tiles[TileSize.Medium].minWidth,
									[CardSize.Large]: tiles[TileSize.Large].minWidth,
								},
							}
						: {}),
				},
			},
			menus: { [GridMenu.RowContext]: false },
			keyboard: {
				defaults: {
					enterToEdit: false,
					typeToEdit: false,
					spaceToToggle: false,
					deleteToClear: false,
					selectAll: false,
					tabNavigation: false,
				},
				onKeyDown: (event, ctx) => {
					// Keys on a control inside a row (the rename field, a grip) are its own.
					if (event.target !== event.currentTarget) return false;
					const currentId = ctx.currentRecordId ?? ctx.activeCell?.recordId ?? null;
					if (matchesChord(event.nativeEvent, CONTENT_LIST_OPEN_CHORD)) {
						const entity = currentId ? ctx.getRecord(currentId) : undefined;
						if (!entity) return false;
						event.preventDefault();
						latest.current.onOpen(entity);
						return true;
					}
					if (!tiles) return false;
					const step = tileStep(TILE_KEYMAP[event.key], event.currentTarget);
					if (step === 0) return false;
					event.preventDefault();
					const ids = ctx.records.map(entityId);
					const from = currentId ? ids.indexOf(currentId) : -1;
					const to = from === -1 ? 0 : Math.min(ids.length - 1, Math.max(0, from + step));
					const nextId = ids[to];
					if (nextId) ctx.setCurrentRecord(nextId);
					return true;
				},
			},
			lifecycle: {
				// Arrow keys (and a plain click) move the current record; the
				// store's selection follows it, and so does the grid's cursor.
				onCurrentRecordChange: (id, ctx) => {
					if (!id) return;
					latest.current.store.selectRow(id, SelectionModifier.None);
					ctx.setActiveCell({ recordId: id, key: NAME_KEY });
				},
				onRecordDragStart: ([entity], dataTransfer) => {
					if (!entity) return false;
					const current = latest.current.store;
					if (isRenaming(current, entity.id)) return false;
					const ids = current.selection.selected.has(entity.id)
						? Array.from(current.selection.selected)
						: [entity.id];
					dataTransfer.setData(DND_MIME, JSON.stringify({ ids, sourceId: current.nav.current }));
					dataTransfer.setData("text/plain", readName(entity));
					dataTransfer.effectAllowed = "copyMove";
					applyDragImage(dataTransfer, readName(entity), ids.length);
					return true;
				},
				onRecordDrop: (target, dataTransfer, ctx) => {
					const folder = target.recordId ? ctx.getRecord(target.recordId) : undefined;
					if (folder?.type !== FOLDER_TYPE) return;
					dropOnFolder(latest.current, folder, dataTransfer, copyDrop.current);
				},
			},
		}),
		{ locale },
	);

	if (rows.length === 0) return <EmptyContent store={store} osDrop={osDrop} />;

	return (
		<div
			className="content-list"
			data-testid="content-list"
			data-view-mode={mode}
			data-os-drop={osDrop.isOver ? "true" : "false"}
			style={tile ? ({ "--files-tile-height": `${tile.height}px` } as React.CSSProperties) : undefined}
			{...osDrop.dropProps}
			onDragOverCapture={(event) => {
				if (!event.dataTransfer.types.includes(DND_MIME)) return;
				// 9.8.7 — Alt (macOS Option) = copy, mirroring Finder.
				copyDrop.current = event.altKey;
				event.dataTransfer.dropEffect = event.altKey ? "copy" : "move";
			}}
		>
			{/* The layout is chosen when the grid mounts: a new mode, tile size or
			    grouping on/off mounts a fresh one. */}
			<FancyGrid key={`${mode}:${store.tileSize}:${grouped}`} config={config} />
		</div>
	);
}

/** How many records an arrow moves in a tile mode: one along the row, a
 *  whole row up or down (the gallery lays out `n` tiles per row). */
function tileStep(key: CompositeKey | undefined, grid: Element): number {
	switch (key) {
		case CompositeKey.Next:
			return 1;
		case CompositeKey.Previous:
			return -1;
		case CompositeKey.NextRow:
			return tilesPerRow(grid);
		case CompositeKey.PreviousRow:
			return -tilesPerRow(grid);
		default:
			return 0;
	}
}

function tilesPerRow(grid: Element): number {
	return grid.querySelector(".fg-gallery-row")?.childElementCount || 1;
}

function isRenaming(store: FilesStore, id: string): boolean {
	return (
		store.rename.status !== RenameStatus.Idle &&
		"entityId" in store.rename &&
		store.rename.entityId === id
	);
}

/** An intra-app drag (DND_MIME) dropped on a folder row: move, or with Alt
 *  copy (membership-add). A drag carrying OS files instead falls through to
 *  the content area's upload zone. */
function dropOnFolder(
	props: ContentListProps,
	folder: Entity,
	dataTransfer: DataTransfer,
	copy: boolean,
): void {
	if (!dataTransfer.types.includes(DND_MIME)) return;
	let payload: { ids?: string[]; sourceId?: string };
	try {
		payload = JSON.parse(dataTransfer.getData(DND_MIME));
	} catch {
		return;
	}
	if (!Array.isArray(payload.ids) || typeof payload.sourceId !== "string") return;
	const moveSet = payload.ids.filter((id) => id !== folder.id);
	if (moveSet.length === 0) return;
	const result = copy
		? props.store.copyIds(folder.id, moveSet)
		: props.store.moveIds(payload.sourceId, folder.id, moveSet);
	if (!result.ok && result.reason === "cycle") props.onCycle(moveSet[0] ?? "", folder.id);
}

function EmptyContent({
	store,
	osDrop,
}: {
	store: FilesStore;
	osDrop: ReturnType<typeof useOsFileDrop>;
}) {
	const filtered = hasActiveFilters(store.filters);
	const searching = !store.duplicatesActive && store.searchQuery.trim() !== "";
	const empty = store.duplicatesActive
		? {
				icon: IconName.Copy,
				title: t("brainstorm.files.duplicates.emptyTitle"),
				hint: filtered
					? t("brainstorm.files.filter.emptyBody")
					: t("brainstorm.files.duplicates.emptyBody"),
			}
		: searching
			? {
					icon: IconName.Search,
					title: t("brainstorm.files.empty.searchTitle"),
					hint: t("brainstorm.files.empty.searchBody", { query: store.searchQuery }),
				}
			: filtered
				? {
						icon: IconName.Search,
						title: t("brainstorm.files.filter.emptyTitle"),
						hint: t("brainstorm.files.filter.emptyBody"),
					}
				: null;
	return (
		<div
			className="content-empty"
			data-testid="content-empty"
			data-os-drop={osDrop.isOver ? "true" : "false"}
			{...osDrop.dropProps}
		>
			{empty ? (
				<EmptyState
					icon={empty.icon}
					title={empty.title}
					hint={empty.hint}
					{...(filtered
						? {
								action: (
									<button
										type="button"
										className="bs-btn"
										data-testid="content-empty-clear-filters"
										onClick={store.clearFilters}
									>
										{t("brainstorm.files.filter.clear")}
									</button>
								),
							}
						: {})}
				/>
			) : (
				<EmptyState
					icon={IconName.Folder}
					title={t("brainstorm.files.empty.title")}
					hint={t("brainstorm.files.empty.body")}
					action={
						<button
							type="button"
							className="bs-btn"
							data-bs-primary=""
							data-testid="content-empty-new-folder"
							onClick={store.newFolder}
						>
							<Icon name={IconName.Plus} size={15} />
							{t("brainstorm.files.empty.newFolder")}
						</button>
					}
				/>
			)}
		</div>
	);
}

type ContentRowProps = {
	entity: Entity;
	store: FilesStore;
	runtime: BrainstormRuntime | undefined;
	onOpen: (entity: Entity) => void;
	onCollision: (draft: string) => void;
	onCycle: (movingId: string, destId: string) => void;
	onEditIcon: (folderId: string) => void;
	onEditCover: (folderId: string) => void;
	/** DND-6 — object-menu twin of the move drag. `anchor` is the row element
	 *  (the destination picker drops from it); null falls back to the content
	 *  region. */
	onMoveTo: (entity: Entity, anchor: HTMLElement | null) => void;
	/** The list-mode icon track. `grid-template-columns` is per ROW, so it
	 *  is decided once from the mode's icon size and handed to every row —
	 *  one column geometry for the whole list. */
	iconTrack: string;
	/** DND-6 — keyboard twin of the DND-5 drag-out grip. Absent when the
	 *  runtime has no save surface (older shells). */
	onSaveToDisk: ((entity: Entity) => void) | undefined;
};

/** Legacy cell class per column — `__type`/`__modified` predate the
 *  chooser and the tile-mode stylesheets target them. */
const LIST_COLUMN_CLASS: Record<ListColumn, string> = {
	[ListColumn.Kind]: "content-row__type",
	[ListColumn.Modified]: "content-row__modified",
	[ListColumn.Size]: "content-row__size",
};

/** The text for one trailing list column. Folders (and anything without a
 *  numeric `size`) show an empty Size cell. */
function columnText(column: ListColumn, entity: Entity): string {
	if (column === ListColumn.Kind) return typeLabel(entity);
	if (column === ListColumn.Modified) return formatTimeAgo(entity.updatedAt);
	const size = entity.properties.size;
	return typeof size === "number" ? formatBytes(size) : "";
}

function ContentRow({
	entity,
	store,
	runtime,
	onOpen,
	onCollision,
	onCycle,
	onEditIcon,
	onEditCover,
	onMoveTo,
	onSaveToDisk,
	iconTrack,
}: ContentRowProps) {
	const selected = store.selection.selected.has(entity.id);
	const rowRef = useRef<HTMLDivElement | null>(null);
	// DND-5 — file bytes prefetched on export-grip pointerdown (see the grip below).
	const exportBytesRef = useRef<Promise<Uint8Array | null> | null>(null);
	// The column chooser is a LIST-mode feature; tile modes keep their
	// canonical caption cells (gallery shows Kind, grid hides both via CSS).
	const cellColumns = isListMode(store.viewMode) ? store.listColumns : DEFAULT_LIST_COLUMNS;
	const isFolder = entity.type === FOLDER_TYPE;

	// DND-4 source — a hover-revealed grip drives the shell-mediated cross-app
	// drag session via pointer events. `suppressNativeDragRef` flips the row's
	// native `draggable` (the existing intra-app move/copy DnD) off for the
	// gesture so the two transports don't fight over the same pointer-down. The
	// row keeps its native `draggable` for everything else.
	const { dragHandleProps, dragging } = useDragSource({
		getItems: () => dragItemsForEntry(entity, store.selection, store.visibleRows),
		suppressNativeDragRef: rowRef,
	});

	// DND-4 target — folders accept a dropped cross-app object and ADD it to
	// their membership (`DropSemantic.AddMembership`, non-destructive). The SDK
	// hook's native path reads the SHARED entity MIME
	// (`application/vnd.brainstorm.entity+json`), distinct from Files' own
	// intra-app `application/x-brainstorm-entity`, so the two never collide and
	// the existing move/copy handlers stay intact.
	const { dropProps, dropRef, isOver } = useDropTarget({
		accepts: (info) => isFolder && info.payloadKind === DragPayloadKind.Object,
		dropEffectFor: () => effectForSemantic(DropSemantic.AddMembership),
		onDrop: (payload) => {
			if (!isFolder) return;
			const ids = payload.items.map((item) => item.entityId).filter((id) => id !== entity.id);
			if (ids.length > 0) store.addMembers(entity.id, ids);
		},
	});
	// The row element is both the drag-source grip's `suppressNativeDragRef`
	// ancestor and the cross-app drop zone — give the registry its rect so the
	// folder under the cursor wins among sibling rows (not just the last one).
	const setRowRef = useCallback(
		(element: HTMLDivElement | null) => {
			rowRef.current = element;
			dropRef(element);
		},
		[dropRef],
	);
	const renaming =
		store.rename.status !== RenameStatus.Idle &&
		"entityId" in store.rename &&
		store.rename.entityId === entity.id;

	const menuContext = () =>
		filesObjectMenuContext({
			entity,
			store,
			runtime,
			onEditIcon,
			onEditCover,
			// DND-6 twins: move for every row; save-to-disk only for a stored
			// file (the same gate the DND-5 export grip applies).
			onMoveTo: () => onMoveTo(entity, rowRef.current),
			...(onSaveToDisk && !isFolder && typeof entity.properties.assetId === "string"
				? { onSaveToDisk: () => onSaveToDisk(entity) }
				: {}),
		});

	function onRowClick(event: React.MouseEvent) {
		if (renaming) return;
		store.selectRow(entity.id, modifierFrom(event));
		// The grid's native drag claims the press and swallows the mousedown
		// that would focus it, so arrows after a click need the focus put back.
		const grid = rowRef.current?.closest<HTMLElement>('[role="grid"]');
		if (grid && !grid.contains(document.activeElement)) grid.focus({ preventScroll: true });
	}

	return (
		<ObjectMenuTrigger
			context={menuContext}
			moreActionsLabel={t("brainstorm.files.menu.more")}
			className="content-row__menu-host"
			variant="row"
		>
			{/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard path is the shared shortcut layer (Enter=Open, Space=Quick Look) bound at app root */}
			<div
				ref={setRowRef}
				className="content-row"
				data-testid="content-row"
				data-id={entity.id}
				data-entity-id={entity.id}
				data-selected={selected ? "true" : "false"}
				data-dragging={dragging ? "true" : undefined}
				data-cross-over={isFolder && isOver ? "true" : undefined}
				data-view-mode={store.viewMode}
				// List mode sizes the trailing tracks from the visible column
				// set (9.8.11); tile modes keep their stylesheet layout.
				style={
					isListMode(store.viewMode)
						? { gridTemplateColumns: listRowTemplate(iconTrack, store.listColumns) }
						: undefined
				}
				data-folder={isFolder ? "true" : undefined}
				onClick={onRowClick}
				onDoubleClick={() => !renaming && onOpen(entity)}
				// Files' own row drags (DND_MIME) are the grid's native drag; the
				// shared cross-app entity MIME is negotiated here by the SDK target.
				onDragOver={dropProps.onDragOver}
				onDragLeave={dropProps.onDragLeave}
				onDrop={dropProps.onDrop}
			>
				<button
					type="button"
					className="bs-drag-grip content-row__drag-grip"
					draggable={false}
					aria-label={t("brainstorm.files.row.dragToApp")}
					data-bs-tooltip={t("brainstorm.files.row.dragToApp")}
					tabIndex={-1}
					{...dragHandleProps}
				>
					<Icon name={IconName.DragHandle} size={14} />
				</button>
				{!isFolder ? (
					// DND-5 — its own native-draggable handle (the nearest draggable
					// ancestor when grabbed) so a file export doesn't fight the row's
					// intra-app move on the row body. Pointer-only (the keyboard path is
					// the object menu), so it's out of the tab order. Bytes are
					// PREFETCHED on pointerdown so `dragstart` can hand the OS drag off
					// without an intervening `await` (else startDrag misses the gesture).
					<button
						type="button"
						className="content-row__export-grip"
						draggable
						tabIndex={-1}
						aria-label={t("brainstorm.files.row.exportOut")}
						data-bs-tooltip={t("brainstorm.files.row.exportOut")}
						onPointerDown={() => {
							exportBytesRef.current = fetchExportBytes(entity);
						}}
						onClick={() => {
							// A press that didn't become a drag — drop the prefetched bytes
							// so a large file's buffer isn't pinned in the ref.
							exportBytesRef.current = null;
						}}
						onDragStart={(event) => {
							event.stopPropagation();
							event.preventDefault();
							const exportFile = runtime?.services?.dnd?.exportFile;
							if (!exportFile) return;
							const pending = exportBytesRef.current ?? fetchExportBytes(entity);
							exportBytesRef.current = null;
							void pending.then((bytes) => {
								if (bytes) void exportFile({ name: readName(entity), bytes });
							});
						}}
					>
						<Icon name={IconName.OpenExternal} size={13} />
					</button>
				) : null}
				<RowGlyph
					entity={entity}
					mode={store.viewMode}
					iconSize={iconSizeFor(store.viewMode, store.tileSize)}
					openerAppId={store.openerForType(entity.type)?.appId ?? null}
				/>
				<span className="content-row__name">
					{renaming ? (
						<RenameInput store={store} entity={entity} onCollision={onCollision} />
					) : (
						readName(entity)
					)}
				</span>
				{cellColumns.map((column) => (
					<span key={column} className={LIST_COLUMN_CLASS[column]}>
						{columnText(column, entity)}
					</span>
				))}
			</div>
		</ObjectMenuTrigger>
	);
}

type RenameInputProps = {
	store: FilesStore;
	entity: Entity;
	onCollision: (draft: string) => void;
};

function RenameInput({ store, entity, onCollision }: RenameInputProps) {
	const ref = useRef<HTMLInputElement>(null);
	const draft =
		store.rename.status !== RenameStatus.Idle && "draft" in store.rename
			? store.rename.draft
			: readName(entity);

	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		el.focus();
		const range = initialSelectionRange(el.value);
		el.setSelectionRange(range.start, range.end);
	}, []);

	return (
		<input
			ref={ref}
			type="text"
			className="bs-input bs-input--sm content-row__rename-input"
			data-testid="rename-input"
			value={draft}
			aria-label={t("brainstorm.files.rename.inputLabel", { name: readName(entity) })}
			onClick={(e) => e.stopPropagation()}
			onChange={(e) => store.editRenameDraft(e.target.value)}
			onBlur={() => {
				const collision = store.commitRename();
				if (collision !== null) onCollision(collision);
			}}
			// keyboard-exempt: input-local rename commit/cancel — Enter commits, Escape
			// cancels the inline rename field; field-scoped, not an app shortcut.
			onKeyDown={(e) => {
				if (e.key === "Enter") {
					e.preventDefault();
					const collision = store.commitRename();
					if (collision !== null) onCollision(collision);
				} else if (e.key === "Escape") {
					e.preventDefault();
					store.cancelRename();
				}
			}}
		/>
	);
}
