/**
 * The library shelf — the left panel listing every `Book/v1` in the vault,
 * grouped into recency sections (the Notes-sidebar model: Today / Yesterday /
 * … / Not started) via `buildLibrarySections`, drawn by `<SidebarGrid>`.
 * Search state is panel-local; selection is the app's. No sort dropdown — the
 * recency grouping IS the order (matching Notes' chrome-light sidebar).
 */

import { SidebarGrid, type SidebarGridSection } from "@brainstorm-os/sdk/fancy-grid";
import "@brainstorm-os/sdk/fancy-grid/sidebar-grid.css";
import type { OpenObjectMenuOptions } from "@brainstorm-os/sdk/object-menu";
import type { AutoHidePanelProps } from "@brainstorm-os/sdk/panel-toggle";
import { Searchbar } from "@brainstorm-os/sdk/searchbar";
import { useCallback, useMemo, useState } from "react";
import type { ReactElement } from "react";
import { t } from "../i18n";
import { buildLibrarySections } from "../logic/library";
import type { Book } from "../types/book";
import { EntityIcon } from "./entity-visuals";

const ROW_HEIGHT = 52;

const bookId = (book: Book): string => book.id;
const bookTitle = (book: Book): string => book.name;

export type LibraryPanelProps = {
	books: readonly Book[];
	selectedId: string | null;
	/** Collapsed via CSS (not unmounted) so search state survives the header
	 *  toggle. */
	open: boolean;
	/** 7.15 — auto-hide overlay wiring from `useAutoHidePanel`. */
	autoHide?: AutoHidePanelProps;
	onSelect: (id: string) => void;
	/** The shared object menu for a row (right-click + ⋯); `null` for none. */
	menuFor?: ((book: Book) => OpenObjectMenuOptions | null) | undefined;
	/** A user-facing import failure (e.g. capability not granted) — shown as a
	 *  dismissable banner so a failed import is never silent. */
	importError?: string | null;
	onDismissError?: (() => void) | undefined;
};

export function LibraryPanel({
	books,
	selectedId,
	open,
	autoHide,
	onSelect,
	menuFor,
	importError,
	onDismissError,
}: LibraryPanelProps): ReactElement {
	const [query, setQuery] = useState("");

	const sections = useMemo(
		() =>
			buildLibrarySections(
				books,
				query,
				{
					today: t("library.section.today"),
					yesterday: t("library.section.yesterday"),
					last7: t("library.section.last7"),
					last30: t("library.section.last30"),
					notStarted: t("library.section.notStarted"),
				},
				Date.now(),
			),
		[books, query],
	);
	const { shelf, sectionOf } = useMemo(() => {
		const byBook = new Map<string, SidebarGridSection>();
		for (const section of sections) {
			for (const book of section.books) byBook.set(book.id, { id: section.key, label: section.label });
		}
		return {
			shelf: sections.flatMap((section) => section.books),
			sectionOf: (book: Book): SidebarGridSection =>
				byBook.get(book.id) ?? { id: book.id, label: book.name },
		};
	}, [sections]);
	const renderBook = useCallback((book: Book) => <LibraryRow book={book} />, []);

	return (
		<aside
			{...autoHide}
			className={open ? "books__library" : "books__library books__library--closed"}
			aria-label={t("library.title")}
			aria-hidden={!open}
			{...(open ? {} : { inert: true })}
			id="books-library"
		>
			<header className="books__library-head">
				<h2 className="books__library-title">{t("library.title")}</h2>
			</header>
			<div className="books__library-tools">
				<Searchbar
					value={query}
					onChange={setQuery}
					placeholder={t("library.search")}
					ariaLabel={t("library.search")}
					clearLabel={t("library.searchClear")}
				/>
			</div>
			{importError ? (
				<div className="books__import-error" role="alert">
					<span className="books__import-error-text">{importError}</span>
					{onDismissError ? (
						<button type="button" className="bs-btn bs-btn--sm bs-btn--ghost" onClick={onDismissError}>
							{t("import.dismiss")}
						</button>
					) : null}
				</div>
			) : null}
			<SidebarGrid
				id="books-library"
				label={t("library.title")}
				records={shelf}
				getId={bookId}
				getTitle={bookTitle}
				render={renderBook}
				rowHeight={ROW_HEIGHT}
				sectionOf={sectionOf}
				currentId={selectedId}
				onOpen={onSelect}
				recordMenu={menuFor}
				moreActionsLabel={t("menu.more")}
				emptyState={
					books.length === 0 ? (
						// Quiet note only — the primary "Import a book" CTA lives on the
						// prominent reader-pane empty hero (one empty state owns the action,
						// not two competing ones). Import also stays in the header menu.
						<div className="books__library-blank">
							<p className="books__library-blank-title">{t("library.empty")}</p>
							<p className="books__library-blank-hint">{t("library.emptyHint")}</p>
						</div>
					) : (
						<p className="books__library-blank-hint books__library-noresults">{t("library.noResults")}</p>
					)
				}
			/>
		</aside>
	);
}

function LibraryRow({ book }: { book: Book }): ReactElement {
	const percent = Math.round(book.reading.progress * 100);
	return (
		<div className="books__row">
			<EntityIcon icon={book.icon} className="books__row-icon" size={18} />
			<span className="books__row-text">
				<span className="books__row-title">{book.name || t("library.sampleName")}</span>
				{book.author ? <span className="books__row-author">{book.author}</span> : null}
			</span>
			{percent > 0 ? (
				<span className="books__row-progress">
					{t("library.rowProgress", { percent: String(percent) })}
				</span>
			) : null}
		</div>
	);
}
