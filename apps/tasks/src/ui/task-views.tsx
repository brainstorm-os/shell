/**
 * The Tasks content pane: the list surfaces (Inbox / Today / Upcoming /
 * Project), search results, the status board and the timeline — each one
 * fancy-grid view through `<TaskGrid>`, with the surface header above the
 * lists.
 *
 * Every view draws a task through the one `<TaskRow>` (the timeline draws a
 * bar), opens it on a plain click or Enter, and offers the shared object menu
 * on right-click. Writes go back through the app's task-write path; the
 * grid's store holds each write's result until the vault has it.
 */

import { EmptyState } from "@brainstorm-os/sdk/empty-state";
import {
	type FeaturesConfig,
	GridHeight,
	PropertyKind,
	type PropertySpec,
	type RecordPatch,
	type SelectOption,
	TimelineScale,
	type ViewInit,
	ViewKind,
	type ViewsConfig,
} from "@brainstorm-os/sdk/fancy-grid";
import { IconName } from "@brainstorm-os/sdk/icon";
import type { OpenObjectMenuOptions } from "@brainstorm-os/sdk/object-menu";
import { SelectMenu } from "@brainstorm-os/sdk/select-menu";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { t, tCount } from "../i18n/t";
import { type BoardColumn, effectiveStatusKey } from "../logic/compile-board";
import { type GanttModel, dayStart } from "../logic/gantt";
import { TASK_SORTS, TaskSort } from "../logic/task-sort";
import { isClosed, isReorderable } from "../logic/task-status";
import { formatMinutes } from "../logic/task-time";
import { TaskSurface, UPCOMING_GROUPINGS, UpcomingGrouping } from "../types/surface";
import { type Task, TaskStatus } from "../types/task";
import { formatDateRelative } from "./format-date";
import {
	type ListModel,
	NAME_PROPERTY_KEY,
	SECTION_PROPERTY_KEY,
	sectionProperty,
} from "./grid/list-model";
import { TaskGrid, type TaskGridWrites, useTaskGridStore } from "./grid/task-grid";
import { InlineRenameInput } from "./inline-rename";
import { TaskRow, type TaskRowProps } from "./task-row";

/** What every view needs from the app to draw and act on a task. */
export type TaskViewContext = {
	/** The row props for a task (the app's single builder). */
	rowProps(task: Task): TaskRowProps;
	onOpenTask(task: Task): void;
	menuFor?: ((task: Task) => OpenObjectMenuOptions | null) | undefined;
	/** A just-made or just-opened-from-elsewhere task to scroll to and mark. */
	highlightId: string | null;
};

/** The title every view keys on. Built per render so it reads the active
 *  locale (the packs load after the module). */
function nameProperty(): PropertySpec<Task> {
	return {
		key: NAME_PROPERTY_KEY,
		kind: PropertyKind.Text,
		name: t("tasks.sort.name"),
		primary: true,
		readonly: true,
	};
}

const ROW_METRICS = { listRowHeight: 44 };

function renderWith(
	view: TaskViewContext,
	extra: (task: Task) => Partial<TaskRowProps> = () => ({}),
): (task: Task) => ReactNode {
	return (task) => <TaskRow {...view.rowProps(task)} {...extra(task)} />;
}

// ── List surfaces + search ────────────────────────────────────────────

export type TaskListViewProps = {
	view: TaskViewContext;
	/** The grid's id — one per surface, so a surface's state is its own. */
	gridId: string;
	model: ListModel;
	ariaLabel: string;
	/** Inbox and Project: drag to reorder open tasks. */
	onReorder?: ((orderedIds: string[]) => void) | undefined;
};

