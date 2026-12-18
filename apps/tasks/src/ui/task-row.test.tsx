/**
 * @vitest-environment jsdom
 *
 * The task row the list and board draw (`<TaskRow>`): its glance-only chips,
 * the three-state completion toggle, and the clicks it keeps for itself — the
 * toggle, the tag chips and a Mod/Shift-click into the copy-set — while a plain
 * click is left to the grid, which opens the task.
 */

import { IconKind, RecurrenceKind } from "@brainstorm-os/sdk-types";
import { SelectionModifier } from "@brainstorm-os/sdk/selection";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CompletionState } from "../logic/task-status";
import type { Project } from "../types/project";
import { Priority, type Task, TaskStatus } from "../types/task";
import { TaskRow, type TaskRowProps } from "./task-row";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function task(overrides: Partial<Task> = {}): Task {
	return {
		id: "task-1",
		name: "Buy milk",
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

function project(id: string, overrides: Partial<Project> = {}): Project {
	return {
		id,
		name: `Project ${id}`,
		statusKey: null,
		milestoneAt: null,
		colorHint: null,
		createdAt: 0,
		updatedAt: 0,
		...overrides,
	};
}

const roots: Root[] = [];

function mount(
	task: Task,
	overrides: Partial<TaskRowProps> = {},
): {
	row: HTMLElement;
	props: TaskRowProps;
	/** A click handler around the row, standing in for the grid's open-on-click. */
	outer: ReturnType<typeof vi.fn>;
} {
	const props: TaskRowProps = {
		task,
		now: 0,
		projectsById: new Map(),
		showProjectChip: true,
		onToggleComplete: vi.fn(),
		onPickIcon: vi.fn(),
		onSelectTask: vi.fn(),
		...overrides,
	};
	const host = document.createElement("div");
	document.body.appendChild(host);
	const root = createRoot(host);
	roots.push(root);
	const outer = vi.fn();
	act(() =>
		root.render(
			// biome-ignore lint/a11y/useKeyWithClickEvents: a test stand-in for the grid's row click.
			<div onClick={outer}>
				<TaskRow {...props} />
			</div>,
		),
	);
	const row = host.firstElementChild?.firstElementChild;
	if (!(row instanceof HTMLElement)) throw new Error("no row");
	return { row, props, outer };
}

function click(el: Element | null, init: MouseEventInit = {}): void {
	act(() => {
		el?.dispatchEvent(new MouseEvent("click", { bubbles: true, ...init }));
	});
}

afterEach(() => {
	act(() => {
		for (const root of roots.splice(0)) root.unmount();
	});
	document.body.replaceChildren();
});

describe("overdue treatment", () => {
	const NOW = new Date(2026, 5, 20, 10, 0, 0, 0).getTime(); // 2026-06-20 10:00 local
	const DAY = 86_400_000;

	it("an open task scheduled for a past day reads as overdue (red chip), matching the Today Overdue section", () => {
		const { row } = mount(task({ scheduledAt: NOW - 3 * DAY }), { now: NOW });
		expect(row.dataset.overdue).toBe("true");
		expect(row.querySelector('.task-row__chip[data-kind="date-overdue"]')).not.toBeNull();
	});

	it("a task scheduled earlier today is NOT overdue", () => {
		const { row } = mount(task({ scheduledAt: NOW - 2 * 3_600_000 }), { now: NOW });
		expect(row.dataset.overdue).toBe("false");
		expect(row.querySelector('.task-row__chip[data-kind="date"]')).not.toBeNull();
	});

	it("a completed task scheduled in the past is never overdue", () => {
		const { row } = mount(task({ scheduledAt: NOW - 3 * DAY, completedAt: NOW - DAY }), { now: NOW });
		expect(row.dataset.overdue).toBe("false");
	});
});

describe("glance-only chips", () => {
	it("renders a glance-only priority chip (no click handler) when set", () => {
		const { row } = mount(task({ priority: Priority.High }));
		const chip = row.querySelector<HTMLElement>('.task-row__chip[data-kind="priority"]');
		expect(chip).not.toBeNull();
		expect(chip?.tagName).toBe("SPAN");
		expect(chip?.dataset.value).toBe(Priority.High);
	});

	it("omits the priority chip when priority is None", () => {
		const { row } = mount(task({ priority: Priority.None }));
		expect(row.querySelector('.task-row__chip[data-kind="priority"]')).toBeNull();
	});

	it("omits the date chip when no dates set", () => {
		const { row } = mount(task());
		expect(row.querySelector('.task-row__chip[data-kind="date"]')).toBeNull();
	});

	it("renders a glance-only date chip when a date is set", () => {
		const { row } = mount(task({ dueAt: 1234 }));
		const chip = row.querySelector<HTMLElement>('.task-row__chip[data-kind^="date"]');
		expect(chip).not.toBeNull();
		expect(chip?.tagName).toBe("SPAN");
	});

	it("due and scheduled chips share ONE visible format (bare date); semantics live in tooltip + sr-only text", () => {
		const NOW = new Date(2026, 5, 20, 10, 0, 0, 0).getTime();
		const JUN_27 = new Date(2026, 5, 27, 9, 0, 0, 0).getTime();
		const chipOf = (row: HTMLElement) =>
			row.querySelector<HTMLElement>('.task-row__chip[data-kind^="date"]');
		const visibleTextOf = (chip: HTMLElement | null | undefined) =>
			chip?.querySelector('[aria-hidden="true"]')?.textContent;

		const due = chipOf(mount(task({ dueAt: JUN_27 }), { now: NOW }).row);
		const scheduled = chipOf(mount(task({ id: "task-2", scheduledAt: JUN_27 }), { now: NOW }).row);

		// Same visible text — no "Due " prefix on one and a bare date on the other.
		expect(visibleTextOf(due)).toBe(visibleTextOf(scheduled));
		expect(visibleTextOf(due)).not.toContain("Due");
		// The due-vs-scheduled distinction is REAL (visually-hidden) text, so
		// screen readers announce it — NOT an aria-label, which ARIA prohibits
		// on a generic-role <span> and screen readers ignore in browse mode.
		expect(due?.getAttribute("aria-label")).toBeNull();
		const srDue = due?.querySelector(".tasks-sr-only");
		const srScheduled = scheduled?.querySelector(".tasks-sr-only");
		expect(srDue?.textContent).toBe(`Due ${visibleTextOf(due)}`);
		expect(srScheduled?.textContent).toBe(`Scheduled ${visibleTextOf(scheduled)}`);
		// The visible bare date is aria-hidden so the date isn't announced twice
		// (the sr-only phrase already contains it).
		expect(due?.querySelector('[aria-hidden="true"]')?.textContent).not.toContain("Due");
		// Tooltip keeps the full phrase for mouse users.
		expect(due?.title).toBe(`Due ${visibleTextOf(due)}`);
		expect(scheduled?.title).toBe(`Scheduled ${visibleTextOf(scheduled)}`);
	});

	it("recurrence chip announces the summary via sr-only text; the ↻ glyph is aria-hidden", () => {
		const { row } = mount(task({ recurrence: { kind: RecurrenceKind.Daily, every: 1 } }));
		const chip = row.querySelector<HTMLElement>('.task-row__chip[data-kind="recurring"]');
		expect(chip).not.toBeNull();
		// Real hidden text, not aria-label — ARIA prohibits naming a
		// generic-role span, so screen readers would ignore an aria-label.
		expect(chip?.getAttribute("aria-label")).toBeNull();
		expect(chip?.querySelector(".tasks-sr-only")?.textContent).toBe("Every day");
		// The glyph reads as garbage or nothing — hide it from AT.
		const glyph = chip?.querySelector('[aria-hidden="true"]');
		expect(glyph?.textContent).toBe("↻");
		// Tooltip keeps the summary for mouse users.
		expect(chip?.title).toBe("Every day");
	});

	it("omits the project chip when projectId is null", () => {
		const { row } = mount(task());
		expect(row.querySelector('.task-row__chip[data-kind="project"]')).toBeNull();
	});

	it("project chip renders the project name when populated", () => {
		const proj = project("proj-a", { name: "Garden" });
		const { row } = mount(task({ projectId: "proj-a" }), {
			projectsById: new Map([["proj-a", proj]]),
		});
		const chip = row.querySelector<HTMLElement>('.task-row__chip[data-kind="project"]');
		expect(chip?.textContent).toBe("Garden");
	});

	it("paints the project colour only when it is a hex colour", () => {
		const chipColour = (colorHint: string) => {
			const { row } = mount(task({ projectId: "proj-a" }), {
				projectsById: new Map([["proj-a", project("proj-a", { colorHint })]]),
			});
			return row
				.querySelector<HTMLElement>('.task-row__chip[data-kind="project"]')
				?.style.getPropertyValue("--chip-color");
		};
		expect(chipColour("#d49241")).toBe("#d49241");
		expect(chipColour("url(https://example.test/x.png)")).toBe("");
	});

	it("hides the project chip when showProjectChip is false", () => {
		const proj = project("proj-a", { name: "Garden" });
		const { row } = mount(task({ projectId: "proj-a" }), {
			showProjectChip: false,
			projectsById: new Map([["proj-a", proj]]),
		});
		expect(row.querySelector('.task-row__chip[data-kind="project"]')).toBeNull();
	});

	it("renders the project name in its own ellipsis span with a full-name title", () => {
		const long = "Cross-cutting tracks (Help, Net broker, NAPI, OpenRes, Feedback, Welcome, …)";
		const proj = project("proj-a", { name: long });
		const { row } = mount(task({ projectId: "proj-a" }), {
			projectsById: new Map([["proj-a", proj]]),
		});
		const chip = row.querySelector<HTMLElement>('.task-row__chip[data-kind="project"]');
		expect(chip?.querySelector(".task-row__chip-text")?.textContent).toBe(long);
		expect(chip?.title).toBe(long);
	});
});

describe("date chip suppression in date-grouped sections", () => {
	const JUN_23 = new Date(2026, 5, 23, 9, 0, 0).getTime();
	const JUN_24 = new Date(2026, 5, 24, 9, 0, 0).getTime();

	function dateChipOf(row: HTMLElement): HTMLElement | null {
		return row.querySelector<HTMLElement>('.task-row__chip[data-kind^="date"]');
	}

	it("suppresses the date chip when the row's date matches the section day", () => {
		const { row } = mount(task({ dueAt: JUN_23 }), { sectionDateKey: "2026-06-23" });
		expect(dateChipOf(row)).toBeNull();
	});

	it("keeps the date chip when the due date diverges from the section day", () => {
		const { row } = mount(task({ scheduledAt: JUN_23, dueAt: JUN_24 }), {
			sectionDateKey: "2026-06-23",
		});
		expect(dateChipOf(row)?.textContent).toContain("Jun 24");
	});

	it("keeps the date chip when no sectionDateKey is supplied", () => {
		const { row } = mount(task({ dueAt: JUN_23 }));
		expect(dateChipOf(row)).not.toBeNull();
	});
});

describe("clicks the row keeps", () => {
	it("a plain click on the body is left to the grid (no selection call)", () => {
		const { row, props, outer } = mount(task());
		click(row.querySelector(".task-row__body"));
		expect(props.onSelectTask).not.toHaveBeenCalled();
		expect(outer).toHaveBeenCalledTimes(1);
	});

	it("Cmd/Ctrl-click toggles the task in the copy-set and Shift-click extends it", () => {
		const { row, props } = mount(task());
		const body = row.querySelector(".task-row__body");
		click(body, { metaKey: true });
		expect(props.onSelectTask).toHaveBeenLastCalledWith(
			expect.objectContaining({ id: "task-1" }),
			SelectionModifier.Toggle,
		);
		click(body, { shiftKey: true });
		expect(props.onSelectTask).toHaveBeenLastCalledWith(
			expect.objectContaining({ id: "task-1" }),
			SelectionModifier.Range,
		);
	});

	it("a modifier click does not reach the grid (it would open the task)", () => {
		const { row, outer } = mount(task());
		click(row.querySelector(".task-row__body"), { metaKey: true });
		expect(outer).not.toHaveBeenCalled();
	});

	it("reflects the copy-set via data-multiselected", () => {
		expect(mount(task(), { multiSelected: true }).row.dataset.multiselected).toBe("true");
		expect(mount(task()).row.dataset.multiselected).toBe("false");
	});

	it("the name is plain text, so a click on it opens the task like the rest of the row", () => {
		const { row } = mount(task({ name: "Original" }));
		const label = row.querySelector(".task-row__name-label");
		expect(label?.tagName).toBe("SPAN");
		expect(label?.textContent).toBe("Original");
	});

	it("the icon button opens the icon picker without opening the task", () => {
		const { row, props, outer } = mount(task({ icon: { kind: IconKind.Emoji, value: "🍎" } }));
		click(row.querySelector(".task-row__glyph"));
		expect(props.onPickIcon).toHaveBeenCalledTimes(1);
		expect(outer).not.toHaveBeenCalled();
	});

	it("no icon, no icon button", () => {
		expect(mount(task()).row.querySelector(".task-row__glyph")).toBeNull();
	});

	it("draws the ⋯ object-menu button only with a menu", () => {
		expect(mount(task()).row.querySelector(".task-row__more")).toBeNull();
		const withMenu = mount(task(), { menuContext: () => null });
		expect(withMenu.row.classList.contains("bs-object-menu__host--row")).toBe(true);
		expect(withMenu.row.querySelector("button[aria-label]")).not.toBeNull();
	});
});

describe("completion toggle (9.14.17)", () => {
	function toggleOf(row: HTMLElement): HTMLButtonElement {
		const toggle = row.querySelector<HTMLButtonElement>(".task-row__toggle");
		if (!toggle) throw new Error("no toggle");
		return toggle;
	}

	it("is a tri-state checkbox: unchecked / checked / mixed, each with a state-naming label", () => {
		const open = toggleOf(mount(task()).row);
		expect(open.getAttribute("role")).toBe("checkbox");
		expect(open.getAttribute("aria-checked")).toBe("false");
		expect(open.getAttribute("aria-label")).toBe("Mark “Buy milk” done");
		expect(open.querySelector("path")).toBeNull();

		const doneRow = mount(task({ completedAt: 1 })).row;
		expect(toggleOf(doneRow).getAttribute("aria-checked")).toBe("true");
		expect(toggleOf(doneRow).querySelector("path")).not.toBeNull();
		expect(doneRow.dataset.done).toBe("true");

		const wontDoRow = mount(task({ statusKey: TaskStatus.Cancelled })).row;
		const wontDo = toggleOf(wontDoRow);
		expect(wontDo.getAttribute("aria-checked")).toBe("mixed");
		expect(wontDo.dataset.completion).toBe(CompletionState.WontDo);
		expect(wontDoRow.dataset.completion).toBe(CompletionState.WontDo);
		expect(wontDoRow.dataset.done).toBe("false");
		expect(wontDo.getAttribute("aria-label")).toBe("“Buy milk” won’t be done — reopen");
	});

	it("clicking it hands the task to the cycle handler and does not open the task", () => {
		const { row, props, outer } = mount(task());
		click(toggleOf(row));
		expect(props.onToggleComplete).toHaveBeenCalledTimes(1);
		expect(props.onSelectTask).not.toHaveBeenCalled();
		expect(outer).not.toHaveBeenCalled();
	});
});

describe("draft name (a card the board just made)", () => {
	it("Enter commits the trimmed name", () => {
		const commit = vi.fn();
		const cancel = vi.fn();
		const { row } = mount(task({ name: "" }), { nameEdit: { commit, cancel } });
		const input = row.querySelector<HTMLInputElement>(".task-row__name-input");
		if (!input) throw new Error("no input");
		expect(document.activeElement).toBe(input);
		act(() => {
			const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
			setter?.call(input, "  Write tests  ");
			input.dispatchEvent(new Event("input", { bubbles: true }));
		});
		act(() => {
			input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		});
		expect(commit).toHaveBeenCalledWith("Write tests");
		expect(cancel).not.toHaveBeenCalled();
	});

	it("Escape, or a blank blur, cancels", () => {
		const commit = vi.fn();
		const cancel = vi.fn();
		const { row } = mount(task({ name: "" }), { nameEdit: { commit, cancel } });
		const input = row.querySelector<HTMLInputElement>(".task-row__name-input");
		act(() => {
			input?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		});
		expect(cancel).toHaveBeenCalledTimes(1);

		const blank = mount(task({ id: "task-2", name: "" }), { nameEdit: { commit, cancel } });
		act(() => {
			blank.row.querySelector<HTMLInputElement>(".task-row__name-input")?.blur();
		});
		expect(cancel).toHaveBeenCalledTimes(2);
		expect(commit).not.toHaveBeenCalled();
	});
});

describe("TaskRow — subtask progress badge (9.14.7)", () => {
	it("renders an n/m badge when the task has subtasks", () => {
		const { row } = mount(task(), { subtaskCount: { done: 1, total: 3 } });
		const badge = row.querySelector(".task-row__subtasks");
		expect(badge).not.toBeNull();
		expect(badge?.textContent).toContain("1/3");
		expect((badge as HTMLElement)?.dataset.complete).toBeUndefined();
	});

	it("marks the badge complete when all subtasks are done", () => {
		const { row } = mount(task(), { subtaskCount: { done: 2, total: 2 } });
		expect((row.querySelector(".task-row__subtasks") as HTMLElement)?.dataset.complete).toBe("true");
	});

	it("renders no badge for a leaf task (no subtasks)", () => {
		expect(
			mount(task(), { subtaskCount: { done: 0, total: 0 } }).row.querySelector(".task-row__subtasks"),
		).toBeNull();
		expect(mount(task()).row.querySelector(".task-row__subtasks")).toBeNull();
	});
});

describe("TaskRow — blocked flag (9.14.8)", () => {
	it("renders a Blocked flag when blocked", () => {
		const { row } = mount(task(), { blocked: true });
		expect(row.querySelector(".task-row__blocked")).not.toBeNull();
	});

	it("renders no flag when not blocked", () => {
		expect(mount(task(), { blocked: false }).row.querySelector(".task-row__blocked")).toBeNull();
		expect(mount(task()).row.querySelector(".task-row__blocked")).toBeNull();
	});
});

describe("TaskRow — time chip (9.14.13)", () => {
	it("shows logged / estimate when both set", () => {
		const { row } = mount(task(), { estimateMinutes: 240, loggedMinutes: 60 });
		const chip = row.querySelector(".task-row__time");
		expect(chip?.textContent).toBe("1h / 4h");
		expect((chip as HTMLElement)?.dataset.over).toBeUndefined();
	});

	it("shows just the estimate when nothing logged, and flags over-budget", () => {
		expect(
			mount(task(), { estimateMinutes: 120 }).row.querySelector(".task-row__time")?.textContent,
		).toBe("2h");
		const over = mount(task(), { estimateMinutes: 60, loggedMinutes: 90 }).row.querySelector(
			".task-row__time",
		);
		expect((over as HTMLElement)?.dataset.over).toBe("true");
	});

	it("renders no time chip without an estimate", () => {
		expect(mount(task()).row.querySelector(".task-row__time")).toBeNull();
		expect(mount(task(), { loggedMinutes: 30 }).row.querySelector(".task-row__time")).toBeNull();
	});
});

describe("TaskRow — tag chips (9.14.10)", () => {
	it("renders a chip per tag (by label) and clicking fires onClickTag with the id", () => {
		const onClickTag = vi.fn();
		const { row } = mount(task(), {
			tags: [
				{ id: "t-urgent", label: "Urgent" },
				{ id: "t-later", label: "Later" },
			],
			onClickTag,
		});
		const chips = [...row.querySelectorAll(".task-row__tag")].map((c) => c.textContent);
		expect(chips).toEqual(["Urgent", "Later"]);
		(row.querySelector(".task-row__tag") as HTMLButtonElement).click();
		expect(onClickTag).toHaveBeenCalledWith("t-urgent");
	});

	it("renders no chips without tags", () => {
		expect(mount(task()).row.querySelector(".task-row__tag")).toBeNull();
	});
});

describe("TaskRow — assignee chip (9.14.15)", () => {
	it("renders the resolved assignee name as a display chip", () => {
		const { row } = mount(task({ assigneeId: "person-1" }), { assigneeName: "Mira Chen" });
		const chip = row.querySelector(".task-row__assignee");
		expect(chip?.textContent).toBe("Mira Chen");
		expect(chip?.getAttribute("title")).toContain("Mira Chen");
	});

	it("renders no chip when unassigned", () => {
		expect(mount(task()).row.querySelector(".task-row__assignee")).toBeNull();
	});
});
