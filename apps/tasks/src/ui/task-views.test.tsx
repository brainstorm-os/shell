/**
 * @vitest-environment jsdom
 *
 * The Tasks views on fancy-grid: the surface header, the list (sections,
 * open on click / Enter, the object menu on right-click), the board (status
 * columns, a new card named in place) and the timeline (bars, the empty
 * state, bar drags as task dates).
 */

import { TimelineScale } from "@brainstorm-os/sdk/fancy-grid";
import { stubGridLayout } from "@brainstorm-os/sdk/fancy-grid/testing";
import { BrainstormMenuProvider } from "@brainstorm-os/sdk/menus";
import { type ReactNode, act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { compileBoard } from "../logic/compile-board";
import { compileSurface } from "../logic/compile-surface";
import { compileGantt } from "../logic/gantt";
import { TaskSort } from "../logic/task-sort";
import { TaskSurface, UpcomingGrouping } from "../types/surface";
import { Priority, type Task, TaskStatus } from "../types/task";
import { listModel } from "./grid/list-model";
import {
	SurfaceHeader,
	TaskBoardView,
	TaskListView,
	TaskTimelineView,
	type TaskViewContext,
	TimelineZoom,
	moveBefore,
	timelineDay,
	timelineMove,
	zoomForScale,
} from "./task-views";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

stubGridLayout({ viewport: { width: 1200, height: 800 }, item: { width: 280, height: 100 } });

const NOW = new Date(2026, 5, 20, 10, 0, 0, 0).getTime();
const DAY = 86_400_000;

function task(id: string, overrides: Partial<Task> = {}): Task {
	return {
		id,
		name: `Task ${id}`,
		completedAt: null,
		priority: Priority.None,
		scheduledAt: null,
		dueAt: null,
		projectId: null,
		assigneeId: null,
		parentId: null,
		recurrence: null,
		statusKey: null,
		createdAt: 0,
		updatedAt: 0,
		...overrides,
	};
}

function viewContext(overrides: Partial<TaskViewContext> = {}): TaskViewContext {
	return {
		rowProps: (t) => ({
			task: t,
			now: NOW,
			projectsById: new Map(),
			showProjectChip: true,
			onToggleComplete: vi.fn(),
			onPickIcon: vi.fn(),
			onSelectTask: vi.fn(),
		}),
		onOpenTask: vi.fn(),
		highlightId: null,
		...overrides,
	};
}

const mounted: Root[] = [];

function render(node: ReactNode): HTMLElement {
	const host = document.createElement("div");
	document.body.appendChild(host);
	const root = createRoot(host);
	mounted.push(root);
	act(() => root.render(<BrainstormMenuProvider>{node}</BrainstormMenuProvider>));
	return host;
}

function fire(el: Element | null | undefined, event: Event): void {
	if (!el) throw new Error("no element");
	act(() => {
		el.dispatchEvent(event);
	});
}

function click(el: Element | null | undefined, init: MouseEventInit = {}): void {
	fire(el, new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ...init }));
	fire(el, new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init }));
}