export function TaskListView({ view, gridId, model, ariaLabel, onReorder }: TaskListViewProps) {
	const store = useTaskGridStore(model.records);
	const section = useMemo(() => sectionProperty(model), [model]);
	const properties = useMemo(() => [nameProperty(), section], [section]);
	const viewInit = useMemo<ViewInit>(
		() => ({
			id: "list",
			name: ariaLabel,
			kind: ViewKind.List,
			...(model.grouped
				? { groupBy: { key: SECTION_PROPERTY_KEY, collapsed: [], hidden: [], order: [] } }
				: {}),
		}),
		[model.grouped, ariaLabel],
	);
	const renderers = useMemo<Pick<ViewsConfig<Task>, "list">>(
		() => ({
			list: {
				render: renderWith(view, (task) => ({ sectionDateKey: model.sectionDayOf.get(task.id) })),
			},
		}),
		[view, model],
	);
	const writes = useMemo<TaskGridWrites | undefined>(() => {
		if (!onReorder) return undefined;
		return {
			reorder: (ids, beforeId) => {
				const snapshot = store.getSnapshot();
				const next = moveBefore(
					snapshot.map((task) => task.id),
					ids,
					beforeId,
				);
				store.applyOrder(next);
				const movable = new Set(snapshot.filter(isReorderable).map((task) => task.id));
				onReorder(next.filter((id) => movable.has(id)));
			},
			canMove: (ids) => {
				const movable = new Set(
					store
						.getSnapshot()
						.filter(isReorderable)
						.map((task) => task.id),
				);
				return ids.every((id) => movable.has(id));
			},
		};
	}, [onReorder, store]);
	const features = useMemo<FeaturesConfig>(
		() => ({ rowReorder: !!onReorder, grouping: { showEmpty: false, lanes: false } }),
		[onReorder],
	);
	return (
		<TaskGrid
			id={gridId}
			className="tasks-grid tasks-grid--list"
			store={store}
			properties={properties}
			view={viewInit}
			renderers={renderers}
			features={features}
			{...(writes ? { writes } : {})}
			onOpenTask={view.onOpenTask}
			menuFor={view.menuFor}
			highlightId={view.highlightId}
			height={GridHeight.Auto}
			metrics={ROW_METRICS}
			ariaLabel={ariaLabel}
		/>
	);
}

/** `ids` moved, in their given order, in front of `beforeId` (`null`: to
 *  the end). */
export function moveBefore(
	order: readonly string[],
	ids: readonly string[],
	beforeId: string | null,
): string[] {
	const moving = new Set(ids);
	const rest = order.filter((id) => !moving.has(id));
	const at = beforeId === null ? -1 : rest.indexOf(beforeId);
	return at === -1 ? [...rest, ...ids] : [...rest.slice(0, at), ...ids, ...rest.slice(at)];
}

// ── Surface header ────────────────────────────────────────────────────

const GROUP_LABEL_KEY: Record<UpcomingGrouping, string> = {
	[UpcomingGrouping.Date]: "tasks.group.date",
	[UpcomingGrouping.Assignee]: "tasks.group.assignee",
	[UpcomingGrouping.Priority]: "tasks.group.priority",
	[UpcomingGrouping.Project]: "tasks.group.project",
	[UpcomingGrouping.Status]: "tasks.group.status",
	[UpcomingGrouping.Tags]: "tasks.group.tags",
};

const SORT_LABEL_KEY: Record<TaskSort, string> = {
	[TaskSort.Default]: "tasks.sort.default",
	[TaskSort.Priority]: "tasks.sort.priority",
	[TaskSort.DueDate]: "tasks.sort.due",
	[TaskSort.Name]: "tasks.sort.name",
	[TaskSort.Created]: "tasks.sort.created",
};

export type SurfaceHeaderProps = {
	title: string;
	count: number;
	/** The project icon picker, when the surface is a project. */
	leading?: ReactNode;
	/** Double-click renames the title (a project). */
	onRename?: ((name: string) => void) | undefined;
	onTitleContextMenu?: ((event: React.MouseEvent) => void) | undefined;
	showCompleted?: { value: boolean; onToggle(): void } | undefined;
	sort?: { value: TaskSort; onChange(sort: TaskSort): void } | undefined;
	grouping?: { value: UpcomingGrouping; onChange(grouping: UpcomingGrouping): void } | undefined;
};

