/**
 * `<TaskGrid>` — the one fancy-grid mount every Tasks view goes through (the
 * list surfaces, search, the board, the timeline). It carries what they
 * share: the Store source over a `TaskGridStore`, the SDK bridge (icons,
 * locale, the shared object menu on right-click), a quiet chrome (the app
 * draws its own header, so no toolbar, filter bar or view tabs), a plain click
 * or Enter opening the task, and the highlight of a just-made task.
 *
 * Each view hands in only its properties, its one view and the writes it
 * allows.
 */

import {
	BoardView,
	type DataSource,
	type FeaturesConfig,
	type GridConfig,
	GridHeight,
	GridMenu,
	GridView,
	type KeyboardConfig,
	ListView,
	type LocaleStrings,
	type MetricsInit,
	type PropertySpec,
	type RecordPatch,
	RowOpenTrigger,
	SourceKind,
	TimelineView,
	type ViewInit,
	ViewKind,
	type ViewState,
	type ViewsConfig,
	createFancyGrid,
	dndKitDrag,
	useFancyGridLocale,
	withBrainstormGrid,
} from "@brainstorm-os/sdk/fancy-grid";
import type { OpenObjectMenuOptions } from "@brainstorm-os/sdk/object-menu";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { ActionId, matchesAction } from "../../shortcuts";
import type { Task } from "../../types/task";
import { type TaskGridStore, createTaskGridStore } from "./task-grid-store";

const TaskFancyGrid = createFancyGrid({
	layouts: {
		[ViewKind.Grid]: GridView,
		[ViewKind.List]: ListView,
		[ViewKind.Board]: BoardView,
		[ViewKind.Timeline]: TimelineView,
	},
	drag: dndKitDrag,
});

/** Everything a Tasks view leaves off: the grid is a quiet surface inside the
 *  app's own chrome, with one fixed view. */
const BASE_FEATURES: FeaturesConfig = {
	columnResize: false,
	columnReorder: false,
	columnVisibility: false,
	columnRename: false,
	propertyEditing: false,
	frozen: false,
	rowSelection: false,
	rowExpansion: false,
	rowReorder: false,
	inlineCreate: false,
	externalDrag: false,
	rangeSelection: false,
	clipboard: false,
	aggregates: false,
	search: false,
	filtering: false,
	filterRow: false,
	sorting: false,
	wrap: false,
	rowHeight: false,
	views: false,
	rowOpen: { trigger: RowOpenTrigger.RowClick },
};

/** The grid's own type-to-edit / Enter-to-edit / Delete-to-clear keys stay
 *  off: a task is edited by opening it, and Enter opens it. */
const BASE_KEYBOARD_DEFAULTS: NonNullable<KeyboardConfig<Task>["defaults"]> = {
	enterToEdit: false,
	typeToEdit: false,
	deleteToClear: false,
	spaceToToggle: false,
	selectAll: false,
};

/** A store for one mounted view, seeded with its records so the first paint
 *  already has them, and kept in step with each new list React computes. */
export function useTaskGridStore(records: readonly Task[]): TaskGridStore {
	const [store] = useState(() => {
		const created = createTaskGridStore();
		created.setBase(records);
		return created;
	});
	useLayoutEffect(() => store.setBase(records), [store, records]);
	useEffect(() => () => store.dispose(), [store]);
	return store;
}

/** A field typing into a row (the board's new-card name) keeps its keys. */
function isEditable(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA";
}

export type TaskGridWrites = {
	update?(patches: RecordPatch<Task>[]): void;
	create?(init: Partial<Task>): Task;
	reorder?(ids: string[], beforeId: string | null, groupId?: string): void;
	/** Refuse a drag: a locked or closed task stays put. */
	canMove?(ids: string[]): boolean;
};