function press(el: Element | null | undefined, key: string): void {
	fire(el, new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

function type(input: HTMLInputElement, value: string): void {
	const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
	act(() => {
		setter?.call(input, value);
		input.dispatchEvent(new Event("input", { bubbles: true }));
	});
}

afterEach(() => {
	act(() => {
		for (const root of mounted.splice(0)) root.unmount();
	});
	document.body.replaceChildren();
});

describe("moveBefore", () => {
	it("moves ids in front of another, or to the end", () => {
		expect(moveBefore(["a", "b", "c", "d"], ["d"], "b")).toEqual(["a", "d", "b", "c"]);
		expect(moveBefore(["a", "b", "c"], ["a"], null)).toEqual(["b", "c", "a"]);
		expect(moveBefore(["a", "b", "c"], ["a", "c"], "b")).toEqual(["a", "c", "b"]);
		expect(moveBefore(["a", "b"], ["a"], "missing")).toEqual(["b", "a"]);
	});
});

describe("timeline dates", () => {
	it("reads a dragged date as the start of its local day", () => {
		expect(timelineDay("2026-06-22")).toBe(new Date(2026, 5, 22).getTime());
		expect(timelineDay(new Date(2026, 5, 22, 15).getTime())).toBe(new Date(2026, 5, 22).getTime());
		expect(timelineDay(new Date(2026, 5, 23, 9))).toBe(new Date(2026, 5, 23).getTime());
		expect(timelineDay(null)).toBeNull();
		expect(timelineDay("")).toBeNull();
		expect(timelineDay("not a date")).toBeNull();
	});

	it("maps a bar drag onto the task's dates", () => {
		const start = new Date(2026, 5, 20).getTime();
		const span = { startMs: start, endMs: start + 2 * DAY };
		const both = task("a", { scheduledAt: start, dueAt: start + DAY });
		expect(timelineMove(both, span, { start: "2026-06-22", end: "2026-06-23" })).toEqual({
			scheduledAt: start + 2 * DAY,
			dueAt: start + 3 * DAY,
		});
		const dueOnly = task("b", { dueAt: start + DAY });
		expect(timelineMove(dueOnly, span, { start: "2026-06-21", end: "2026-06-22" })).toEqual({
			dueAt: start + 2 * DAY,
		});
		expect(timelineMove(both, span, { start: "2026-06-21" })).toEqual({ scheduledAt: start + DAY });
		expect(timelineMove(both, span, { end: "2026-06-25" })).toEqual({ dueAt: start + 5 * DAY });
		expect(timelineMove(both, span, { start: "2026-06-20", end: "2026-06-21" })).toBeNull();
		expect(timelineMove(both, span, {})).toBeNull();
	});

	it("maps the grid's scales back to the stored density", () => {
		expect(zoomForScale(TimelineScale.Day)).toBe(TimelineZoom.Days);
		expect(zoomForScale(TimelineScale.Week)).toBe(TimelineZoom.Weeks);
		expect(zoomForScale(TimelineScale.Month)).toBe(TimelineZoom.Months);
		expect(zoomForScale(TimelineScale.Quarter)).toBeNull();
	});
});

describe("SurfaceHeader", () => {
	it("shows the title, the count, the show-completed toggle and the sort and group-by pickers", () => {
		const onToggle = vi.fn();
		const host = render(
			<SurfaceHeader
				title="Upcoming"
				count={3}
				showCompleted={{ value: true, onToggle }}
				sort={{ value: TaskSort.DueDate, onChange: vi.fn() }}
				grouping={{ value: UpcomingGrouping.Priority, onChange: vi.fn() }}
			/>,
		);
		expect(host.querySelector("h1")?.textContent).toBe("Upcoming");
		expect(host.querySelector(".tasks-surface__count")?.textContent).toBe("3 tasks");
		const toggle = host.querySelector<HTMLButtonElement>(".tasks-surface__toggle");
		expect(toggle?.getAttribute("aria-pressed")).toBe("true");
		click(toggle);
		expect(onToggle).toHaveBeenCalledTimes(1);
		const pickers = [...host.querySelectorAll<HTMLButtonElement>("button.bs-select")];
		expect(pickers.map((p) => p.getAttribute("aria-label"))).toEqual([
			"Sort tasks by",
			"Group tasks by",
		]);
		expect(pickers.map((p) => p.textContent)).toEqual(["Due date", "Priority"]);
		expect(host.querySelector("select")).toBeNull();
	});

	it("leaves out what the surface does not offer", () => {
		const host = render(<SurfaceHeader title="Search results" count={0} />);
		expect(host.querySelector(".tasks-surface__count")?.textContent).toBe("No tasks");
		expect(host.querySelector(".tasks-surface__toggle")).toBeNull();
		expect(host.querySelector("button.bs-select")).toBeNull();
	});

	it("double-click renames a project title in place: Enter commits, Escape keeps the old name", () => {
		const onRename = vi.fn();
		const host = render(<SurfaceHeader title="Garden" count={1} onRename={onRename} />);
		const title = host.querySelector("h1");
		expect(title?.classList.contains("tasks-surface__title--editable")).toBe(true);
		fire(title, new MouseEvent("dblclick", { bubbles: true }));
		const input = host.querySelector<HTMLInputElement>(".tasks-surface__title-input");
		if (!input) throw new Error("no rename input");
		expect(input.value).toBe("Garden");
		type(input, "Allotment");
		press(input, "Enter");
		expect(onRename).toHaveBeenCalledWith("Allotment");
		expect(host.querySelector("h1")).not.toBeNull();

		fire(host.querySelector("h1"), new MouseEvent("dblclick", { bubbles: true }));
		press(host.querySelector(".tasks-surface__title-input"), "Escape");
		expect(onRename).toHaveBeenCalledTimes(1);
	});
});

describe("TaskListView", () => {
	function todayModel() {
		const tasks = [
			task("late", { scheduledAt: NOW - 2 * DAY }),
			task("now", { scheduledAt: NOW }),
			task("also", { scheduledAt: NOW }),
		];
		return listModel(compileSurface(tasks, TaskSurface.Today, { now: NOW }), NOW);
	}

	it("draws each task through the task row, under its section heading", () => {
		const host = render(
			<TaskListView view={viewContext()} gridId="t-today" model={todayModel()} ariaLabel="Today" />,
		);
		const rows = [...host.querySelectorAll<HTMLElement>(".task-row")];
		expect(rows.map((r) => r.dataset.taskId)).toEqual(["late", "now", "also"]);
		const text = host.textContent ?? "";
		expect(text).toContain("Overdue");
		expect(host.querySelector('[role="grid"]')?.getAttribute("aria-label")).toBe("Today");
		// The Today section's rows drop the date chip that repeats its heading.
		const nowRow = rows[1];
		expect(nowRow?.querySelector('.task-row__chip[data-kind^="date"]')).toBeNull();
		expect(rows[0]?.querySelector('.task-row__chip[data-kind^="date"]')).not.toBeNull();
	});

	it("a plain click opens the task; a click on the checkbox does not", () => {
		const onOpenTask = vi.fn();
		const onToggleComplete = vi.fn();
		const base = viewContext();
		const view = viewContext({
			onOpenTask,
			rowProps: (t) => ({ ...base.rowProps(t), onToggleComplete }),
		});
		const host = render(
			<TaskListView view={view} gridId="t" model={todayModel()} ariaLabel="Today" />,
		);
		click(host.querySelector('[data-task-id="now"] .task-row__body'));
		expect(onOpenTask).toHaveBeenCalledWith(expect.objectContaining({ id: "now" }));
		click(host.querySelector('[data-task-id="late"] .task-row__toggle'));
		expect(onToggleComplete).toHaveBeenCalledWith(expect.objectContaining({ id: "late" }));
		expect(onOpenTask).toHaveBeenCalledTimes(1);
	});

	it("Enter opens the task under the cursor", () => {
		const onOpenTask = vi.fn();
		const host = render(
			<TaskListView
				view={viewContext({ onOpenTask })}
				gridId="t"
				model={todayModel()}
				ariaLabel="Today"
			/>,
		);
		const grid = host.querySelector('[role="grid"]');
		act(() => (grid as HTMLElement).focus());
		press(grid, "ArrowDown");
		press(grid, "Enter");
		expect(onOpenTask).toHaveBeenCalledTimes(1);
	});

	it("right-click asks for the task's object menu", () => {
		const menuFor = vi.fn(() => null);
		const host = render(
			<TaskListView
				view={viewContext({ menuFor })}
				gridId="t"
				model={todayModel()}
				ariaLabel="Today"
			/>,
		);
		fire(
			host.querySelector('[data-task-id="also"]'),
			new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 4, clientY: 4 }),
		);
		expect(menuFor).toHaveBeenCalledWith(expect.objectContaining({ id: "also" }));
	});

	it("marks the highlighted task as current", () => {
		const host = render(
			<TaskListView
				view={viewContext({ highlightId: "also" })}
				gridId="t"
				model={todayModel()}
				ariaLabel="Today"
			/>,
		);
		const current = host.querySelector('[aria-current="true"], [data-current]');
		expect(current?.querySelector(".task-row")?.getAttribute("data-task-id")).toBe("also");
	});
});