export function SurfaceHeader(props: SurfaceHeaderProps) {
	const [renaming, setRenaming] = useState(false);
	const { onRename } = props;
	return (
		<header className="tasks-surface__header">
			<div className="tasks-surface__title-row" onContextMenu={props.onTitleContextMenu}>
				{props.leading}
				{renaming && onRename ? (
					<InlineTitleInput
						initial={props.title}
						onDone={(name) => {
							setRenaming(false);
							if (name !== null) onRename(name);
						}}
					/>
				) : (
					<h1
						className={
							onRename ? "tasks-surface__title tasks-surface__title--editable" : "tasks-surface__title"
						}
						title={onRename ? t("tasks.header.renameProject") : undefined}
						onDoubleClick={onRename ? () => setRenaming(true) : undefined}
					>
						{props.title}
					</h1>
				)}
			</div>
			<div className="tasks-surface__meta">
				<span className="tasks-surface__count">{tCount("tasks.header.count", props.count)}</span>
				{props.showCompleted ? (
					<button
						type="button"
						className="tasks-surface__toggle"
						aria-pressed={props.showCompleted.value}
						onClick={props.showCompleted.onToggle}
					>
						{t("tasks.header.showCompleted")}
					</button>
				) : null}
				{props.sort ? (
					<span className="tasks-surface__picker">
						<span className="tasks-surface__picker-label" aria-hidden="true">
							{t("tasks.header.sortByLabel")}
						</span>
						<SelectMenu
							className="bs-select--sm"
							ariaLabel={t("tasks.sort.menuLabel")}
							value={props.sort.value}
							options={TASK_SORTS.map((sort) => ({ value: sort, label: t(SORT_LABEL_KEY[sort]) }))}
							onChange={props.sort.onChange}
						/>
					</span>
				) : null}
				{props.grouping ? (
					<span className="tasks-surface__picker">
						<span className="tasks-surface__picker-label" aria-hidden="true">
							{t("tasks.header.groupByLabel")}
						</span>
						<SelectMenu
							className="bs-select--sm"
							ariaLabel={t("tasks.group.menuLabel")}
							value={props.grouping.value}
							options={UPCOMING_GROUPINGS.map((grouping) => ({
								value: grouping,
								label: t(GROUP_LABEL_KEY[grouping]),
							}))}
							onChange={props.grouping.onChange}
						/>
					</span>
				) : null}
			</div>
		</header>
	);
}

function InlineTitleInput({
	initial,
	onDone,
}: { initial: string; onDone(name: string | null): void }) {
	return (
		<InlineRenameInput
			initial={initial}
			ariaLabel={t("tasks.header.renameProject")}
			className="tasks-surface__title-input"
			onCommit={(name) => onDone(name)}
			onCancel={() => onDone(null)}
		/>
	);
}

type EmptySpec = { icon: IconName; titleKey: string; bodyKey: string };

const PROJECT_EMPTY: EmptySpec = {
	icon: IconName.CheckCircle,
	titleKey: "tasks.empty.project.title",
	bodyKey: "tasks.empty.project.body",
};

const SURFACE_EMPTY: Partial<Record<TaskSurface, EmptySpec>> = {
	[TaskSurface.Inbox]: {
		icon: IconName.Inbox,
		titleKey: "tasks.empty.inbox.title",
		bodyKey: "tasks.empty.inbox.body",
	},
	[TaskSurface.Today]: {
		icon: IconName.Sun,
		titleKey: "tasks.empty.today.title",
		bodyKey: "tasks.empty.today.body",
	},
	[TaskSurface.Upcoming]: {
		icon: IconName.KindDate,
		titleKey: "tasks.empty.upcoming.title",
		bodyKey: "tasks.empty.upcoming.body",
	},
	[TaskSurface.Project]: PROJECT_EMPTY,
};

export function SurfaceEmpty({ surface }: { surface: TaskSurface }) {
	const spec = SURFACE_EMPTY[surface] ?? PROJECT_EMPTY;
	return <EmptyState icon={spec.icon} title={t(spec.titleKey)} hint={t(spec.bodyKey)} />;
}

export function SearchEmpty({ query }: { query: string }) {
	return (
		<EmptyState
			icon={IconName.Search}
			title={t("tasks.search.empty.title")}
			hint={t("tasks.search.empty.body", { query })}
		/>
	);
}

// ── Board ─────────────────────────────────────────────────────────────

export const STATUS_PROPERTY_KEY = "status";

export type TaskBoardViewProps = {
	view: TaskViewContext;
	columns: readonly BoardColumn[];
	labelFor(statusKey: string): string;
	onMoveToStatus(taskId: string, statusKey: string): void;
	/** A blank card for a column: the task that will be saved once named. */
	draftFor(statusKey: string): Task;
	/** Save a named draft; returns the saved task, or null when refused. */
	onCreate(draft: Task, name: string): Task | null;
};

