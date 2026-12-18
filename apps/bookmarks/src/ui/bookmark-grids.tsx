/**
 * The bookmark card list and the group-by board, both `@react-fancy-grid/core`
 * views (Grid-5) over the app's live bookmark list. The grid owns
 * virtualisation, the keyboard cursor (arrows move, Enter opens), right-click
 * (the shared object menu) and, on the Tags board, dragging a card between
 * lanes; `BookmarkCard` draws each card's content (BS-3).
 *
 * On the Tags axis a lane is a tag and a card sits in every lane it is tagged
 * with: moving it from `a` to `c` swaps `a` for `c` and keeps its other tags
 * (BS-1). The other axes are read-only boards whose lanes come from
 * `buildBoardLanes`.
 */

import {
	openRecordOnEnter,
	useFancyGridLocale,
	useRecordStore,
	withBrainstormGrid,
} from "@brainstorm-os/sdk/fancy-grid";
import type { OpenObjectMenuOptions } from "@brainstorm-os/sdk/object-menu";
import { dndKitDrag } from "@react-fancy-grid/core/drag";
import { EMPTY_GROUP } from "@react-fancy-grid/core/engine";
import {
	CardSize,
	type DropTarget,
	type FeaturesConfig,
	type GridConfig,
	GridHeight,
	GridMenu,
	GridView,
	ListView,
	PropertyKind,
	type PropertySpec,
	type RecordPatch,
	RowOpenTrigger,
	SourceKind,
	type StoreSource,
	ViewKind,
	createFancyGrid,
} from "@react-fancy-grid/core/grid";
import { BoardView } from "@react-fancy-grid/core/layouts";
import {
	type DragEvent as ReactDragEvent,
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
} from "react";
import { useBookmarksT } from "../i18n-hooks";
import { t } from "../i18n/manifest";
import { type BoardLane, type BoardLaneLabels, buildBoardLanes } from "../logic/board-lanes";
import { bookmarkLocked } from "../logic/bookmark-writes";
import { normalizeTagList } from "../logic/tag-utils";
import { domainFromUrl } from "../logic/url-parse";
import type { Bookmark } from "../types/bookmark";
import { BookmarkGrouping, type BookmarkSurface } from "../types/surface";
import { BookmarkCard } from "./bookmark-card";

const FancyGrid = createFancyGrid({
	layouts: { [ViewKind.Grid]: GridView, [ViewKind.List]: ListView, [ViewKind.Board]: BoardView },
	drag: dndKitDrag,
});

/** Carries a lane's tag while its header is dragged onto another lane. */
export const LANE_DND_TYPE = "application/x-brainstorm-bookmark-lane";

const CARD_ROW_ESTIMATE = 104;
const LANE_WIDTH = 280;

export enum BookmarkGridKey {
	Title = "title",
	Tags = "tags",
	Lane = "lane",
}

type MenuContextFor = (id: string) => () => OpenObjectMenuOptions | null;

type CardGridProps = {
	bookmarks: Bookmark[];
	surface: BookmarkSurface;
	onOpenDetail: (id: string) => void;
	menuContextFor: MenuContextFor;
};

function titleProperty(): PropertySpec<Bookmark> {
	return {
		key: BookmarkGridKey.Title,
		kind: PropertyKind.Text,
		name: t("a11y.cardList"),
		primary: true,
		readonly: true,
		getValue: (bookmark) => bookmark.title || bookmark.url,
	};
}

/** What the list and the board share: read-only host-drawn cards that open on
 *  click or Enter, the shared object menu on right-click, no grid chrome. */
const CARD_FEATURES: FeaturesConfig = {
	rowOpen: { trigger: RowOpenTrigger.RowClick },
	views: false,
	search: false,
	filtering: false,
	sorting: false,
	editing: false,
	rowSelection: false,
	rangeSelection: false,
	rowReorder: false,
	clipboard: false,
	externalDrag: false,
};

