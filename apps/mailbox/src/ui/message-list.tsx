/** Middle column: the message list for the current selection, with search.
 *  Rows show sender, subject, a text snippet, date, and unread/flag/attachment
 *  affordances. With conversation grouping on, messages sharing a `threadKey`
 *  sit under one conversation row that opens in place (Mailbox-6 threading
 *  UI — `deriveThreadKey` / OQ-MB-3 shipped in Mailbox-1). The rows are a
 *  `@react-fancy-grid/core` list (Grid-5): it owns virtualisation, the
 *  keyboard cursor, the open row and the disclosure; this file draws each
 *  row's content. */

import { CountBadge, CountBadgeTone } from "@brainstorm-os/sdk/count-badge";
import { EmptyState } from "@brainstorm-os/sdk/empty-state";
import {
	openRecordOnEnter,
	useFancyGridLocale,
	useRecordStore,
	withBrainstormGrid,
} from "@brainstorm-os/sdk/fancy-grid";
import { type TFunction, plural } from "@brainstorm-os/sdk/i18n";
import { Icon, IconName } from "@brainstorm-os/sdk/icon";
import type { OpenObjectMenuOptions } from "@brainstorm-os/sdk/object-menu";
import {
	FancyGrid,
	type GridConfig,
	GridMenu,
	PropertyKind,
	RowOpenTrigger,
	SourceKind,
	ViewKind,
	defineGrid,
} from "@react-fancy-grid/core/grid";
import { type ReactElement, useCallback, useMemo, useState } from "react";
import type { MAILBOX_I18N } from "../i18n";
import { useMailboxT } from "../i18n-hooks";
import { messageDateLabel } from "../logic/format";
import { type MailRow, MailRowKind, currentRowId, mailRows } from "../logic/mail-rows";
import { senderLabel } from "../logic/mail-view";
import type { ThreadView } from "../logic/mail-view";
import type { MessageView } from "../types/mail-view";

type Translate = TFunction<typeof MAILBOX_I18N>;

/** A three-line row before the list measures it. */
const ROW_ESTIMATE = 64;

function MessageRowContent({
	message,
	now,
	translate,
}: { message: MessageView; now: number; translate: Translate }): ReactElement {
	const sender = senderLabel(message) || translate("list.noSender");
	const subject = message.subject || translate("list.noSubject");
	return (
		<div className={`mb-row${message.unread ? " is-unread" : ""}`}>
			<span className="mb-row__rail" aria-hidden="true">
				{message.unread ? <span className="mb-row__dot" title={translate("list.unreadDot")} /> : null}
			</span>
			<span className="mb-row__main">
				<span className="mb-row__top">
					<span className="mb-row__sender">{sender}</span>
					<span className="mb-row__date">{messageDateLabel(message.receivedAt, now)}</span>
				</span>
				<span className="mb-row__subject">
					{message.flagged ? (
						<Icon name={IconName.Star} className="mb-row__flag" aria-hidden="true" />
					) : null}
					<span className="mb-row__text">{subject}</span>
				</span>
				<span className="mb-row__snippet">
					<span className="mb-row__text">{message.bodyText.slice(0, 140)}</span>
					{message.attachments.length > 0 ? (
						<Icon
							name={IconName.KindFile}
							className="mb-row__attach"
							aria-label={translate("list.attachment")}
						/>
					) : null}
				</span>
			</span>
		</div>
	);
}