export function TaskBoardView(props: TaskBoardViewProps) {
	const { view, columns, labelFor } = props;
	const records = useMemo(() => columns.flatMap((column) => column.tasks), [columns]);
	const store = useTaskGridStore(records);
	const options = useMemo<SelectOption[]>(
		() => columns.map((column) => ({ id: column.key, name: labelFor(column.key) })),
		[columns, labelFor],
	);
	const properties = useMemo<PropertySpec<Task>[]>(
		() => [
			nameProperty(),
			{
				key: STATUS_PROPERTY_KEY,
				kind: PropertyKind.Select,
				name: t("tasks.prop.status"),
				defaultHidden: true,
				options,
				readonly: (task) => !!task.locked,
				getValue: effectiveStatusKey,
				setValue: (task, value) => ({ ...task, statusKey: value }),
			},
		],
		[options],
	);
	const viewInit = useMemo<ViewInit>(
		() => ({
			id: "board",
			name: t("tasks.board.region"),
			kind: ViewKind.Board,
			groupBy: { key: STATUS_PROPERTY_KEY, collapsed: [], hidden: [], order: [] },
		}),
		[],
	);

	const [, setDraftRev] = useState(0);
	const finishDraft = useCallback(
		(draft: Task, name: string | null) => {
			const saved = name === null ? null : props.onCreate(draft, name);
			store.takeDraft(draft.id, saved ?? undefined);
			setDraftRev((n) => n + 1);
		},
		[props.onCreate, store],
	);
	const renderers = useMemo<Pick<ViewsConfig<Task>, "cards">>(
		() => ({
			cards: {
				render: renderWith(view, (task) =>
					store.isDraft(task.id)
						? {
								nameEdit: {
									commit: (name) => finishDraft(task, name),
									cancel: () => finishDraft(task, null),
								},
							}
						: {},
				),
			},
		}),
		[view, store, finishDraft],
	);

	const { onMoveToStatus, draftFor } = props;
	const writes = useMemo<TaskGridWrites>(
		() => ({
			update: (patches: RecordPatch<Task>[]) => {
				const moved: Task[] = [];
				for (const patch of patches) {
					if (!(STATUS_PROPERTY_KEY in patch.changes) || store.isDraft(patch.id)) continue;
					const statusKey = patch.changes[STATUS_PROPERTY_KEY];
					if (typeof statusKey !== "string") continue;
					moved.push({ ...patch.next, statusKey });
					onMoveToStatus(patch.id, statusKey);
				}
				if (moved.length > 0) store.applyLocal(moved);
			},
			create: (init) => {
				const raw = (init as Record<string, unknown>)[STATUS_PROPERTY_KEY];
				const draft = draftFor(typeof raw === "string" ? raw : TaskStatus.Todo);
				store.addDraft(draft);
				return draft;
			},
			canMove: (ids) =>
				ids.every((id) => {
					const task = store.getSnapshot().find((x) => x.id === id);
					return task !== undefined && !task.locked && !store.isDraft(id);
				}),
		}),
		[onMoveToStatus, draftFor, store],
	);
	const features = useMemo<FeaturesConfig>(
		() => ({
			rowReorder: true,
			grouping: { showEmpty: true, lanes: false },
			inlineCreate: true,
		}),
		[],
	);
	return (
		<TaskGrid
			id="tasks-board"
			className="tasks-grid tasks-grid--board"
			store={store}
			properties={properties}
			view={viewInit}
			renderers={renderers}
			features={features}
			writes={writes}
			onOpenTask={view.onOpenTask}
			menuFor={view.menuFor}
			highlightId={view.highlightId}
			locale={{ addRecord: t("tasks.header.newTask") }}
			ariaLabel={t("tasks.board.region")}
		/>
	);
}

// ── Timeline ──────────────────────────────────────────────────────────

/** The timeline's density — persisted, and mapped onto the grid's scales. */
export enum TimelineZoom {
	Days = "days",
	Weeks = "weeks",
	Months = "months",
}

export const TIMELINE_ZOOMS: readonly TimelineZoom[] = Object.freeze([
	TimelineZoom.Days,
	TimelineZoom.Weeks,
	TimelineZoom.Months,
]);

const ZOOM_SCALE: Record<TimelineZoom, TimelineScale> = {
	[TimelineZoom.Days]: TimelineScale.Day,
	[TimelineZoom.Weeks]: TimelineScale.Week,
	[TimelineZoom.Months]: TimelineScale.Month,
};

