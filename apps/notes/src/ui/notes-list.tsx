/**
 * NotesList — right-sidebar list of notes, sorted by `updatedAt`
 * (most-recently edited first). Editing the body, renaming the title, or
 * picking an icon bumps `updatedAt` via `useNotes.update`, so the order
 * tracks user activity without a separate "last opened" channel. Merely
 * opening a note does not bump `updatedAt`, so it doesn't reorder; the
 * note floats to the top only once it's actually edited.
 *
 * In the default (recency) view, rows are grouped under date-section
 * headers — Today / Yesterday / Previous 7 days / Previous 30 days /
 * by-month — via the shared `@brainstorm-os/sdk/date-buckets` bucketer
 * (identical sections in every such list), so a row no longer carries a
 * per-row "edited 4m ago" caption. The inline-search view stays flat in
 * relevance order (date sections would fight the ranking).
 *
 * The list is the shared `<SidebarGrid>` (Grid-5): it virtualises the rows,
 * keeps the open note marked and in view, moves it with the arrow keys, and
 * carries the shared cross-app object menu on every row (right-click + the
 * ⋯ overflow): Open / Pin·Unpin / Delete, identical to the menu on the open
 * note's title and to every other app — built once in
 * `noteObjectMenuContext`.
 */

import { clipPlainText, extractPlainText } from "@brainstorm-os/editor";
import { NavigationMode, navModeFromEvent } from "@brainstorm-os/sdk";
import { groupByDateBucket } from "@brainstorm-os/sdk/date-buckets";
import { setEntityDragData } from "@brainstorm-os/sdk/entity-drag";
import { SidebarGrid, type SidebarGridSection } from "@brainstorm-os/sdk/fancy-grid";
import "@brainstorm-os/sdk/fancy-grid/sidebar-grid.css";
import { IconName } from "@brainstorm-os/sdk/icon";
import type { OpenObjectMenuOptions } from "@brainstorm-os/sdk/object-menu";
import { type MouseEvent as ReactMouseEvent, useCallback, useMemo, useRef } from "react";
import { t } from "../i18n/t";
import { NOTE_TYPE } from "../store/entities-repository";
import type { StoredNote } from "../store/note";
import type { NotesBrainstorm } from "../store/runtime";
import { EntityIcon } from "./entity-icon";
import type { NoteToolSeams } from "./note-tools";
import { noteObjectMenuContext } from "./object-menu-context";

/** Titles are single-line (nowrap + ellipsis), so every note row is the
 *  same height. */
const ROW_HEIGHT = 36;

const noteId = (note: StoredNote): string => note.id;

export type NotesListProps = {
	notes: Map<string, StoredNote>;
	selectedId: string | null;
	/** Open a note. `mode` carries the click modifier (Cmd/Ctrl → new tab,
	 *  Shift → new window); a plain click / keyboard activation omits it and
	 *  the host selects in place. */
	onSelect: (id: string, mode?: NavigationMode) => void;
	/** When set (inline search active), render exactly these note ids in
	 *  this order (the search index's relevance rank) instead of the
	 *  default most-recently-edited sort. Ids with no matching note are
	 *  skipped. */
	order?: readonly string[] | undefined;
	/** Empty-state copy. Defaults to the "no notes yet" message; the
	 *  search caller passes a "no matches" string. */
	emptyLabel?: string | undefined;
	/** Runtime for the shared object menu (Open / Pin·Unpin). `null`
	 *  before ready → the menu still opens, with those items unavailable. */
	runtime: NotesBrainstorm | null;
	/** Delete the note — wired as the menu's app-owned destructive
	 *  action. The app owns the actual removal + any confirm. */
	onRemoveNote: (id: string) => void | Promise<void>;
	/** DND-6 — "Link to note…" keyboard twin of dragging this row into an
	 *  editor: opens the target-note picker anchored to `anchor`. Omitted →
	 *  no menu item (e.g. a host without the twin flow). */
	onLinkInto?: (source: { id: string; title: string }, anchor: Element | null) => void;
	/** Tool-10 — app-tool seams for each row's object menu, so a row offers the
	 *  same tools the open note's header does. */
	tools?: NoteToolSeams;
};

