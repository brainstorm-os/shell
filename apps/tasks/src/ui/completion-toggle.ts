/**
 * The three-state completion toggle (9.14.17) and the click-to-rename title —
 * the pieces a task's title row shares between the list row (React,
 * `task-row.tsx`) and the detail route (DOM, `inspector-view.ts`). The
 * glyph / label / `aria-checked` tables live here once so the two renderings
 * cannot drift; the detail's DOM builders sit beside them until that route
 * moves to React.
 */

import { type TranslationKey, t } from "../i18n/t";
import { CompletionState } from "../logic/task-status";
import type { Task } from "../types/task";
import { beginInlineEdit } from "./inline-edit";

/** Done paints a tick, won't do a cross; open paints nothing. */
export const COMPLETION_GLYPH: Partial<Record<CompletionState, string>> = {
	[CompletionState.Done]: "M3.5 8.5 L7 12 L13 5",
	[CompletionState.WontDo]: "M4.5 4.5 L11.5 11.5 M11.5 4.5 L4.5 11.5",
};

/** Names the current state AND what activating does next, so the cycle is
 *  never a guess. */
export const COMPLETION_LABEL_KEY: Record<CompletionState, TranslationKey> = {
	[CompletionState.Open]: "tasks.row.toggle.open",
	[CompletionState.Done]: "tasks.row.toggle.done",
	[CompletionState.WontDo]: "tasks.row.toggle.wontDo",
};

/** ARIA's tri-state checkbox: done is checked, won't do is "mixed" (closed
 *  but not completed), open is unchecked. */
export const COMPLETION_ARIA_CHECKED: Record<CompletionState, "true" | "false" | "mixed"> = {
	[CompletionState.Open]: "false",
	[CompletionState.Done]: "true",
	[CompletionState.WontDo]: "mixed",
};

const SVG_NS = "http://www.w3.org/2000/svg";

export function renderCompletionToggle(
	task: Task,
	state: CompletionState,
	onToggleComplete: (task: Task) => void,
): HTMLButtonElement {
	const toggle = document.createElement("button");
	toggle.type = "button";
	toggle.className = "task-row__toggle";
	toggle.dataset.completion = state;
	toggle.setAttribute("role", "checkbox");
	toggle.setAttribute("aria-checked", COMPLETION_ARIA_CHECKED[state]);
	toggle.setAttribute("aria-label", t(COMPLETION_LABEL_KEY[state], { name: task.name }));
	toggle.addEventListener("click", (event) => {
		event.stopPropagation();
		onToggleComplete(task);
	});

	const tick = document.createElementNS(SVG_NS, "svg");
	tick.setAttribute("viewBox", "0 0 16 16");
	tick.setAttribute("aria-hidden", "true");
	tick.classList.add("task-row__tick");
	const glyph = COMPLETION_GLYPH[state];
	if (glyph) {
		const path = document.createElementNS(SVG_NS, "path");
		path.setAttribute("d", glyph);
		path.setAttribute("fill", "none");
		path.setAttribute("stroke", "currentColor");
		path.setAttribute("stroke-width", "2");
		path.setAttribute("stroke-linecap", "round");
		path.setAttribute("stroke-linejoin", "round");
		tick.appendChild(path);
	}
	toggle.appendChild(tick);
	return toggle;
}

/** The detail title: the page subject, so a single click (or a double click)
 *  swaps in the inline rename `<input>` — Enter / blur commit, Escape cancels. */
export function renderEditableName(
	task: Task,
	onRename: (task: Task, name: string) => void,
): HTMLElement {
	const host = document.createElement("div");
	host.className = "task-row__name";

	const label = document.createElement("button");
	label.type = "button";
	label.className = "task-row__name-label";
	label.setAttribute("aria-label", t("tasks.row.name.editAria"));
	label.textContent = task.name;
	host.appendChild(label);

	const edit = (event: Event): void => {
		event.stopPropagation();
		event.preventDefault();
		beginInlineEdit(label, {
			value: task.name,
			ariaLabel: t("tasks.row.name.editAria"),
			inputClassName: "task-row__name-input",
			onCommit: (next) => onRename(task, next),
		});
	};
	host.addEventListener("dblclick", edit);
	label.addEventListener("click", edit);
	return host;
}
