// @vitest-environment happy-dom
import { stubGridLayout } from "@brainstorm-os/sdk/fancy-grid/testing";
import { BrainstormMenuProvider } from "@brainstorm-os/sdk/menus";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { groupThreads } from "../logic/mail-view";
import type { MessageView } from "../types/mail-view";
import { MessageList, type MessageListProps } from "./message-list";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let restoreLayout: () => void;
beforeAll(() => {
	restoreLayout = stubGridLayout();
});
afterAll(() => restoreLayout());

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
	root = createRoot(host);
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
});

function message(id: string, threadKey: string, subject: string, receivedAt = 1): MessageView {
	return {
		id,
		accountRef: "acc-1",
		folderRefs: ["f-1"],
		messageId: `<${id}@example.test>`,
		threadKey,
		from: [{ address: "dana@example.test" }],
		to: [],
		cc: [],
		subject,
		receivedAt: 1_700_000_000_000 + receivedAt,
		bodyText: "body",
		bodyHtmlSafe: "",
		attachments: [],
		attachmentParts: [],
		flags: [],
		tags: [],
		unread: false,
		flagged: false,
	};
}

function props(
	messages: MessageView[],
	overrides: Partial<MessageListProps> = {},
): MessageListProps {
	return {
		messages,
		threads: groupThreads(messages),
		threaded: true,
		activeId: null,
		now: 1_700_000_000_000,
		query: "",
		onQueryChange: () => {},
		onSelect: () => {},
		onToggleThreaded: () => {},
		...overrides,
	};
}

async function renderList(p: MessageListProps): Promise<void> {
	await act(async () => {
		root.render(
			<BrainstormMenuProvider>
				<MessageList {...p} />
			</BrainstormMenuProvider>,
		);
	});
}

function rowFor(id: string): HTMLElement | null {
	return (
		[...host.querySelectorAll<HTMLElement>(".fg-list-row")].find(
			(row) => row.querySelector(".mb-row__text")?.textContent === id,
		) ?? null
	);
}