function ThreadRowContent({
	thread,
	now,
	translate,
}: { thread: ThreadView; now: number; translate: Translate }): ReactElement {
	const { latest } = thread;
	const sender = senderLabel(latest) || translate("list.noSender");
	const subject = thread.subject || translate("list.noSubject");
	return (
		<div className={`mb-row mb-row--thread${thread.unreadCount > 0 ? " is-unread" : ""}`}>
			<span className="mb-row__rail" aria-hidden="true">
				{thread.unreadCount > 0 ? (
					<span className="mb-row__dot" title={translate("list.unreadDot")} />
				) : null}
			</span>
			<span className="mb-row__main">
				<span className="mb-row__top">
					<span className="mb-row__sender">{sender}</span>
					<span className="mb-row__date">{messageDateLabel(latest.receivedAt, now)}</span>
				</span>
				<span className="mb-row__subject">
					{thread.flagged ? (
						<Icon name={IconName.Star} className="mb-row__flag" aria-hidden="true" />
					) : null}
					<span className="mb-row__text">{subject}</span>
					<CountBadge count={thread.count} tone={CountBadgeTone.Accent} />
				</span>
				<span className="mb-row__snippet">
					<span className="mb-row__text">
						{plural<typeof MAILBOX_I18N>(
							translate,
							thread.count,
							"list.thread.count.one",
							"list.thread.count.other",
							{
								count: thread.count,
							},
						)}
					</span>
					{thread.hasAttachments ? (
						<Icon
							name={IconName.KindFile}
							className="mb-row__attach"
							aria-label={translate("list.attachment")}
						/>
					) : null}
				</span>
			</span>
		</div>
	);
}

export type MessageListProps = {
	messages: MessageView[];
	threads: ThreadView[];
	threaded: boolean;
	activeId: string | null;
	now: number;
	query: string;
	onQueryChange: (q: string) => void;
	onSelect: (id: string) => void;
	onToggleThreaded: () => void;
	/** The shared object menu for a right-clicked message; `null` for none. */
	messageMenu?: (message: MessageView) => OpenObjectMenuOptions | null;
	/** The last sync errored — the empty state must not promise mail "once it
	 *  syncs" while the sync itself is broken. */
	syncFailed?: boolean;
	/** Server-side "load older" (Mailbox-12). Absent ⇒ demo mode / no
	 *  accounts — there is nothing older to fetch. */
	onLoadOlder?: () => void;
	loadingOlder?: boolean;
	/** Every folder's older-walk is exhausted — nothing more on the server. */
	olderExhausted?: boolean;
};