export type TaskGridProps = {
	id: string;
	store: TaskGridStore;
	properties: PropertySpec<Task>[];
	view: ViewInit;
	/** The layout's record renderers (`list` / `cards` / `timeline`). */
	renderers: Pick<ViewsConfig<Task>, "list" | "cards" | "timeline">;
	features?: FeaturesConfig;
	writes?: TaskGridWrites;
	onOpenTask(task: Task): void;
	/** The shared object menu for a right-clicked task; `null` shows nothing. */
	menuFor?: ((task: Task) => OpenObjectMenuOptions | null) | undefined;
	/** A task to scroll to and mark (`aria-current` / `data-current`). */
	highlightId?: string | null;
	/** `Auto` grows with the rows and scrolls with the page; the default fills
	 *  the parent. */
	height?: GridHeight;
	metrics?: MetricsInit;
	/** Strings of this view over the bridge's locale (e.g. the add button). */
	locale?: Partial<LocaleStrings>;
	/** The user changed the view (the timeline's scale). */
	onViewChange?(view: ViewState): void;
	ariaLabel: string;
	className?: string;
	children?: ReactNode;
};

export function TaskGrid(props: TaskGridProps) {
	const { store, writes } = props;
	const locale = useFancyGridLocale();

	const source = useMemo<DataSource<Task>>(
		() => ({
			kind: SourceKind.Store,
			getId: (task) => task.id,
			getSnapshot: store.getSnapshot,
			subscribe: store.subscribe,
			...(writes?.update ? { update: writes.update } : {}),
			...(writes?.create ? { create: writes.create } : {}),
			...(writes?.reorder ? { reorder: writes.reorder } : {}),
		}),
		[store, writes],
	);

	const { onOpenTask, menuFor, onViewChange } = props;
	const canMove = writes?.canMove;

	const config = useMemo<GridConfig<Task>>(() => {
		const base: GridConfig<Task> = {
			id: props.id,
			properties: props.properties,
			source,
			features: { ...BASE_FEATURES, ...props.features },
			chrome: {
				toolbar: false,
				filterBar: false,
				selectionBar: false,
				height: props.height ?? GridHeight.Fill,
				...(props.metrics ? { metrics: props.metrics } : {}),
			},
			menus: { [GridMenu.RowContext]: false },
			views: {
				initial: [props.view],
				...props.renderers,
				...(onViewChange
					? {
							onChange: (views: ViewState[], activeId: string) => {
								const active = views.find((v) => v.id === activeId);
								if (active) onViewChange(active);
							},
						}
					: {}),
			},
			...(props.locale ? { locale: props.locale } : {}),
			currentRecordId: props.highlightId ?? null,
			keyboard: {
				defaults: BASE_KEYBOARD_DEFAULTS,
				onKeyDown: (event, ctx) => {
					if (isEditable(event.target)) return false;
					if (!matchesAction(ActionId.OpenTask, event.nativeEvent)) return false;
					const recordId = ctx.activeCell?.recordId;
					if (!recordId) return false;
					event.preventDefault();
					ctx.openRecord(recordId);
					return true;
				},
			},
			lifecycle: {
				onRecordOpen: (task) => {
					if (!store.isDraft(task.id)) onOpenTask(task);
				},
				...(canMove ? { onBeforeReorder: (ids: string[]) => canMove(ids) } : {}),
			},
		};
		return withBrainstormGrid(base, {
			locale,
			...(menuFor
				? {
						recordMenu: (records: Task[]) => {
							const [task] = records;
							return records.length === 1 && task && !store.isDraft(task.id) ? menuFor(task) : null;
						},
					}
				: {}),
		});
	}, [
		props.id,
		props.properties,
		props.features,
		props.height,
		props.metrics,
		props.view,
		props.renderers,
		props.highlightId,
		props.locale,
		source,
		store,
		locale,
		onOpenTask,
		menuFor,
		onViewChange,
		canMove,
	]);

	return (
		<section className={props.className} aria-label={props.ariaLabel}>
			<TaskFancyGrid config={config} />
			{props.children}
		</section>
	);
}
