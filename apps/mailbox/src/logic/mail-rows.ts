/**
 * The message list's records: one per message, or, with conversation
 * grouping on, one per conversation whose messages open beneath it. A
 * one-message conversation is just its message, so it opens on the first
 * click instead of expanding into a lone child (owner report 2026-07-18).
 */

import type { MessageView } from "../types/mail-view";
import type { ThreadView } from "./mail-view";

export enum MailRowKind {
	Message = "message",
	Thread = "thread",
}

export type MessageRow = {
	kind: MailRowKind.Message;
	id: string;
	message: MessageView;
	/** Drawn under its conversation's row. */
	nested: boolean;
};

export type ThreadRow = {
	kind: MailRowKind.Thread;
	id: string;
	thread: ThreadView;
	/** Oldest first, so an open conversation reads top to bottom. */
	children: MessageRow[];
};

export type MailRow = MessageRow | ThreadRow;

/** Conversation rows are keyed apart from message rows: a message id never
 *  collides with a thread key that happens to equal it. */
export function threadRowId(threadKey: string): string {
	return `thread:${threadKey}`;
}

function messageRow(message: MessageView, nested: boolean): MessageRow {
	return { kind: MailRowKind.Message, id: message.id, message, nested };
}

export function mailRows(
	messages: readonly MessageView[],
	threads: readonly ThreadView[],
	threaded: boolean,
): MailRow[] {
	if (!threaded) return messages.map((message) => messageRow(message, false));
	return threads.map((thread) =>
		thread.count === 1
			? messageRow(thread.latest, false)
			: {
					kind: MailRowKind.Thread,
					id: threadRowId(thread.threadKey),
					thread,
					children: thread.messages.map((message) => messageRow(message, true)),
				},
	);
}

/**
 * The row to mark as open beside the list: the open message's own row, or
 * its conversation's while that conversation is closed.
 */
export function currentRowId(
	rows: readonly MailRow[],
	activeId: string | null,
	expanded: readonly string[],
): string | null {
	if (activeId === null) return null;
	for (const row of rows) {
		if (row.kind !== MailRowKind.Thread) continue;
		if (!row.children.some((child) => child.id === activeId)) continue;
		return expanded.includes(row.id) ? activeId : row.id;
	}
	return activeId;
}
