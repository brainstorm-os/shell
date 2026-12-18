/**
 * A compiled surface as the fancy-grid list sees it: one flat record list in
 * the compiler's order, and the compiler's sections as the options of one
 * multi-select property the view groups by. Its natural group order is the
 * option order, so the sections keep the compiler's order; a task under
 * several tag sections carries each of them.
 */

import type { MultiSelectProperty, SelectOption } from "@brainstorm-os/sdk/fancy-grid";
import { PropertyKind } from "@brainstorm-os/sdk/fancy-grid";
import { t } from "../../i18n/t";
import type { CompiledSection, CompiledSurface } from "../../logic/compile-surface";
import { dateKey } from "../../logic/date-buckets";
import { TaskSurface } from "../../types/surface";
import type { Task } from "../../types/task";
import { formatGroupDateLabel } from "../format-date";

export const SECTION_PROPERTY_KEY = "section";
export const NAME_PROPERTY_KEY = "name";

const OVERDUE_SECTION_KEY = "today.overdue";

export type ListModel = {
	records: Task[];
	sections: SelectOption[];
	sectionsOf: ReadonlyMap<string, string[]>;
	/** The day a date-grouped section stands for, per task in it. */
	sectionDayOf: ReadonlyMap<string, string>;
	/** Inbox and Project are one section whose heading repeats the title. */
	grouped: boolean;
};

export function listModel(surface: CompiledSurface, now: number): ListModel {
	const records: Task[] = [];
	const seen = new Set<string>();
	const sectionsOf = new Map<string, string[]>();
	const sectionDayOf = new Map<string, string>();
	const sections: SelectOption[] = [];
	for (const section of surface.sections) {
		sections.push({
			id: section.key,
			name: sectionHeading(section, now),
			...(section.key === OVERDUE_SECTION_KEY ? { color: "red" } : {}),
		});
		const day = sectionDay(section, surface.surface, now);
		for (const task of section.tasks) {
			sectionsOf.set(task.id, [...(sectionsOf.get(task.id) ?? []), section.key]);
			if (day !== undefined) sectionDayOf.set(task.id, day);
			if (seen.has(task.id)) continue;
			seen.add(task.id);
			records.push(task);
		}
	}
	const grouped = surface.surface !== TaskSurface.Inbox && surface.surface !== TaskSurface.Project;
	return { records, sections, sectionsOf, sectionDayOf, grouped };
}

/** A flat list (search results): no sections. */
export function flatListModel(tasks: readonly Task[]): ListModel {
	return {
		records: [...tasks],
		sections: [],
		sectionsOf: new Map(),
		sectionDayOf: new Map(),
		grouped: false,
	};
}

export function sectionProperty(model: ListModel): MultiSelectProperty<Task> {
	return {
		key: SECTION_PROPERTY_KEY,
		kind: PropertyKind.MultiSelect,
		name: t("tasks.grid.section"),
		defaultHidden: true,
		readonly: true,
		options: model.sections,
		getValue: (task) => model.sectionsOf.get(task.id) ?? [],
	};
}

export function sectionHeading(section: CompiledSection, now: number): string {
	if (section.title !== undefined) return section.title;
	if (section.titleKey === "tasks.section.date") {
		const raw = section.titleParams?.date;
		if (typeof raw === "string") {
			const [y, m, d] = raw.split("-").map(Number);
			if (y && m && d) return formatGroupDateLabel(new Date(y, m - 1, d).getTime(), now);
		}
	}
	return t(section.titleKey, section.titleParams ?? {});
}

/** The `YYYY-MM-DD` a date-grouped section stands for: Upcoming's day
 *  sections and Today's "today". Assignee / axis sections keep their rows'
 *  dates — the chronology is what a per-person reading needs. */
function sectionDay(
	section: CompiledSection,
	surface: TaskSurface,
	now: number,
): string | undefined {
	if (surface === TaskSurface.Upcoming && section.key.startsWith("upcoming.")) {
		const rest = section.key.slice("upcoming.".length);
		return /^\d{4}-\d{2}-\d{2}$/.test(rest) ? rest : undefined;
	}
	if (surface === TaskSurface.Today && section.key === "today.today") return dateKey(now);
	return undefined;
}