export function MessageList({
	messages,
	threads,
	threaded,
	activeId,
	now,
	query,
	onQueryChange,
	onSelect,
	onToggleThreaded,
	messageMenu,
	syncFailed,
	onLoadOlder,
	loadingOlder,
	olderExhausted,
}: MessageListProps): ReactElement {
	const translate = useMailboxT();
	const gridLocale = useFancyGridLocale();
	const rows = useMemo(() => mailRows(messages, threads, threaded), [messages, threads, threaded]);
	const store = useRecordStore(rows);
	const [expanded, setExpanded] = useState<readonly string[]>([]);
	const current = currentRowId(rows, activeId, expanded);
	const empty = rows.length === 0;

	const emptyState = useMemo(
		() => (
			// Hero tone (the default), NOT Compact: this empty sits beside the
			// reading pane's empty in the SAME window, and the two faces read as
			// two different designs — a bare small glyph next to a large tinted
			// icon tile (329 audit). Compact is for a narrow nav panel; the
			// message list is a primary full-height content column.
			<div className="mb-list__empty-row">
				{query.trim().length > 0 ? (
					<EmptyState icon={IconName.Search} title={translate("list.noResults", { query })} />
				) : (
					<EmptyState
						icon={syncFailed ? IconName.Warning : IconName.Inbox}
						title={translate("list.empty.title")}
						hint={syncFailed ? translate("list.empty.errorBlurb") : translate("list.empty.blurb")}
					/>
				)}
			</div>
		),
		[query, syncFailed, translate],
	);

	const resolveMenu = useCallback(
		(records: MailRow[]): OpenObjectMenuOptions | null => {
			const [row] = records;
			if (!messageMenu || records.length !== 1 || row?.kind !== MailRowKind.Message) return null;
			return messageMenu(row.message);
		},
		[messageMenu],
	);

	const config = useMemo<GridConfig<MailRow>>(
		() =>
			withBrainstormGrid(
				defineGrid<MailRow>({
					id: "mailbox-messages",
					properties: [
						{
							key: "subject",
							kind: PropertyKind.Text,
							name: translate("list.aria"),
							primary: true,
							getValue: (row) =>
								row.kind === MailRowKind.Thread ? row.thread.subject : row.message.subject,
						},
					],
					source: { kind: SourceKind.Store, getId: (row) => row.id, ...store },
					currentRecordId: current,
					views: {
						initial: [{ id: "messages", name: translate("list.aria"), kind: ViewKind.List }],
						list: {
							estimateHeight: () => ROW_ESTIMATE,
							render: (row) =>
								row.kind === MailRowKind.Thread ? (
									<ThreadRowContent thread={row.thread} now={now} translate={translate} />
								) : (
									<MessageRowContent message={row.message} now={now} translate={translate} />
								),
						},
						expansion: {
							getChildren: (row) => (row.kind === MailRowKind.Thread ? row.children : []),
						},
					},
					features: {
						rowOpen: { trigger: RowOpenTrigger.RowClick },
						views: false,
						search: false,
						filtering: false,
						sorting: false,
						grouping: false,
						editing: false,
						rowSelection: false,
						rangeSelection: false,
						rowReorder: false,
						clipboard: false,
						externalDrag: false,
					},
					chrome: {
						toolbar: false,
						filterBar: false,
						selectionBar: false,
						emptyState,
						rowClassName: (row) =>
							row.kind === MailRowKind.Message && row.nested ? "mb-grid-row--nested" : undefined,
					},
					menus: { [GridMenu.RowContext]: false },
					keyboard: { onKeyDown: openRecordOnEnter<MailRow>() },
					locale: {
						expandRow: translate("list.thread.expand"),
						collapseRow: translate("list.thread.collapse"),
					},
					lifecycle: {
						// A message becomes current on a click or as the cursor moves onto
						// it; a conversation row only opens and closes in place.
						onCurrentRecordChange: (id, ctx) => {
							const row = id === null ? undefined : ctx.getRecord(id);
							if (row?.kind === MailRowKind.Message) onSelect(row.id);
						},
						onRecordOpen: (row, ctx) => {
							if (row.kind !== MailRowKind.Thread) return;
							const open = ctx.view.expanded ?? [];
							ctx.updateView({
								expanded: open.includes(row.id) ? open.filter((id) => id !== row.id) : [...open, row.id],
							});
						},
						onViewChange: (view) => setExpanded(view.expanded ?? []),
					},
				}),
				{ locale: gridLocale, recordMenu: resolveMenu },
			),
		[store, current, now, translate, emptyState, gridLocale, resolveMenu, onSelect],
	);

	return (
		<div className="mb-list">
			<div className="mb-list__search">
				<label className="mb-list__search-field bs-input bs-input--sm">
					<Icon name={IconName.Search} className="mb-list__search-icon" aria-hidden="true" />
					<input
						type="search"
						className="mb-list__search-input bs-input__control"
						placeholder={translate("list.search.placeholder")}
						aria-label={translate("list.search.aria")}
						value={query}
						onChange={(e) => onQueryChange(e.target.value)}
					/>
				</label>
				<button
					type="button"
					className={`mb-list__thread-toggle${threaded ? " is-on" : ""}`}
					aria-pressed={threaded}
					aria-label={
						threaded ? translate("list.thread.toggle.off") : translate("list.thread.toggle.on")
					}
					data-bs-tooltip={
						threaded ? translate("list.thread.toggle.off") : translate("list.thread.toggle.on")
					}
					onClick={onToggleThreaded}
				>
					<Icon name={IconName.Inbox} aria-hidden="true" />
				</button>
			</div>
			<div className="mb-list__items">
				<FancyGrid config={config} />
			</div>
			{!empty && onLoadOlder !== undefined ? (
				<div className="mb-list__footer">
					{olderExhausted ? (
						<span className="mb-list__footer-done">{translate("list.older.done")}</span>
					) : (
						<button
							type="button"
							className="bs-btn bs-btn--sm bs-btn--secondary"
							onClick={onLoadOlder}
							disabled={loadingOlder === true}
						>
							{loadingOlder === true ? translate("list.older.loading") : translate("list.older.load")}
						</button>
					)}
				</div>
			) : null}
		</div>
	);
}