describe("TaskBoardView", () => {
	function columns(tasks: Task[]) {
		return compileBoard(tasks, [
			TaskStatus.Todo,
			TaskStatus.InProgress,
			TaskStatus.Done,
			TaskStatus.Cancelled,
		]);
	}

	function renderBoard(tasks: Task[], overrides: Partial<Parameters<typeof TaskBoardView>[0]> = {}) {
		const props = {
			view: viewContext(),
			columns: columns(tasks),
			labelFor: (key: string) => `Status ${key}`,
			onMoveToStatus: vi.fn(),
			draftFor: (statusKey: string) => task("draft", { name: "", statusKey }),
			onCreate: vi.fn((draft: Task, name: string) => ({ ...draft, name })),
			...overrides,
		};
		return { host: render(<TaskBoardView {...props} />), props };
	}

	it("draws one column per status with its cards", () => {
		const { host } = renderBoard([
			task("a", { statusKey: TaskStatus.Todo }),
			task("b", { statusKey: TaskStatus.InProgress }),
			task("c", { completedAt: 1 }),
		]);
		const cols = [...host.querySelectorAll<HTMLElement>(".fg-board-column")];
		expect(cols).toHaveLength(4);
		expect(host.textContent).toContain(`Status ${TaskStatus.InProgress}`);
		expect(
			[...host.querySelectorAll<HTMLElement>(".task-row")].map((r) => r.dataset.taskId).sort(),
		).toEqual(["a", "b", "c"]);
	});

	it("a new card is named in place, then saved in its column (and not opened)", () => {
		const onOpenTask = vi.fn();
		const { host, props } = renderBoard([task("a", { statusKey: TaskStatus.Todo })], {
			view: viewContext({ onOpenTask }),
		});
		const add = host.querySelector<HTMLButtonElement>(".fg-add-button");
		expect(add?.textContent).toContain("New task");
		click(add);
		const input = host.querySelector<HTMLInputElement>(".task-row__name-input");
		if (!input) throw new Error("no draft input");
		type(input, "Plan sprint");
		press(input, "Enter");
		expect(props.onCreate).toHaveBeenCalledWith(
			expect.objectContaining({ id: "draft", statusKey: TaskStatus.Todo }),
			"Plan sprint",
		);
		expect(host.querySelector(".task-row__name-input")).toBeNull();
		expect(onOpenTask).not.toHaveBeenCalled();
	});

	it("an abandoned new card disappears without saving", () => {
		const { host, props } = renderBoard([task("a", { statusKey: TaskStatus.Todo })]);
		click(host.querySelector(".fg-add-button"));
		press(host.querySelector(".task-row__name-input"), "Escape");
		expect(props.onCreate).not.toHaveBeenCalled();
		expect(host.querySelector('[data-task-id="draft"]')).toBeNull();
	});
});