export function zoomForScale(scale: TimelineScale): TimelineZoom | null {
	for (const zoom of TIMELINE_ZOOMS) if (ZOOM_SCALE[zoom] === scale) return zoom;
	return null;
}

export enum BarState {
	Open = "open",
	Done = "done",
	Overdue = "overdue",
	Blocked = "blocked",
}

const START_KEY = "start";
const END_KEY = "end";
const BAR_STATE_KEY = "barState";
const DEPENDS_ON_KEY = "dependsOn";

function barStateOptions(): SelectOption[] {
	return [
		{ id: BarState.Open, name: t("tasks.timeline.state.open"), color: "blue" },
		{ id: BarState.Done, name: t("tasks.timeline.state.done"), color: "gray" },
		{ id: BarState.Overdue, name: t("tasks.timeline.state.overdue"), color: "red" },
		{ id: BarState.Blocked, name: t("tasks.timeline.state.blocked"), color: "orange" },
	];
}

/** A dragged date as the start of its local day. Date-only ISO strings are
 *  local calendar days, not UTC midnights. */
export function timelineDay(value: unknown): number | null {
	if (value === null || value === undefined || value === "") return null;
	if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
		const [y, m, d] = value.split("-").map(Number);
		return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getTime();
	}
	const ms = value instanceof Date ? value.getTime() : new Date(value as string | number).getTime();
	return Number.isFinite(ms) ? dayStart(ms) : null;
}

export type TimelineMove = { scheduledAt?: number | null; dueAt?: number | null };

/** A bar drag as task dates: a whole-bar move shifts whichever dates the task
 *  has; a start edge sets the scheduled day; an end edge sets the due day. */
export function timelineMove(
	task: Task,
	span: { startMs: number; endMs: number },
	changes: Record<string, unknown>,
): TimelineMove | null {
	const start = START_KEY in changes ? timelineDay(changes[START_KEY]) : undefined;
	const end = END_KEY in changes ? timelineDay(changes[END_KEY]) : undefined;
	if (start !== undefined && end !== undefined && start !== null) {
		const delta = start - span.startMs;
		if (delta === 0) return null;
		return {
			...(task.scheduledAt !== null ? { scheduledAt: task.scheduledAt + delta } : {}),
			...(task.dueAt !== null ? { dueAt: task.dueAt + delta } : {}),
		};
	}
	if (start !== undefined && start !== null) return { scheduledAt: start };
	if (end !== undefined && end !== null) return { dueAt: end };
	return null;
}

export type TaskTimelineViewProps = {
	view: TaskViewContext;
	model: GanttModel;
	now: number;
	zoom: TimelineZoom;
	onZoomChange(zoom: TimelineZoom): void;
	onMove(taskId: string, move: TimelineMove): void;
};

