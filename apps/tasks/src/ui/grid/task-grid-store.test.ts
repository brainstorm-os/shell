/**
 * The Store source behind the Tasks views: it shows the base React computed,
 * keeps the result of a local write over it until the base carries the write
 * (or the write times out), and holds the board's drafts.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { Priority, type Task } from "../../types/task";
import { LOCAL_WRITE_TTL_MS, createTaskGridStore } from "./task-grid-store";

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

const ids = (tasks: readonly Task[]) => tasks.map((t) => t.id);

afterEach(() => {
	vi.useRealTimers();
});

describe("createTaskGridStore", () => {
	it("hands out the base and tells subscribers when it changes", () => {
		const store = createTaskGridStore();
		const listener = vi.fn();
		const off = store.subscribe(listener);
		const base = [task("a"), task("b")];
		store.setBase(base);
		expect(ids(store.getSnapshot())).toEqual(["a", "b"]);
		expect(listener).toHaveBeenCalledTimes(1);
		store.setBase(base);
		expect(listener).toHaveBeenCalledTimes(1);
		off();
		store.setBase([task("c")]);
		expect(listener).toHaveBeenCalledTimes(1);
	});

	it("keeps a local write over the base until the base carries it", () => {
		let now = 1000;
		const store = createTaskGridStore(() => now);
		store.setBase([task("a", { statusKey: "todo", updatedAt: 1 })]);
		store.applyLocal([task("a", { statusKey: "done", updatedAt: 2 })]);
		expect(store.getSnapshot()[0]?.statusKey).toBe("done");

		now += 10;
		store.setBase([task("a", { statusKey: "todo", updatedAt: 1 })]);
		expect(store.getSnapshot()[0]?.statusKey).toBe("done");

		store.setBase([task("a", { statusKey: "done", updatedAt: 2 })]);
		store.setBase([task("a", { statusKey: "in-progress", updatedAt: 3 })]);
		expect(store.getSnapshot()[0]?.statusKey).toBe("in-progress");
	});

	it("drops a local write the base never carries once it times out", () => {
		vi.useFakeTimers();
		const store = createTaskGridStore();
		store.setBase([task("a", { statusKey: "todo", updatedAt: 1 })]);
		store.applyLocal([task("a", { statusKey: "done", updatedAt: 2 })]);
		const listener = vi.fn();
		store.subscribe(listener);
		vi.advanceTimersByTime(LOCAL_WRITE_TTL_MS + 5);
		expect(store.getSnapshot()[0]?.statusKey).toBe("todo");
		expect(listener).toHaveBeenCalled();
		store.dispose();
	});

	it("shows a local order until the base agrees with it", () => {
		const store = createTaskGridStore();
		store.setBase([task("a"), task("b"), task("c")]);
		store.applyOrder(["c", "a", "b"]);
		expect(ids(store.getSnapshot())).toEqual(["c", "a", "b"]);
		store.setBase([task("a"), task("b"), task("c")]);
		expect(ids(store.getSnapshot())).toEqual(["c", "a", "b"]);
		store.setBase([task("c"), task("a"), task("b")]);
		store.setBase([task("a"), task("c"), task("b")]);
		expect(ids(store.getSnapshot())).toEqual(["a", "c", "b"]);
	});

	it("holds drafts after the records until they are taken back", () => {
		const store = createTaskGridStore();
		store.setBase([task("a")]);
		store.addDraft(task("draft", { name: "" }));
		expect(ids(store.getSnapshot())).toEqual(["a", "draft"]);
		expect(store.isDraft("draft")).toBe(true);
		expect(store.takeDraft("missing")).toBeUndefined();
		expect(store.takeDraft("draft")?.id).toBe("draft");
		expect(store.isDraft("draft")).toBe(false);
		expect(ids(store.getSnapshot())).toEqual(["a"]);
	});

	it("a named draft stays on screen as the saved task until the base has it", () => {
		const store = createTaskGridStore();
		store.setBase([task("a")]);
		store.addDraft(task("n", { name: "" }));
		store.takeDraft("n", task("n", { name: "Named", updatedAt: 5 }));
		expect(store.getSnapshot().map((t) => t.name)).toEqual(["a", "Named"]);
		store.setBase([task("a"), task("n", { name: "Named", updatedAt: 5 })]);
		expect(ids(store.getSnapshot())).toEqual(["a", "n"]);
	});
});
