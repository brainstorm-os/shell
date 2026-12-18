/**
 * One task as a list row or board card — the content the fancy-grid list and
 * board layouts draw through `views.list.render` / `views.cards.render`. The
 * grid owns everything around it (the cursor, the click that opens the task,
 * drag, the right-click menu); the row owns its own controls: the three-state
 * completion toggle, the icon button, the tag chips, the ⋯ button, and a
 * Mod/Shift-click into the copy-set.
 *
 * The chips are glance-only: editing happens by opening the task. An unset
 * field shows no chip.
 */

import { EntityIcon } from "@brainstorm-os/editor";
import { summarizeRecurrence } from "@brainstorm-os/sdk-types";
import { type ObjectMenuContext, ObjectMenuMoreButton } from "@brainstorm-os/sdk/object-menu";
import { HEX } from "@brainstorm-os/sdk/property-ui/pure";
import { SelectionModifier, modifierFromEvent } from "@brainstorm-os/sdk/selection";
import type { MouseEvent } from "react";
import { recurrenceLabels } from "../i18n/recurrence-labels";
import { t } from "../i18n/t";
import { dateKey } from "../logic/date-buckets";
import { CompletionState, completionStateOf, isPastDue } from "../logic/task-status";
import { formatMinutes } from "../logic/task-time";
import type { Project } from "../types/project";
import { Priority, type Task } from "../types/task";
import {
	COMPLETION_ARIA_CHECKED,
	COMPLETION_GLYPH,
	COMPLETION_LABEL_KEY,
} from "./completion-toggle";
import { formatDateRelative } from "./format-date";
import { InlineRenameInput } from "./inline-rename";

const RECURRENCE_LABELS = recurrenceLabels();

export const PRIORITY_LABEL_KEY: Record<Priority, string> = {
	[Priority.None]: "tasks.priority.none",
	[Priority.Low]: "tasks.priority.low",
	[Priority.Medium]: "tasks.priority.medium",
	[Priority.High]: "tasks.priority.high",
	[Priority.Critical]: "tasks.priority.critical",
};

/** The name being typed for a task the board just created (a draft); a blank
 *  name cancels, so an abandoned draft never becomes a task. */
export type TaskRowNameEdit = {
	commit(name: string): void;
	cancel(): void;
};

export type TaskRowProps = {
	task: Task;
	now: number;
	projectsById: ReadonlyMap<string, Project>;
	/** False on the Project surface, whose header already names the project. */
	showProjectChip: boolean;
	onToggleComplete(task: Task): void;
	onPickIcon(task: Task): void;
	/** Mod / Shift click: into or out of the multi-select copy-set. A plain
	 *  click is the grid's (it opens the task). */
	onSelectTask(task: Task, modifier: SelectionModifier): void;
	multiSelected?: boolean;
	/** The shared object menu for the ⋯ button; absent in preview mode (no
	 *  runtime to act through), which renders no ⋯. */
	menuContext?: () => ObjectMenuContext;
	/** Set on date-grouped sections: a date chip that only repeats the
	 *  section heading's day is dropped. */
	sectionDateKey?: string | undefined;
	subtaskCount?: { done: number; total: number };
	blocked?: boolean;
	estimateMinutes?: number | null;
	loggedMinutes?: number | null;
	/** Vocabulary item ids with their display labels; a click filters by it. */
	tags?: readonly { id: string; label: string }[];
	onClickTag?(tagId: string): void;
	assigneeName?: string | null;
	/** Present while this row's name is being typed (a board draft). */
	nameEdit?: TaskRowNameEdit | undefined;
};

export function TaskRow(props: TaskRowProps) {
	const { task, now } = props;
	const completion = completionStateOf(task);
	const overdue = isPastDue(task, now);

	const onBodyClick = (event: MouseEvent<HTMLDivElement>) => {
		const modifier = modifierFromEvent({
			shift: event.shiftKey,
			mod: event.metaKey || event.ctrlKey,
		});
		if (modifier === SelectionModifier.None) return;
		event.stopPropagation();
		props.onSelectTask(task, modifier);
	};

	return (
		<div
			className={props.menuContext ? "task-row bs-object-menu__host--row" : "task-row"}
			data-task-id={task.id}
			data-done={String(completion === CompletionState.Done)}
			data-completion={completion}
			data-overdue={String(overdue)}
			data-priority={task.priority}
			data-multiselected={String(props.multiSelected ?? false)}
		>
			<CompletionToggle task={task} state={completion} onToggle={props.onToggleComplete} />
			{/* biome-ignore lint/a11y/useKeyWithClickEvents: only Mod/Shift clicks land here — the keyboard path to a task is the grid's cursor + Enter. */}
			<div className="task-row__body" onClick={onBodyClick}>
				<div className="task-row__heading">
					{task.icon ? (
						<button
							type="button"
							className="task-row__glyph"
							aria-label={t("tasks.row.icon.aria")}
							onClick={(event) => {
								event.stopPropagation();
								props.onPickIcon(task);
							}}
						>
							<EntityIcon icon={task.icon} size={16} />
						</button>
					) : null}
					{props.nameEdit ? (
						<div className="task-row__name">
							<InlineRenameInput
								initial={task.name}
								ariaLabel={t("tasks.board.addTask")}
								placeholder={t("tasks.board.addPlaceholder")}
								className="task-row__name-input"
								onCommit={props.nameEdit.commit}
								onCancel={props.nameEdit.cancel}
							/>
						</div>
					) : (
						<div className="task-row__name">
							<span className="task-row__name-label">{task.name}</span>
						</div>
					)}
				</div>
				<TaskChips {...props} overdue={overdue} />
			</div>
			{props.menuContext ? (
				<ObjectMenuMoreButton
					className="task-row__more"
					moreActionsLabel={t("tasks.menu.more")}
					context={props.menuContext}
				/>
			) : null}
		</div>
	);
}