function useCardGrid({ bookmarks, surface, onOpenDetail, menuContextFor }: CardGridProps) {
	const translate = useBookmarksT();
	const locale = useFancyGridLocale();
	const store = useRecordStore(bookmarks);
	const render = useCallback(
		(bookmark: Bookmark) => (
			<BookmarkCard
				bookmark={bookmark}
				surface={surface}
				onOpen={onOpenDetail}
				menuContext={menuContextFor(bookmark.id)}
			/>
		),
		[surface, onOpenDetail, menuContextFor],
	);
	const finish = useCallback(
		(config: GridConfig<Bookmark>): GridConfig<Bookmark> =>
			withBrainstormGrid(config, {
				locale,
				recordMenu: (records) => {
					const [bookmark] = records;
					return records.length === 1 && bookmark ? menuContextFor(bookmark.id)() : null;
				},
			}),
		[locale, menuContextFor],
	);
	const base = useMemo(() => cardGridBase(store, onOpenDetail), [store, onOpenDetail]);
	return { translate, render, finish, base };
}

export function cardGridBase(
	store: Pick<StoreSource<Bookmark>, "getSnapshot" | "subscribe">,
	onOpen: (id: string) => void,
) {
	return {
		source: { kind: SourceKind.Store as const, getId: (b: Bookmark) => b.id, ...store },
		menus: { [GridMenu.RowContext]: false as const },
		keyboard: { onKeyDown: openRecordOnEnter<Bookmark>() },
		lifecycle: { onRecordOpen: (bookmark: Bookmark) => onOpen(bookmark.id) },
	};
}

export function BookmarkCardList(props: CardGridProps) {
	const { translate, render, finish, base } = useCardGrid(props);
	const config = useMemo(
		() =>
			finish({
				...base,
				id: "bookmarks-cards",
				properties: [titleProperty()],
				views: {
					initial: [{ id: "cards", name: translate("a11y.cardList"), kind: ViewKind.List }],
					list: { estimateHeight: () => CARD_ROW_ESTIMATE, render },
				},
				features: { ...CARD_FEATURES, grouping: false },
				// The pane scrolls; the list grows with its rows and stays virtualised.
				chrome: { toolbar: false, filterBar: false, selectionBar: false, height: GridHeight.Auto },
			}),
		[finish, base, translate, render],
	);
	return (
		<div className="bookmarks__grid">
			<FancyGrid config={config} />
		</div>
	);
}

/** The trailing "Unknown …" lane of a read-only axis. Not the grid's empty
 *  group, which it always titles with its own "No value". */
const UNKNOWN_LANE = "bookmarks:unknown";

/** Headings for the lanes of a read-only axis, and their order. */
function laneIndex(lanes: readonly BoardLane[]) {
	const keyOf = new Map<string, string>();
	const order = new Map<string, number>();
	const labels = new Map<string, string>();
	lanes.forEach((lane, index) => {
		const id = lane.key ?? UNKNOWN_LANE;
		order.set(id, index);
		labels.set(id, lane.label ?? id);
		for (const bookmark of lane.bookmarks) keyOf.set(bookmark.id, id);
	});
	return { keyOf, order, labels };
}

/**
 * The board's properties: the title, the tags (Tags axis) and the computed
 * lane (every other axis). Tags are a multi-select whose options run in the
 * painted lane order, so a card moved between lanes swaps one tag for the
 * other and keeps the rest, the way the grid moves array values (BS-1).
 */
