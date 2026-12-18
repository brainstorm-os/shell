// @vitest-environment jsdom
/**
 * The Automations lists on fancy-grid (Grid-3 / Grid-5): rows come from the
 * live snapshot handed in, the trailing ⋯ and a right-click both open the
 * row's actions through the shared anchored menu, and a run expands in place
 * from its Inspect button.
 */

import { WorkflowRunStatus } from "@brainstorm-os/sdk-types";
import { openAnchoredMenu } from "@brainstorm-os/sdk/object-menu";
import { act } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { RunView } from "../logic/run-view";
import type { LoadedReminder } from "../storage/automation-repository";
import { flush, gridCell, gridRows, renderInto } from "../test/render";
import { RemindersView } from "./reminders-view";
import { RunsView } from "./runs-view";

vi.mock("@brainstorm-os/sdk/object-menu", () => ({
	openAnchoredMenu: vi.fn(),
	closeAnchoredMenu: vi.fn(),
}));

// jsdom lays nothing out; give the tables a viewport so the grid's column
// virtualiser draws every column, as it does in a real window.
beforeAll(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(960);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(640);
	vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(960);
	vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(640);
});

afterAll(() => {
	vi.restoreAllMocks();
});

afterEach(() => {
	vi.mocked(openAnchoredMenu).mockClear();
});

const NOW = Date.parse("2026-08-01T12:00:00.000Z");

function reminder(id: string, subject: string, recurrence?: string): LoadedReminder {
	return {
		id,
		def: {
			subject,
			dueAt: "2026-08-02T09:00:00.000Z",
			...(recurrence ? { recurrence } : {}),
		},
	} as LoadedReminder;
}

function run(id: string, name: string): RunView {
	return {
		id,
		workflowId: "wf1",
		workflowName: name,
		status: WorkflowRunStatus.Succeeded,
		triggeredAtMs: NOW - 60_000,
		triggeredBy: "manual:wf1",
		steps: [{ stepId: "s1", kind: "Notify", status: "succeeded", depth: 0 }],
	};
}

async function mountReminders(reminders: LoadedReminder[], onMutate = vi.fn(), onDelete = vi.fn()) {
	const handle = await renderInto(
		<RemindersView
			reminders={reminders}
			now={() => NOW}
			onAdd={() => {}}
			onMutate={onMutate}
			onDelete={onDelete}
		/>,
	);
	await flush();
	return handle;
}

function lastMenu(): {
	point: { x: number; y: number };
	labels: string[];
	select(label: string): void;
} {
	const [point, items] = vi.mocked(openAnchoredMenu).mock.calls.at(-1) ?? [];
	const list = (items ?? []) as Array<{ label: string; onSelect: () => void }>;
	return {
		point: point as { x: number; y: number },
		labels: list.map((item) => item.label),
		select: (label) => list.find((item) => item.label === label)?.onSelect(),
	};
}