describe("TaskTimelineView", () => {
	it("draws a bar per dated task and notes the undated ones", () => {
		const tasks = [
			task("a", { scheduledAt: NOW, dueAt: NOW + 2 * DAY }),
			task("b", { dueAt: NOW + DAY }),
			task("undated"),
		];
		const host = render(
			<TaskTimelineView
				view={viewContext()}
				model={compileGantt(tasks, NOW)}
				now={NOW}
				zoom={TimelineZoom.Weeks}
				onZoomChange={vi.fn()}
				onMove={vi.fn()}
			/>,
		);
		const labels = [...host.querySelectorAll<HTMLElement>(".tasks-timeline__bar-label")];
		expect(labels.map((l) => l.firstChild?.textContent).sort()).toEqual(["Task a", "Task b"]);
		expect(labels.find((l) => l.textContent?.startsWith("Task b"))?.dataset.derivedStart).toBe(
			"true",
		);
		expect(labels[0]?.querySelector(".tasks-sr-only")?.textContent).toContain(" to ");
		expect(host.querySelector(".tasks-timeline__unscheduled")?.textContent).toBe(
			"1 unscheduled task not shown",
		);
	});

	it("shows the empty state when nothing is dated", () => {
		const host = render(
			<TaskTimelineView
				view={viewContext()}
				model={compileGantt([task("undated")], NOW)}
				now={NOW}
				zoom={TimelineZoom.Days}
				onZoomChange={vi.fn()}
				onMove={vi.fn()}
			/>,
		);
		expect(host.querySelector(".bs-empty-state")).not.toBeNull();
		expect(host.querySelector(".fg-timeline")).toBeNull();
	});
});
