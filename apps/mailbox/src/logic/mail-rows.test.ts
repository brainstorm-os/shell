import { describe, expect, it } from "vitest";
import type { MessageView } from "../types/mail-view";
import { MailRowKind, currentRowId, mailRows, threadRowId } from "./mail-rows";
import { groupThreads } from "./mail-view";

function message(id: string, threadKey: string, receivedAt: number): MessageView {
	return {
		id,
		accountRef: "acc-1",
		folderRefs: ["f-1"],
		messageId: `<${id}@example.test>`,
		threadKey,
		from: [{ address: "dana@example.test" }],
		to: [],
		cc: [],
		subject: id,
		receivedAt,
		bodyText: "",
		bodyHtmlSafe: "",
		attachments: [],
		attachmentParts: [],
		flags: [],
		tags: [],
		unread: false,
		flagged: false,
	};
}

const messages = [message("m-3", "t-a", 3), message("m-2", "t-b", 2), message("m-1", "t-a", 1)];
const threads = groupThreads(messages);

describe("mailRows", () => {
	it("is one row per message when conversations are off", () => {
		const rows = mailRows(messages, threads, false);
		expect(rows.map((r) => r.id)).toEqual(["m-3", "m-2", "m-1"]);
		expect(rows.every((r) => r.kind === MailRowKind.Message && !r.nested)).toBe(true);
	});

	it("collapses a conversation into one row whose messages are its nested children", () => {
		const rows = mailRows(messages, threads, true);
		expect(rows.map((r) => r.id)).toEqual([threadRowId("t-a"), "m-2"]);
		const [thread] = rows;
		if (thread?.kind !== MailRowKind.Thread) throw new Error("expected a conversation row");
		expect(thread.children.map((c) => [c.id, c.nested])).toEqual([
			["m-1", true],
			["m-3", true],
		]);
	});

	it("keeps a one-message conversation a plain message row", () => {
		const [solo] = mailRows(
			[messages[1] as MessageView],
			groupThreads([messages[1] as MessageView]),
			true,
		);
		expect(solo?.kind).toBe(MailRowKind.Message);
	});
});

describe("currentRowId", () => {
	const rows = mailRows(messages, threads, true);

	it("marks the conversation while it is closed, the message once it is open", () => {
		expect(currentRowId(rows, "m-1", [])).toBe(threadRowId("t-a"));
		expect(currentRowId(rows, "m-1", [threadRowId("t-a")])).toBe("m-1");
	});

	it("marks a top-level message directly, and nothing without an open message", () => {
		expect(currentRowId(rows, "m-2", [])).toBe("m-2");
		expect(currentRowId(rows, null, [])).toBeNull();
	});
});