export function TaskTimelineView(props: TaskTimelineViewProps) {
	const { view, model, now } = props;
	const records = useMemo(() => model.rows.map((row) => row.task), [model]);
	const store = useTaskGridStore(records);
	const rowOf = useMemo(() => new Map(model.rows.map((row) => [row.task.id, row])), [model]);
	const allIds = useMemo(() => new Set(records.map((task) => task.id)), [records]);

	const stateOf = useCallback(
		(task: Task): BarState => {
			if (isClosed(task)) return BarState.Done;
			if (task.dueAt !== null && task.dueAt < now) return BarState.Overdue;
			if (rowOf.get(task.id)?.blocked) return BarState.Blocked;
			return BarState.Open;
		},
		[rowOf, now],
	);

	const properties = useMemo<PropertySpec<Task>[]>(() => {
		const span = (task: Task) => rowOf.get(task.id)?.span;
		const readonly = (task: Task) => !!task.locked;
		return [
			nameProperty(),
			{
				key: START_KEY,
				kind: PropertyKind.Date,
				name: t("tasks.prop.scheduled"),
				defaultHidden: true,
				readonly,
				getValue: (task) => span(task)?.startMs ?? null,
			},
			{
				key: END_KEY,
				kind: PropertyKind.Date,
				name: t("tasks.prop.due"),
				defaultHidden: true,
				readonly,
				getValue: (task) => {
					const s = span(task);
					return s ? s.endMs - 1 : null;
				},
			},
			{
				key: BAR_STATE_KEY,
				kind: PropertyKind.Select,
				name: t("tasks.prop.status"),
				defaultHidden: true,
				readonly: true,
				options: barStateOptions(),
				getValue: (task) => stateOf(task),
			},
			{
				key: DEPENDS_ON_KEY,
				kind: PropertyKind.Reference,
				name: t("tasks.dependencies.heading"),
				defaultHidden: true,
				readonly: true,
				getValue: (task) => (task.dependsOn ?? []).filter((id) => allIds.has(id)),
				search: () => [],
				resolve: (ids, ctx) => ids.map((id) => ({ id, name: ctx.getRecord(id)?.name ?? id })),
			},
		];
	}, [rowOf, stateOf, allIds]);

	const { zoom } = props;
	const [initialZoom] = useState(zoom);
	const viewInit = useMemo<ViewInit>(
		() => ({
			id: "timeline",
			name: t("tasks.timeline.region"),
			kind: ViewKind.Timeline,
			timeline: {
				startKey: START_KEY,
				endKey: END_KEY,
				scale: ZOOM_SCALE[initialZoom],
				showToday: true,
				showWeekends: true,
				colorKey: BAR_STATE_KEY,
				dependencyKey: DEPENDS_ON_KEY,
			},
		}),
		[initialZoom],
	);

	const renderers = useMemo<Pick<ViewsConfig<Task>, "timeline">>(
		() => ({
			timeline: {
				scales: TIMELINE_ZOOMS.map((z) => ZOOM_SCALE[z]),
				render: (task) => {
					const row = rowOf.get(task.id);
					const estimate = formatMinutes(task.estimateMinutes ?? null);
					const dates = row
						? t("tasks.timeline.bar.dates", {
								start: formatDateRelative(row.span.startMs, now),
								end: formatDateRelative(row.span.endMs - 1, now),
							})
						: "";
					return (
						<span
							className="tasks-timeline__bar-label"
							data-state={stateOf(task)}
							data-derived-start={row?.span.derivedStart ? "true" : undefined}
							title={estimate.length > 0 ? `${task.name} · ${estimate}` : task.name}
						>
							{task.name}
							{dates ? <span className="tasks-sr-only">{`, ${dates}`}</span> : null}
						</span>
					);
				},
			},
		}),
		[rowOf, stateOf, now],
	);

	const { onMove, onZoomChange } = props;
	const writes = useMemo<TaskGridWrites>(
		() => ({
			update: (patches) => {
				const moved: Task[] = [];
				for (const patch of patches) {
					const task = store.getSnapshot().find((x) => x.id === patch.id);
					const row = rowOf.get(patch.id);
					if (!task || !row || task.locked) continue;
					const move = timelineMove(task, row.span, patch.changes);
					if (!move) continue;
					moved.push({ ...task, ...move });
					onMove(task.id, move);
				}
				if (moved.length > 0) store.applyLocal(moved);
			},
		}),
		[store, rowOf, onMove],
	);

	if (model.rows.length === 0) {
		return (
			<div className="tasks-timeline" aria-label={t("tasks.timeline.region")}>
				<EmptyState icon={IconName.KindDate} title={t("tasks.timeline.empty")} />
				<UnscheduledNote count={model.unscheduledCount} />
			</div>
		);
	}
	return (
		<div className="tasks-timeline">
			<TaskGrid
				id="tasks-timeline"
				className="tasks-grid tasks-grid--timeline"
				store={store}
				properties={properties}
				view={viewInit}
				renderers={renderers}
				writes={writes}
				onOpenTask={view.onOpenTask}
				menuFor={view.menuFor}
				highlightId={view.highlightId}
				onViewChange={(next) => {
					const scale = next.timeline?.scale;
					const picked = scale ? zoomForScale(scale) : null;
					if (picked && picked !== zoom) onZoomChange(picked);
				}}
				ariaLabel={t("tasks.timeline.region")}
			/>
			<UnscheduledNote count={model.unscheduledCount} />
		</div>
	);
}

function UnscheduledNote({ count }: { count: number }) {
	if (count === 0) return null;
	return (
		<p className="tasks-timeline__unscheduled">{tCount("tasks.timeline.unscheduled", count)}</p>
	);
}
