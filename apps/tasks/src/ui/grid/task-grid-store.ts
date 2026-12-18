/**
 * The fancy-grid Store source behind every Tasks view. Its base records come
 * from React (the view's compiled list, itself derived from the ONE shared
 * reactivity stack, `useLiveEntities`); it never subscribes to the vault.
 *
 * A write reaches the vault a beat after the grid asks for it (the repo save,
 * then the coalesced live re-pull), and the grid's own optimistic overlay
 * only lasts while a write's promise is pending. So the store keeps the
 * result of each local write over the base until the base catches up — a
 * dragged card stays in its new column, a reordered row stays put — and
 * holds the board's drafts (a task that exists only to take a name).
 */

import type { Task } from "../../types/task";

/** How long a local write may wait for the base before it is dropped (a write
 *  the repo refused never comes back). */
export const LOCAL_WRITE_TTL_MS = 5000;

type Clock = () => number;

export type TaskGridStore = {
	getSnapshot(): Task[];
	subscribe(listener: () => void): () => void;
	/** The view's records as React last computed them. */
	setBase(tasks: readonly Task[]): void;
	/** Show these task copies until the base carries them (same id, an
	 *  `updatedAt` at least as new). */
	applyLocal(tasks: readonly Task[]): void;
	/** Show the base in this order until the base agrees with it. */
	applyOrder(ids: readonly string[]): void;
	addDraft(task: Task): void;
	isDraft(id: string): boolean;
	/** Remove a draft and hand it back, if it was one. A `replacement` (the
	 *  named task being saved) takes its place until the base has it. */
	takeDraft(id: string, replacement?: Task): Task | undefined;
	dispose(): void;
};

type Pending<T> = { value: T; at: number };

export function createTaskGridStore(clock: Clock = Date.now): TaskGridStore {
	let base: readonly Task[] = [];
	const local = new Map<string, Pending<Task>>();
	let order: Pending<readonly string[]> | null = null;
	const drafts = new Map<string, Task>();
	const listeners = new Set<() => void>();
	let snapshot: Task[] = [];
	let expiry: ReturnType<typeof setTimeout> | null = null;

	const notify = () => {
		for (const listener of listeners) listener();
	};

	const settle = () => {
		const now = clock();
		const byId = new Map(base.map((task) => [task.id, task]));
		for (const [id, pending] of local) {
			const landed = byId.get(id);
			if (now - pending.at > LOCAL_WRITE_TTL_MS) local.delete(id);
			else if (landed && landed.updatedAt >= pending.value.updatedAt) local.delete(id);
		}
		if (order) {
			const wanted = new Set(order.value);
			const current = base.filter((task) => wanted.has(task.id)).map((task) => task.id);
			const agrees = current.every((id, i) => order?.value[i] === id);
			if (agrees || now - order.at > LOCAL_WRITE_TTL_MS) order = null;
		}
	};

	const rebuild = () => {
		const ids = new Set(base.map((task) => task.id));
		let records = base.map((task) => local.get(task.id)?.value ?? task);
		for (const [id, pending] of local) if (!ids.has(id)) records.push(pending.value);
		if (order) {
			const rank = new Map(order.value.map((id, i) => [id, i] as const));
			const at = (task: Task) => rank.get(task.id) ?? order?.value.length ?? 0;
			records = [...records].sort((a, b) => at(a) - at(b));
		}
		snapshot = drafts.size > 0 ? [...records, ...drafts.values()] : records;
		scheduleExpiry();
	};

	const scheduleExpiry = () => {
		if (expiry !== null) clearTimeout(expiry);
		expiry = null;
		if (local.size === 0 && order === null) return;
		expiry = setTimeout(() => {
			expiry = null;
			settle();
			rebuild();
			notify();
		}, LOCAL_WRITE_TTL_MS + 1);
	};

	const changed = () => {
		rebuild();
		notify();
	};

	return {
		getSnapshot: () => snapshot,
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		setBase(tasks) {
			if (tasks === base) return;
			base = tasks;
			settle();
			changed();
		},
		applyLocal(tasks) {
			const at = clock();
			for (const task of tasks) local.set(task.id, { value: task, at });
			changed();
		},
		applyOrder(ids) {
			order = { value: [...ids], at: clock() };
			changed();
		},
		addDraft(task) {
			drafts.set(task.id, task);
			changed();
		},
		isDraft: (id) => drafts.has(id),
		takeDraft(id, replacement) {
			const draft = drafts.get(id);
			if (!draft) return undefined;
			drafts.delete(id);
			if (replacement) local.set(replacement.id, { value: replacement, at: clock() });
			changed();
			return draft;
		},
		dispose() {
			if (expiry !== null) clearTimeout(expiry);
			expiry = null;
			listeners.clear();
		},
	};
}