function CompletionToggle({
	task,
	state,
	onToggle,
}: {
	task: Task;
	state: CompletionState;
	onToggle(task: Task): void;
}) {
	const glyph = COMPLETION_GLYPH[state];
	return (
		<button
			type="button"
			className="task-row__toggle"
			data-completion={state}
			role="checkbox"
			aria-checked={COMPLETION_ARIA_CHECKED[state]}
			aria-label={t(COMPLETION_LABEL_KEY[state], { name: task.name })}
			onClick={(event) => {
				event.stopPropagation();
				onToggle(task);
			}}
		>
			<svg viewBox="0 0 16 16" aria-hidden="true" className="task-row__tick">
				{glyph ? (
					<path
						d={glyph}
						fill="none"
						stroke="currentColor"
						strokeWidth="2"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				) : null}
			</svg>
		</button>
	);
}

function TaskChips(props: TaskRowProps & { overdue: boolean }) {
	const { task, now, overdue } = props;
	const anchor = task.dueAt ?? task.scheduledAt;
	const showDate =
		anchor !== null &&
		(props.sectionDateKey === undefined || dateKey(anchor) !== props.sectionDateKey);
	const project =
		props.showProjectChip && task.projectId !== null
			? props.projectsById.get(task.projectId)
			: undefined;
	const estimate = props.estimateMinutes ?? 0;
	const logged = props.loggedMinutes ?? 0;
	const recurrence =
		task.recurrence !== null ? summarizeRecurrence(task.recurrence, RECURRENCE_LABELS) : null;

	return (
		<div className="task-row__chips">
			{task.priority !== Priority.None ? (
				<span className="task-row__chip" data-kind="priority" data-value={task.priority}>
					{t(PRIORITY_LABEL_KEY[task.priority])}
				</span>
			) : null}
			{showDate && anchor !== null ? (
				<DateChip task={task} anchor={anchor} now={now} overdue={overdue} />
			) : null}
			{recurrence !== null ? (
				<span className="task-row__chip" data-kind="recurring" title={recurrence}>
					<span className="tasks-sr-only">{recurrence}</span>
					<span aria-hidden="true">↻</span>
				</span>
			) : null}
			{project ? (
				<span
					className="task-row__chip"
					data-kind="project"
					title={project.name}
					style={
						project.colorHint && HEX.test(project.colorHint)
							? ({ "--chip-color": project.colorHint } as React.CSSProperties)
							: undefined
					}
				>
					<span className="task-row__chip-text">{project.name}</span>
				</span>
			) : null}
			{props.assigneeName ? (
				<span
					className="task-row__assignee"
					title={t("tasks.row.assignee.title", { name: props.assigneeName })}
				>
					{props.assigneeName}
				</span>
			) : null}
			{props.subtaskCount && props.subtaskCount.total > 0 ? (
				<span
					className="task-row__subtasks"
					title={t("tasks.subtasks.heading")}
					data-complete={props.subtaskCount.done === props.subtaskCount.total ? "true" : undefined}
				>
					{`☑ ${t("tasks.subtasks.progress", {
						done: props.subtaskCount.done,
						total: props.subtaskCount.total,
					})}`}
				</span>
			) : null}
			{props.blocked ? (
				<span className="task-row__blocked">{t("tasks.dependencies.blocked")}</span>
			) : null}
			{(props.tags ?? []).map((tag) => (
				<button
					key={tag.id}
					type="button"
					className="task-row__tag"
					disabled={!props.onClickTag}
					onClick={(event) => {
						event.stopPropagation();
						props.onClickTag?.(tag.id);
					}}
				>
					{tag.label}
				</button>
			))}
			{estimate > 0 ? (
				<span className="task-row__time" data-over={logged > estimate ? "true" : undefined}>
					{logged > 0
						? `${formatMinutes(logged)} / ${formatMinutes(estimate)}`
						: formatMinutes(estimate)}
				</span>
			) : null}
		</div>
	);
}

/** One visible format for every date chip — the bare relative date. The
 *  due-vs-scheduled phrase is real sr-only text (ARIA ignores an aria-label
 *  on a generic span) and the tooltip; the visible date is aria-hidden so it
 *  is not announced twice. */
function DateChip({
	task,
	anchor,
	now,
	overdue,
}: {
	task: Task;
	anchor: number;
	now: number;
	overdue: boolean;
}) {
	const date = formatDateRelative(anchor, now);
	const semantics = t(task.dueAt !== null ? "tasks.row.due.sr" : "tasks.row.scheduled.sr", {
		date,
	});
	return (
		<span className="task-row__chip" data-kind={overdue ? "date-overdue" : "date"} title={semantics}>
			<span className="tasks-sr-only">{semantics}</span>
			<span aria-hidden="true">{date}</span>
		</span>
	);
}
