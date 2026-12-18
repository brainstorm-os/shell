/**
 * A compiled surface as the fancy-grid list sees it: one record per task in
 * the compiler's order, the sections as the options of the grouping property,
 * and the day a date section stands for (so its rows drop the repeated chip).
 */

import { PropertyKind } from "@brainstorm-os/sdk/fancy-grid";
import { describe, expect, it } from "vitest";
import { compileSurface } from "../../logic/compile-surface";
import { TaskSurface, UpcomingGrouping } from "../../types/surface";
import { Priority, type Task } from "../../types/task";
import { SECTION_PROPERTY_KEY, flatListModel, listModel, sectionProperty } from "./list-model";

const NOW = new Date(2026, 5, 20, 10, 0, 0, 0).getTime();
const DAY = 86_400_000;

function task(id: string, overrides: Partial<Task> = {}): Task {
	return {
		id,
		name: id,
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

describe("listModel", () => {
	it("Today: an Overdue and a Today section, in order, today's rows keyed to today", () => {
		const tasks = [task("late", { scheduledAt: NOW - 2 * DAY }), task("now", { scheduledAt: NOW })];
		const model = listModel(compileSurface(tasks, TaskSurface.Today, { now: NOW }), NOW);
		expect(model.grouped).toBe(true);
		expect(model.sections.map((s) => s.id)).toEqual(["today.overdue", "today.today"]);
		expect(model.sections[0]?.color).toBe("red");
		expect(model.records.map((t) => t.id)).toEqual(["late", "now"]);
		expect(model.sectionsOf.get("late")).toEqual(["today.overdue"]);
		expect(model.sectionDayOf.get("now")).toBe("2026-06-20");
		expect(model.sectionDayOf.has("late")).toBe(false);
	});

	it("Upcoming by date: a section per day, named for the day", () => {
		const tasks = [
			task("a", { scheduledAt: NOW + 2 * DAY }),
			task("b", { scheduledAt: NOW + 3 * DAY }),
		];
		const model = listModel(compileSurface(tasks, TaskSurface.Upcoming, { now: NOW }), NOW);
		expect(model.sections).toHaveLength(2);
		expect(model.sectionDayOf.get("a")).toBe("2026-06-22");
		expect(model.sections.every((s) => s.name.length > 0)).toBe(true);
	});

	it("Upcoming by tags: a task under two tags is one record in both groups", () => {
		const tasks = [task("t", { scheduledAt: NOW + DAY, tags: ["x", "y"] })];
		const model = listModel(
			compileSurface(tasks, TaskSurface.Upcoming, {
				now: NOW,
				upcomingGrouping: UpcomingGrouping.Tags,
			}),
			NOW,
		);
		expect(model.records.map((r) => r.id)).toEqual(["t"]);
		expect(model.sectionsOf.get("t")).toHaveLength(2);
		expect(model.sectionDayOf.has("t")).toBe(false);
	});

	it("Inbox is one ungrouped list", () => {
		const model = listModel(compileSurface([task("a")], TaskSurface.Inbox, { now: NOW }), NOW);
		expect(model.grouped).toBe(false);
		expect(model.records.map((t) => t.id)).toEqual(["a"]);
	});

	it("search results are a flat list", () => {
		const model = flatListModel([task("b"), task("a")]);
		expect(model.grouped).toBe(false);
		expect(model.records.map((t) => t.id)).toEqual(["b", "a"]);
		expect(model.sections).toEqual([]);
	});
});

describe("sectionProperty", () => {
	it("is a read-only multi-select over the sections, hidden as a field but offered for grouping", () => {
		const model = listModel(
			compileSurface([task("now", { scheduledAt: NOW })], TaskSurface.Today, { now: NOW }),
			NOW,
		);
		const prop = sectionProperty(model);
		expect(prop.key).toBe(SECTION_PROPERTY_KEY);
		expect(prop.kind).toBe(PropertyKind.MultiSelect);
		expect(prop.readonly).toBe(true);
		expect(prop.hidden).toBeUndefined();
		expect(prop.defaultHidden).toBe(true);
		expect(prop.getValue?.(task("now"))).toEqual(["today.today"]);
		expect(prop.getValue?.(task("other"))).toEqual([]);
	});
});