async function click(el: Element | null): Promise<void> {
	await act(async () => {
		el?.querySelector(".mb-row__sender")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
}

const conversation = [message("m-2", "t-1", "re: topic", 2), message("m-1", "t-1", "topic", 1)];

describe("MessageList rows", () => {
	it("draws one three-line row per message in a labelled list", async () => {
		await renderList(props([message("m-1", "t-1", "hello")], { threaded: false }));
		const grid = host.querySelector(".fg-list");
		expect(grid?.getAttribute("aria-label")).toBe("Messages");
		const row = host.querySelector(".fg-list-row .mb-row");
		expect(row?.querySelector(".mb-row__sender")?.textContent).toBe("dana@example.test");
		expect(row?.querySelector(".mb-row__subject")?.textContent).toBe("hello");
		expect(row?.querySelector(".mb-row__snippet")?.textContent).toBe("body");
	});

	it("marks unread and flagged messages", async () => {
		const unread = { ...message("m-1", "t-1", "hello"), unread: true, flagged: true };
		await renderList(props([unread], { threaded: false }));
		expect(host.querySelector(".mb-row.is-unread .mb-row__dot")?.getAttribute("title")).toBe(
			"Unread",
		);
		expect(host.querySelector(".mb-row__flag")).not.toBeNull();
	});

	it("opens a single-message thread on the FIRST click — no expand step", async () => {
		const onSelect = vi.fn();
		await renderList(props([message("m-1", "t-1", "solo")], { onSelect }));
		expect(host.querySelector(".fg-disclosure")).toBeNull();
		await click(rowFor("solo"));
		expect(onSelect).toHaveBeenCalledWith("m-1");
	});

	it("opens a real conversation in place on click, and its messages open the reader", async () => {
		const onSelect = vi.fn();
		await renderList(props(conversation, { onSelect }));
		const disclosure = host.querySelector(".fg-disclosure");
		expect(disclosure?.getAttribute("aria-expanded")).toBe("false");
		expect(disclosure?.getAttribute("aria-label")).toBe("Expand conversation");
		expect(host.querySelector(".mb-row--thread .bs-count-badge")?.textContent).toBe("2");

		await click(host.querySelector(".fg-list-row"));
		expect(onSelect).not.toHaveBeenCalled();
		const nested = host.querySelectorAll(".mb-grid-row--nested");
		expect(nested.length).toBe(2);
		expect(host.querySelector(".fg-disclosure")?.getAttribute("aria-label")).toBe(
			"Collapse conversation",
		);

		await click(rowFor("re: topic"));
		expect(onSelect).toHaveBeenCalledWith("m-2");
	});

	it("marks the open message's row current, or its conversation's while closed", async () => {
		await renderList(props(conversation, { activeId: "m-1" }));
		const current = host.querySelector('.fg-list-row[aria-current="true"]');
		expect(current?.querySelector(".mb-row--thread")).not.toBeNull();

		await renderList(props(conversation, { activeId: "m-1", threaded: false }));
		expect(host.querySelector('.fg-list-row[aria-current="true"]')).toBe(rowFor("topic"));
	});

	it("opens the right-clicked message's shared object menu", async () => {
		const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
		const messageMenu = vi.fn(() => ({ target: { entityId: "m-1" }, runtime: null }));
		await renderList(props([message("m-1", "t-1", "hello")], { messageMenu }));
		const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
		await act(async () => {
			rowFor("hello")?.querySelector(".mb-row__sender")?.dispatchEvent(event);
		});
		expect(messageMenu).toHaveBeenCalledWith(expect.objectContaining({ id: "m-1" }));
		expect(event.defaultPrevented).toBe(true);
		quiet.mockRestore();
	});
});

describe("MessageList paging footer (Mailbox-12)", () => {
	it("pulls older mail from the server", async () => {
		const onLoadOlder = vi.fn();
		await renderList(props([message("m-1", "t-1", "only")], { onLoadOlder }));
		const load = host.querySelector<HTMLButtonElement>(".mb-list__footer button");
		expect(load?.textContent).toBe("Load older mail");
		act(() => load?.click());
		expect(onLoadOlder).toHaveBeenCalledTimes(1);
	});

	it("shows the exhausted note instead of the button once every folder is done", async () => {
		await renderList(
			props([message("m-1", "t-1", "only")], { onLoadOlder: () => {}, olderExhausted: true }),
		);
		expect(host.querySelector(".mb-list__footer button")).toBeNull();
		expect(host.querySelector(".mb-list__footer-done")?.textContent).toBe("All mail loaded");
	});

	it("offers nothing without a server to ask", async () => {
		await renderList(props([message("m-1", "t-1", "only")]));
		expect(host.querySelector(".mb-list__footer")).toBeNull();
	});
});

/**
 * F-491 — the list's empty and the reading pane's empty sit side by side in
 * one window; the list used `Compact` (small dim glyph) while the reading
 * pane used the default `Hero` (large tinted tile), so the two read as two
 * different designs. Compact stays for narrow nav panels (Agent's session
 * sidebar, Whiteboard's layers), not for a primary content column.
 */
describe("MessageList empty state", () => {
	it("uses the same Hero face as the reading pane's empty", async () => {
		await renderList(props([]));
		const empty = host.querySelector(".mb-list__empty-row .bs-empty-state");
		expect(empty).not.toBeNull();
		expect(empty?.classList.contains("bs-empty-state--hero")).toBe(true);
		expect(empty?.classList.contains("bs-empty-state--compact")).toBe(false);
	});

	it("says what was searched for when a search finds nothing", async () => {
		await renderList(props([], { query: "zebra" }));
		expect(host.querySelector(".mb-list__empty-row")?.textContent).toContain("zebra");
	});

	it("does not promise mail once it syncs while the sync is failing", async () => {
		await renderList(props([], { syncFailed: true }));
		expect(host.querySelector(".mb-list__empty-row")?.textContent).toContain("The last sync failed");
	});
});