describe("reminders table", () => {
	it("draws one row per reminder with its due day, status and repeat badge", async () => {
		const handle = await mountReminders([
			reminder("r1", "Stand-up", "FREQ=DAILY"),
			reminder("r2", "Pay rent"),
		]);
		const rows = gridRows(handle.container);
		expect(rows).toHaveLength(2);
		expect(gridCell(rows[0], "subject")?.textContent).toBe("Stand-up");
		expect(gridCell(rows[0], "due")?.textContent).toBe("Tomorrow");
		expect(gridCell(rows[0], "status")?.textContent).toBe("Upcoming");
		expect(gridCell(rows[0], "recurring")?.textContent).toBe("Recurring");
		expect(gridCell(rows[1], "recurring")?.textContent).toBe("");
		expect(handle.container.querySelector('[role="columnheader"][data-key="due"]')?.textContent).toBe(
			"Due",
		);
		await handle.unmount();
	});

	it("the trailing ⋯ opens the row actions; Delete reaches the handler", async () => {
		const onDelete = vi.fn();
		const handle = await mountReminders([reminder("r1", "Stand-up")], vi.fn(), onDelete);
		const more = handle.container.querySelector<HTMLButtonElement>(".au-row__more");
		expect(more?.getAttribute("aria-label")).toBe("Reminder actions");
		await act(async () => {
			more?.click();
		});
		const menu = lastMenu();
		expect(menu.labels).toEqual(["Done", "Snooze 1h", "Delete"]);
		menu.select("Delete");
		expect(onDelete).toHaveBeenCalledWith("r1");
		await handle.unmount();
	});

	it("right-click opens the same actions at the cursor instead of the browser menu", async () => {
		const onMutate = vi.fn();
		const handle = await mountReminders([reminder("r1", "Stand-up")], onMutate);
		const cell = gridCell(gridRows(handle.container)[0], "subject");
		const event = new MouseEvent("contextmenu", {
			bubbles: true,
			cancelable: true,
			clientX: 40,
			clientY: 60,
		});
		await act(async () => {
			cell?.dispatchEvent(event);
		});
		expect(event.defaultPrevented).toBe(true);
		const menu = lastMenu();
		expect(menu.point).toEqual({ x: 40, y: 60 });
		expect(menu.labels).toEqual(["Done", "Snooze 1h", "Delete"]);
		menu.select("Done");
		expect(onMutate).toHaveBeenCalledWith("r1", expect.objectContaining({ subject: "Stand-up" }));
		await handle.unmount();
	});

	it("a reminder arriving in a new snapshot shows without a remount", async () => {
		const handle = await mountReminders([reminder("r1", "Stand-up")]);
		await handle.rerender(
			<RemindersView
				reminders={[reminder("r1", "Stand-up"), reminder("r2", "Pay rent")]}
				now={() => NOW}
				onAdd={() => {}}
				onMutate={() => {}}
				onDelete={() => {}}
			/>,
		);
		await flush();
		expect(gridRows(handle.container).map((row) => gridCell(row, "subject")?.textContent)).toEqual([
			"Stand-up",
			"Pay rent",
		]);
		await handle.unmount();
	});
});

describe("runs table", () => {
	it("Inspect opens the run in place and Collapse closes it", async () => {
		const handle = await renderInto(
			<RunsView runs={[run("run1", "Weekly digest")]} now={() => NOW} />,
		);
		await flush();
		const inspect = (): HTMLButtonElement | null =>
			handle.container.querySelector<HTMLButtonElement>(".bs-btn--ghost[aria-expanded]");
		expect(inspect()?.textContent).toBe("Inspect");
		expect(inspect()?.getAttribute("aria-expanded")).toBe("false");
		expect(handle.container.querySelector(".au-steps")).toBeNull();

		await act(async () => {
			inspect()?.click();
		});
		await flush();
		expect(inspect()?.textContent).toBe("Collapse");
		expect(inspect()?.getAttribute("aria-expanded")).toBe("true");
		expect(gridRows(handle.container)[0]?.getAttribute("aria-expanded")).toBe("true");
		expect(handle.container.querySelector(".au-steps .au-step__kind")?.textContent).toBe("Notify");

		await act(async () => {
			inspect()?.click();
		});
		await flush();
		expect(inspect()?.getAttribute("aria-expanded")).toBe("false");
		expect(handle.container.querySelector(".au-steps")).toBeNull();
		await handle.unmount();
	});

	it("lists runs with their status and trigger time", async () => {
		const handle = await renderInto(
			<RunsView runs={[run("run1", "Weekly digest"), run("run2", "Inbox sweep")]} now={() => NOW} />,
		);
		await flush();
		const rows = gridRows(handle.container);
		expect(rows.map((row) => gridCell(row, "workflowName")?.textContent)).toEqual([
			"Weekly digest",
			"Inbox sweep",
		]);
		expect(gridCell(rows[0], "status")?.textContent).toBe("Succeeded");
		expect(gridCell(rows[0], "triggeredAtMs")?.textContent).toMatch(/^Today /);
		await handle.unmount();
	});
});