export function NotesList({
	notes,
	selectedId,
	onSelect,
	order,
	emptyLabel,
	runtime,
	onRemoveNote,
	onLinkInto,
	tools,
}: NotesListProps) {
	const { records, sectionOf } = useMemo(() => {
		if (order) {
			// Inline-search: flat relevance order, no date sections.
			const ranked = order.map((id) => notes.get(id)).filter((n): n is StoredNote => n !== undefined);
			return { records: ranked, sectionOf: undefined };
		}
		// Sort by live `updatedAt`: editing the open note bumps it on each
		// autosave, so it floats to the top / into Today and — being the most
		// recent — stays pinned there while editing (it only moves once, no
		// repeated yanking). Merely opening a note doesn't bump `updatedAt`, so
		// an un-edited open note keeps its place.
		const sorted = [...notes.values()].sort((a, b) => b.updatedAt - a.updatedAt);
		const groups = groupByDateBucket(sorted, (n) => n.updatedAt, {
			labels: {
				today: t("notes.list.section.today"),
				yesterday: t("notes.list.section.yesterday"),
				last7: t("notes.list.section.last7"),
				last30: t("notes.list.section.last30"),
			},
		});
		const byNote = new Map<string, SidebarGridSection>();
		const ordered: StoredNote[] = [];
		for (const group of groups) {
			const section = { id: group.bucket.key, label: group.bucket.label };
			for (const note of group.items) {
				byNote.set(note.id, section);
				ordered.push(note);
			}
		}
		return {
			records: ordered,
			sectionOf: (note: StoredNote): SidebarGridSection =>
				byNote.get(note.id) ?? { id: note.id, label: "" },
		};
	}, [notes, order]);

	// Icon-gutter rule (POLISH-DSN-5, mirrors the F-461 menu-gutter rule):
	// when ANY row in the list carries an icon, EVERY row reserves the icon
	// slot so titles share a left edge; when none do, no gutter at all and
	// titles sit flush.
	const hasAnyIcon = useMemo(() => records.some((note) => note.icon != null), [records]);

	// Disambiguate identical row labels — chiefly blank "Untitled" notes that
	// share a minute and so collide on the time suffix (F-039): the 2nd, 3rd, …
	// in display order get an "(n)" so a column of blanks is never ambiguous.
	// Computed over the full ordered set (NOT per virtual row, which renders out
	// of order). Only the untitled fallback is numbered — two notes a user named
	// the same are left alone.
	const labelById = useMemo(() => disambiguateLabels(records), [records]);
	const rowLabel = useCallback(
		(note: StoredNote) => labelById.get(note.id) ?? listLabel(note),
		[labelById],
	);

	const hostRef = useRef<HTMLDivElement | null>(null);

	const renderNote = useCallback(
		(note: StoredNote) => (
			<div className="notes__sidebar-item">
				{hasAnyIcon ? (
					// The note's OWN icon only — an unset icon reads as an empty
					// (fixed-width) slot, never a synthesized default, so the list
					// matches the open doc + header.
					<span className="notes__sidebar-icon" aria-hidden="true">
						<EntityIcon icon={note.icon ?? null} size={16} />
					</span>
				) : null}
				<span className="notes__sidebar-title">{rowLabel(note)}</span>
			</div>
		),
		[hasAnyIcon, rowLabel],
	);

	const noteMenu = useCallback(
		(note: StoredNote): OpenObjectMenuOptions | null => {
			const title = displayTitle(note);
			return noteObjectMenuContext({
				noteId: note.id,
				noteTitle: title,
				runtime,
				...(tools ? { tools } : {}),
				onRemove: () => onRemoveNote(note.id),
				// DND-6 — the keyboard/menu twin of dragging this row into an
				// editor (reference semantic, target picked).
				...(onLinkInto
					? {
							extraItems: [
								{
									id: "link-to-note",
									label: t("notes.objectMenu.linkToNote"),
									icon: IconName.KindLink,
									run: () => onLinkInto({ id: note.id, title }, hostRef.current),
								},
							],
						}
					: {}),
			});
		},
		[runtime, tools, onRemoveNote, onLinkInto],
	);

	const openElsewhere = useCallback(
		(id: string, event: ReactMouseEvent) => {
			const mode = navModeFromEvent(event);
			if (mode === NavigationMode.Replace) return false;
			onSelect(id, mode);
			return true;
		},
		[onSelect],
	);

	const dragNote = useCallback((note: StoredNote, dataTransfer: DataTransfer) => {
		setEntityDragData(dataTransfer, {
			entityId: note.id,
			entityType: NOTE_TYPE,
			label: displayTitle(note),
		});
		dataTransfer.effectAllowed = "copyLink";
	}, []);

	const openNote = useCallback((id: string) => onSelect(id), [onSelect]);

	return (
		<div className="notes__sidebar-scroll" ref={hostRef}>
			<SidebarGrid
				id="notes-sidebar"
				label={t("notes.list.region")}
				records={records}
				getId={noteId}
				getTitle={rowLabel}
				render={renderNote}
				rowHeight={ROW_HEIGHT}
				sectionOf={sectionOf}
				currentId={selectedId}
				onOpen={openNote}
				onModifiedClick={openElsewhere}
				recordMenu={noteMenu}
				moreActionsLabel={t("notes.objectMenu.more")}
				onDragStart={dragNote}
				emptyState={
					<div className="notes__sidebar-empty">
						<p>{emptyLabel ?? t("notes.empty.title")}</p>
					</div>
				}
			/>
		</div>
	);
}

function displayTitle(note: StoredNote): string {
	const explicit = note.title.trim();
	if (explicit) return explicit;
	const body = extractPlainText(note.body);
	if (!body) return t("notes.list.untitled");
	return clipPlainText(body);
}

/**
 * The visible label for a list row. Same as {@link displayTitle}, except a
 * note with neither a title nor body text — which would otherwise be a bare
 * "Untitled" indistinguishable from every other blank note (F-039) — is
 * suffixed with its last-edited clock time so two blank notes are tellable
 * apart. The clean `displayTitle` is still used for the drag + object-menu
 * labels, where a single note's identity isn't ambiguous.
 */
export function listLabel(note: StoredNote): string {
	const base = displayTitle(note);
	if (base !== t("notes.list.untitled")) return base;
	const time = new Date(note.updatedAt).toLocaleTimeString(undefined, {
		hour: "numeric",
		minute: "2-digit",
	});
	return `${base} · ${time}`;
}

/**
 * Final display labels for a list of notes in display order, keyed by id.
 * Identical *untitled* labels — blank notes that share a minute, so collide on
 * the time suffix — get an "(n)" on the 2nd, 3rd, … occurrence so a column of
 * blanks is never ambiguous (F-039). Notes a user deliberately named the same
 * are left as-is.
 */
export function disambiguateLabels(notesInOrder: ReadonlyArray<StoredNote>): Map<string, string> {
	const untitled = t("notes.list.untitled");
	const counts = new Map<string, number>();
	const out = new Map<string, string>();
	for (const note of notesInOrder) {
		const base = listLabel(note);
		if (base.startsWith(untitled)) {
			const n = (counts.get(base) ?? 0) + 1;
			counts.set(base, n);
			out.set(note.id, n > 1 ? `${base} (${n})` : base);
		} else {
			out.set(note.id, base);
		}
	}
	return out;
}