export function boardProperties(
	lanes: readonly BoardLane[],
	grouping: BookmarkGrouping,
): PropertySpec<Bookmark>[] {
	if (grouping === BookmarkGrouping.Tags) {
		return [
			titleProperty(),
			{
				key: BookmarkGridKey.Tags,
				kind: PropertyKind.MultiSelect,
				name: t("group.tags"),
				defaultHidden: true,
				readonly: (bookmark) => bookmarkLocked(bookmark),
				options: lanes.flatMap((lane) => (lane.key === null ? [] : [{ id: lane.key, name: lane.key }])),
				group: { getLabel: (id) => `#${id}` },
			},
		];
	}
	const { keyOf, order, labels } = laneIndex(lanes);
	return [
		titleProperty(),
		{
			key: BookmarkGridKey.Lane,
			kind: PropertyKind.Text,
			name: t("surface.tags"),
			defaultHidden: true,
			readonly: true,
			getValue: (bookmark) => keyOf.get(bookmark.id) ?? UNKNOWN_LANE,
			group: {
				getGroupId: (id: string) => id,
				getLabel: (id) => labels.get(id) ?? id,
				compare: (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0),
			},
		},
	];
}

/** Writes the board's tag moves through the app's lock-checked bookmark write. */
export function applyTagPatches(
	patches: readonly RecordPatch<Bookmark>[],
	mutate: (id: string, fn: (b: Bookmark) => Bookmark) => void,
): void {
	for (const patch of patches) {
		const tags = patch.changes[BookmarkGridKey.Tags];
		if (!Array.isArray(tags)) continue;
		mutate(patch.id, (b) => ({
			...b,
			tags: [...normalizeTagList(tags as string[])],
			updatedAt: Date.now(),
		}));
	}
}

/**
 * A tag lane's header drags onto another lane to reorder the lanes. The grid
 * takes native drops on a lane header (`onRecordDrop` with its `groupId`), but
 * has no drag of its own for group headers, so the press on a header is
 * claimed here.
 */
function useLaneHeaderDrag(enabled: boolean) {
	const claimed = useRef<HTMLElement | null>(null);
	const release = useCallback(() => {
		if (claimed.current) claimed.current.draggable = false;
		claimed.current = null;
	}, []);
	useEffect(() => {
		window.addEventListener("pointerup", release);
		return () => window.removeEventListener("pointerup", release);
	}, [release]);
	if (!enabled) return {};
	return {
		onPointerDownCapture: (event: ReactPointerEvent) => {
			release();
			const head = (event.target as HTMLElement).closest<HTMLElement>("[data-group-header]");
			const id = head?.dataset.groupHeader;
			if (!head || !id || id === EMPTY_GROUP) return;
			head.draggable = true;
			claimed.current = head;
		},
		onDragStart: (event: ReactDragEvent) => {
			const head = claimed.current;
			const id = head?.dataset.groupHeader;
			if (!head || event.target !== head || !id) return;
			event.dataTransfer.setData(LANE_DND_TYPE, id);
			event.dataTransfer.effectAllowed = "move";
		},
		onDragEnd: release,
	};
}

type BoardConfigInput = {
	base: ReturnType<typeof cardGridBase>;
	lanes: readonly BoardLane[];
	grouping: BookmarkGrouping;
	name: string;
	render: (bookmark: Bookmark) => ReactNode;
	mutateBookmark: (id: string, fn: (b: Bookmark) => Bookmark) => void;
	onReorderLane: (dragTag: string, targetTag: string) => void;
};

/**
 * The board grid. Card moves (which retag) and lane drag-reorder only mean
 * something on the Tags axis — "move a card into a domain lane" is
 * meaningless — so every other axis is a read-only board.
 */
export function bookmarkBoardConfig({
	base,
	lanes,
	grouping,
	name,
	render,
	mutateBookmark,
	onReorderLane,
}: BoardConfigInput): GridConfig<Bookmark> {
	const tagsMode = grouping === BookmarkGrouping.Tags;
	const dropLane = (target: DropTarget, dataTransfer: DataTransfer) => {
		const dragTag = dataTransfer.getData(LANE_DND_TYPE);
		const targetTag = target.groupId;
		if (!dragTag || !targetTag || targetTag === EMPTY_GROUP) return;
		onReorderLane(dragTag, targetTag);
	};
	return {
		...base,
		id: `bookmarks-board-${grouping}`,
		properties: boardProperties(lanes, grouping),
		source: {
			...base.source,
			...(tagsMode
				? { update: (patches: RecordPatch<Bookmark>[]) => applyTagPatches(patches, mutateBookmark) }
				: {}),
		},
		views: {
			initial: [
				{
					id: "board",
					name,
					kind: ViewKind.Board,
					card: { size: CardSize.Medium },
					groupBy: {
						key: tagsMode ? BookmarkGridKey.Tags : BookmarkGridKey.Lane,
						collapsed: [],
						hidden: [],
						order: [],
						hideEmpty: true,
					},
				},
			],
			cards: { render },
		},
		features: {
			...CARD_FEATURES,
			editing: tagsMode,
			rowReorder: tagsMode,
			grouping: { lanes: false },
			externalDrag: tagsMode ? { accept: [LANE_DND_TYPE] } : false,
		},
		chrome: {
			toolbar: false,
			filterBar: false,
			selectionBar: false,
			metrics: { boardColumnWidth: { [CardSize.Medium]: LANE_WIDTH } },
		},
		// The grid heads its empty group with `noValue`, never `getLabel`; on
		// this board the empty group is the Untagged lane.
		...(tagsMode ? { locale: { noValue: t("tag.untagged") } } : {}),
		keyboard: {
			...base.keyboard,
			defaults: { deleteToClear: false, typeToEdit: false, spaceToToggle: false },
		},
		lifecycle: {
			...base.lifecycle,
			// A lane dragged onto another lane's head or body.
			onRecordDrop: dropLane,
			onExternalDrop: (dataTransfer, target) => dropLane(target, dataTransfer),
		},
	};
}

type BoardProps = CardGridProps & {
	grouping: BookmarkGrouping;
	tagOrder: string[];
	displayedTagOrderRef: React.MutableRefObject<string[]>;
	labels: BoardLaneLabels;
	mutateBookmark: (id: string, fn: (b: Bookmark) => Bookmark) => void;
	onReorderLane: (dragTag: string, targetTag: string) => void;
};

export function BookmarkBoard(props: BoardProps) {
	const { bookmarks, grouping, tagOrder, displayedTagOrderRef, labels } = props;
	const { mutateBookmark, onReorderLane } = props;
	const { translate, render, finish, base } = useCardGrid(props);
	const tagsMode = grouping === BookmarkGrouping.Tags;
	// The manual order leads, then the last painted sequence holds every other
	// lane in place — so moving a card between lanes (which shifts counts)
	// doesn't reshuffle the columns.
	const lanes = useMemo(
		() =>
			buildBoardLanes(bookmarks, grouping, {
				order: [...tagOrder, ...displayedTagOrderRef.current],
				host: (url) => domainFromUrl(url),
				now: Date.now(),
				labels,
			}),
		[bookmarks, grouping, tagOrder, displayedTagOrderRef, labels],
	);
	useEffect(() => {
		if (!tagsMode) return;
		displayedTagOrderRef.current = lanes
			.map((lane) => lane.key)
			.filter((key): key is string => key !== null);
	}, [lanes, tagsMode, displayedTagOrderRef]);

	const headerDrag = useLaneHeaderDrag(tagsMode);
	const config = useMemo(
		() =>
			finish(
				bookmarkBoardConfig({
					base,
					lanes,
					grouping,
					name: translate("surface.tags"),
					render,
					mutateBookmark,
					onReorderLane,
				}),
			),
		[finish, base, lanes, grouping, translate, render, mutateBookmark, onReorderLane],
	);

	return (
		<div
			className={`bookmarks__grid bookmarks__board${tagsMode ? " bookmarks__board--tags" : ""}`}
			{...headerDrag}
		>
			{/* Keyed by axis: a new axis is a new grouping, not an edit of this one. */}
			<FancyGrid key={grouping} config={config} />
		</div>
	);
}
