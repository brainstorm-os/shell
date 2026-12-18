/**
 * Books — React chrome over the two imperative reading surfaces (the
 * all-apps-React rule: header / library / inspector are React; the reflow +
 * PDF readers stay imperative draw surfaces mounted behind refs).
 *
 * Layout: left panel = the live `Book/v1` library (ONE sanctioned
 * reactivity stack — `useLiveEntities` over a type-scoped `entities.query`,
 * never a hand-rolled onChange loop; the query keeps Books' narrow per-type
 * capability set rather than the `entities.read:*` wildcard the full
 * `vaultEntities.list()` snapshot demands); center = the reader; right = the
 * shared properties inspector
 * (cover + properties + table of contents) as a `.bs-props` glass overlay.
 *
 * Opening a book: a `Book/v1` whose format is PDF mounts the 9.21.5 PDF
 * reading mode (bytes fetched from the backing `File/v1`'s `brainstorm:`
 * URL, decoded by the shared `@brainstorm-os/sdk/pdf-engine`); an EPUB is parsed
 * by epub.js (lazy-loaded, 9.21.2) into `BookContent` and read through the same
 * reflow reader as the sample; a file-less preview record still shows the
 * "not built yet" notice. The in-memory sample book is OPT-IN from the empty
 * shelf (it no longer
 * auto-opens and masquerades as the user's library — F-224 territory).
 */

import { useLiveEntities } from "@brainstorm-os/react-yjs";
import type { CoversService, Entity } from "@brainstorm-os/sdk-types";
import { EmptyState } from "@brainstorm-os/sdk/empty-state";
import { isEntityLocked, lockTogglePatch } from "@brainstorm-os/sdk/entity-lock";
import { Icon, IconName } from "@brainstorm-os/sdk/icon";
import { recallLastViewed, rememberLastViewed } from "@brainstorm-os/sdk/last-viewed";
import { LockButton } from "@brainstorm-os/sdk/lock-button";
import { MenuAlign } from "@brainstorm-os/sdk/menus";
import { NavButtons, type NavHistory, createNavHistory } from "@brainstorm-os/sdk/nav-history";
import {
	type ObjectMenuExtraItem,
	type ObjectMenuRuntime,
	ObjectMenuTrigger,
	type OpenObjectMenuOptions,
	closeObjectMenu,
	openAnchoredMenu,
	openObjectMenu,
} from "@brainstorm-os/sdk/object-menu";
import { readPanelOpen, writePanelOpen } from "@brainstorm-os/sdk/panel-state";
import { PanelSide, PanelToggleButton, useAutoHidePanel } from "@brainstorm-os/sdk/panel-toggle";
import type { PdfEngineDocument } from "@brainstorm-os/sdk/pdf-engine";
import { openPdfDocument, resolvePdfOutline } from "@brainstorm-os/sdk/pdf-engine";
import { PresenceStack, usePresence, useSelf } from "@brainstorm-os/sdk/presence-stack";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement } from "react";
import { t } from "./i18n";
import { useBooksT } from "./i18n-hooks";
import { reflowEnrichmentPatch } from "./logic/book-enrichment";
import {
	FILE_ENTITY_TYPE,
	IMPORT_EXTENSIONS,
	bookRecordFromImport,
	fileRecordFromImport,
	formatFromName,
	titleFromName,
} from "./logic/book-import";
import {
	BookOpenError,
	BookOpenFailure,
	type ReflowBook,
	failureOf,
	formatOfSniff,
	loadReflowBook,
} from "./logic/book-load";
import {
	bookFromEntity,
	entityIdFromPayload,
	fileSourceFromEntity,
	resolveFileOpen,
	staleFileMimePatch,
} from "./logic/book-open";
import { sniffBookBytes } from "./logic/book-sniff";
import {
	makePositionPersister,
	removeBookEntity,
	writeBookPatch,
	writerForOpenBook,
} from "./logic/book-writes";
import { parseEpub } from "./logic/epub-parser";
import { type LiveProgress, booksFromEntities, withLiveProgress } from "./logic/library";
import { type PdfInfo, pdfEnrichmentPatch } from "./logic/pdf-metadata";
import { SAMPLE_BOOK_CONTENT, sampleBook } from "./logic/sample-book";
import { type TocEntry, tocFromContent, tocFromPdfOutline } from "./logic/toc";
import { renderPdfCover } from "./render/pdf-cover";
import { enginePagePort } from "./render/pdf-engine-port";
import type { PdfPagePort } from "./render/pdf-reader";
import { mountPdfReader } from "./render/pdf-reader";
import { mountReader } from "./render/reader";
import { type BooksRuntime, type CreatedEntity, getBooksRuntime } from "./runtime";
import { BOOK_ENTITY_TYPE, type Book, BookFormat } from "./types/book";
import type { Locator } from "./types/locator";
import { BookInspector } from "./ui/inspector";
import { LibraryPanel } from "./ui/library-panel";

const SAMPLE_BOOK_ID = "sample-book";

/** Stable empty list so `useLiveEntities` doesn't re-render on identity. */
const EMPTY_BOOK_ROWS: readonly Entity[] = [];

/** Cheap shelf-equality: same rows in the same order with unchanged
 *  `updatedAt` — skips a re-render when an unrelated vault write fires the
 *  shared change signal. */
function bookRowsEqual(a: readonly Entity[], b: readonly Entity[]): boolean {
	if (a === b) return true;
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		const x = a[i];
		const y = b[i];
		if (!x || !y || x.id !== y.id || x.updatedAt !== y.updatedAt) return false;
	}
	return true;
}

/** Upper bound on a single open (fetch + pdf.js decode). A wedged asset
 *  fetch or a pdf.js worker that never initialises must surface the honest
 *  "couldn't open" state, never leave the reader spinning on "Opening book…". */
const OPEN_TIMEOUT_MS = 25_000;

/** Reject `promise` if it hasn't settled within `ms`. The underlying work is
 *  left to settle on its own (and is ignored) — the seq guard already drops a
 *  stale result. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new BookOpenError(BookOpenFailure.TimedOut, `open timed out after ${ms}ms`)),
			ms,
		);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error) => {
				clearTimeout(timer);
				reject(error);
			},
		);
	});
}

async function fetchBookBytes(url: string): Promise<Uint8Array> {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`fetch ${response.status}`);
	return new Uint8Array(await response.arrayBuffer());
}

/** Where the reader is — the open book's id (`null` = the empty shelf).
 *  Each user open pushes one of these so the shared back/forward control
 *  walks the books you've visited this session. */
type BooksLocation = { bookId: string | null };

enum ReaderStatus {
	Idle = "idle",
	Loading = "loading",
	Ready = "ready",
	Failed = "failed",
	EpubPending = "epub-pending",
}

type MountedReader = {
	dispose: () => void;
	goTo: (locator: Locator) => void;
};

/** The new id off an `entities.create` reply, or `null` when malformed. */
function createdEntityId(entity: CreatedEntity): string | null {
	return typeof entity.id === "string" && entity.id.length > 0 ? entity.id : null;
}

/** Backfill catalog metadata from a freshly-opened PDF: author from the
 *  embedded info dictionary, a cover from the page-one render (stored in the
 *  vault cover store). Backfill-only — never clobbers a value the user set
 *  (see `pdfEnrichmentPatch`). Fire-and-forget; any failure is non-fatal to
 *  reading, so it degrades to a warn.
 *
 *  Like the page-turn persister this writes through the app's ONE gated write
 *  path, never a raw `entities.update` — opening a LOCKED book must not
 *  backfill its author / cover behind the user's back. `null` when this shell
 *  cannot write at all, which also skips the expensive cover render. */
async function enrichBookFromPdf(args: {
	doc: PdfEngineDocument;
	port: PdfPagePort;
	book: Book;
	rawProperties: Record<string, unknown> | null;
	write: ((patch: Record<string, unknown>) => void) | null;
	covers: CoversService | null;
	stillCurrent: () => boolean;
}): Promise<void> {
	const { doc, port, book, rawProperties, write, covers, stillCurrent } = args;
	if (!write) return;
	try {
		const info = (await doc.getMetadata().catch(() => null))?.info as PdfInfo | undefined;
		const hasCover = Boolean(rawProperties?.cover);
		let coverUrl: string | null = null;
		if (!hasCover && covers?.uploadBytes) {
			const png = await renderPdfCover(port);
			if (png && stillCurrent()) coverUrl = (await covers.uploadBytes("cover.png", png)).url;
		}
		if (!stillCurrent()) return;
		const patch = pdfEnrichmentPatch(info ?? null, {
			currentAuthor: book.author,
			currentName: book.name,
			fromFilename: book.name,
			hasCover,
			coverUrl,
		});
		if (Object.keys(patch).length > 0) write(patch);
	} catch (error) {
		console.warn(`[books] metadata enrichment failed for ${book.id}: ${(error as Error).message}`);
	}
}

/** Backfill catalog metadata from a freshly-opened EPUB / FB2: the book's own
 *  title (only over a filename-derived one), its author, and — where the
 *  format embeds one Books extracts — a cover. Same posture as the PDF
 *  backfill: gated write path, never clobbers a user value, never fatal. */
async function enrichBookFromReflow(args: {
	loaded: ReflowBook;
	book: Book;
	fileName: string;
	rawProperties: Record<string, unknown> | null;
	write: ((patch: Record<string, unknown>) => void) | null;
	covers: CoversService | null;
	stillCurrent: () => boolean;
}): Promise<void> {
	const { loaded, book, fileName, rawProperties, write, covers, stillCurrent } = args;
	if (!write) return;
	try {
		const hasCover = Boolean(rawProperties?.cover);
		let coverUrl: string | null = null;
		if (!hasCover && loaded.cover && covers?.uploadBytes) {
			coverUrl = (await covers.uploadBytes(loaded.cover.fileName, loaded.cover.bytes)).url;
		}
		if (!stillCurrent()) return;
		const patch = reflowEnrichmentPatch(
			{ title: loaded.content.title, author: loaded.content.author },
			{
				currentName: book.name,
				currentAuthor: book.author,
				fileName,
				hasCover,
				coverUrl,
			},
		);
		if (Object.keys(patch).length > 0) write(patch);
	} catch (error) {
		console.warn(`[books] metadata enrichment failed for ${book.id}: ${(error as Error).message}`);
	}
}

/** Catalog hint keys for each way an open can fail. */
const FAILURE_HINT_KEYS = {
	[BookOpenFailure.Missing]: "reader.failed.missing",
	[BookOpenFailure.Unsupported]: "reader.failed.unsupported",
	[BookOpenFailure.Damaged]: "reader.failed.damaged",
	[BookOpenFailure.Empty]: "reader.failed.empty",
	[BookOpenFailure.TimedOut]: "reader.failed.timedOut",
} as const;

/** What the failed-open notice names: the file the user would recognise. */
type OpenFailure = { failure: BookOpenFailure; name: string };

/** Narrow the Books runtime to exactly the structural slice the shared
 *  object menu reads — `capabilities` (gates Pin; Books holds none, so the
 *  Pin item never shows) + `intents.dispatch` (makes the Open item live, off
 *  the `intents.dispatch:open` grant). Without this the menu's Open was a
 *  permanently-disabled stub (F-228 — the ⋯ looked dead). */
function asObjectMenuRuntime(runtime: BooksRuntime): ObjectMenuRuntime {
	const dispatch = runtime.services?.intents?.dispatch;
	return {
		...(runtime.capabilities ? { capabilities: runtime.capabilities } : {}),
		services: {
			...(dispatch ? { intents: { dispatch } } : {}),
		},
	};
}

/** What every Books object menu says about a book; the caller adds the
 *  lock and the actions for the book it acts on. */
function bookMenuOptions(book: Book, runtime: BooksRuntime | undefined): OpenObjectMenuOptions {
	return {
		target: { entityId: book.id, entityType: BOOK_ENTITY_TYPE, label: book.name },
		runtime: runtime ? asObjectMenuRuntime(runtime) : null,
		labels: {
			remove: t("menu.remove"),
			lock: t("menu.lock"),
			unlock: t("menu.unlock"),
			lockedHint: t("menu.lockedHint"),
		},
	};
}

/** Right-panel open state — window-scoped (`@brainstorm-os/sdk/panel-state`).
 *  Open by default — selecting a book should surface its cover / properties
 *  / contents inspector; only an explicit user-close (`"false"`) keeps it
 *  shut for the rest of this window. (Defaulting closed regressed the
 *  books-library + app.test.tsx "inspector opens on select" expectation.) */
const INSPECTOR_PREF_KEY = "books:inspector-open";
function readInspectorPref(): boolean {
	return readPanelOpen(INSPECTOR_PREF_KEY, true);
}
function writeInspectorPref(open: boolean): void {
	writePanelOpen(INSPECTOR_PREF_KEY, open);
}

export function BooksApp(): ReactElement {
	useBooksT();
	const rt = useRef<BooksRuntime | undefined>(undefined);
	if (rt.current === undefined) rt.current = getBooksRuntime();
	const vaultEntitiesSvc = rt.current?.services?.vaultEntities ?? null;
	const entitiesSvc = rt.current?.services?.entities ?? null;
	const coversSvc = rt.current?.services?.covers ?? null;
	const usingVault = Boolean(vaultEntitiesSvc);

	// The shelf reads its OWN `Book/v1` rows through a type-scoped
	// `entities.query` (per-type capability, server-filtered) — NOT
	// `vaultEntities.list()`, which demands the `entities.read:*` wildcard
	// Books deliberately doesn't hold (that mismatch silently denied the list,
	// so imported books opened but never showed and "vanished" on restart).
	// `vaultEntities.onChange` is just the broadcast tap (no capability gate),
	// so it still drives live refresh.
	const bookListSource = useMemo(() => {
		const query = entitiesSvc?.query;
		if (!query) return null;
		return {
			list: () => query({ type: BOOK_ENTITY_TYPE }),
			...(vaultEntitiesSvc?.onChange
				? { onChange: (listener: () => void) => vaultEntitiesSvc.onChange(listener) }
				: {}),
		};
	}, [entitiesSvc, vaultEntitiesSvc]);
	const bookRows = useLiveEntities<Entity[]>(bookListSource, {
		initial: EMPTY_BOOK_ROWS as Entity[],
		equals: bookRowsEqual,
	});
	const books = useMemo(() => booksFromEntities(bookRows), [bookRows]);

	// Standalone preview (no vault) opens straight onto the sample book —
	// the only content it has. In the shell the shelf decides.
	const [selectedId, setSelectedId] = useState<string | null>(usingVault ? null : SAMPLE_BOOK_ID);

	const navRef = useRef<NavHistory<BooksLocation> | null>(null);
	if (navRef.current === null) {
		navRef.current = createNavHistory<BooksLocation>({
			initial: { bookId: usingVault ? null : SAMPLE_BOOK_ID },
			equals: (a, b) => a.bookId === b.bookId,
		});
	}
	const nav = navRef.current;

	// A user-initiated open: record it in history, then apply. Back/forward
	// replays selections via `applyLocation` (which must NOT push).
	const openBook = useCallback(
		(id: string | null) => {
			nav.push({ bookId: id });
			setSelectedId(id);
		},
		[nav],
	);
	const applyLocation = useCallback((loc: BooksLocation) => setSelectedId(loc.bookId), []);
	// Bumped to re-run the open effect for the SAME id (the launched-by-id
	// book arriving in a later snapshot).
	const [openNonce, setOpenNonce] = useState(0);
	const [status, setStatus] = useState<ReaderStatus>(ReaderStatus.Idle);
	const [openFailure, setOpenFailure] = useState<OpenFailure | null>(null);
	const [toc, setToc] = useState<readonly TocEntry[]>([]);
	const [liveProgress, setLiveProgress] = useState<LiveProgress | null>(null);
	const [showLibrary, setShowLibrary] = useState(true);
	const libraryAutoHide = useAutoHidePanel({ side: PanelSide.Left, collapsed: !showLibrary });
	const [showInspector, setShowInspector] = useState(readInspectorPref);
	// A failed import used to vanish into a console.warn (the "Book never
	// appeared" report); surface it so the user knows what happened.
	const [importError, setImportError] = useState<string | null>(null);

	const stageRef = useRef<HTMLElement>(null);
	const controlsRef = useRef<HTMLSpanElement>(null);
	const readerRef = useRef<MountedReader | null>(null);
	const openSeqRef = useRef(0);
	// The id the snapshot-catch-up effect has already nudged. Bounds it to one
	// re-open per book so an un-openable book (e.g. no usable file URL) can
	// settle into `Failed` instead of being re-nudged on every render — the
	// re-nudge kept cancelling the in-flight open before it could fail, pinning
	// `status` on `Loading` forever (an infinite setState loop).
	const caughtUpRef = useRef<string | null>(null);

	const sample = useRef<Book | null>(null);
	if (sample.current === null) sample.current = sampleBook(Date.now());

	const booksRef = useRef(books);
	booksRef.current = books;

	// Latest selection, read by the async last-viewed restore so a user open
	// during the (awaited) staleness check is never clobbered.
	const selectedIdRef = useRef(selectedId);
	selectedIdRef.current = selectedId;
	const restoredLastViewedRef = useRef(false);

	// Latest raw rows, read by the on-open enrichment to tell whether a book
	// already carries a cover (never re-render or clobber a user-set one).
	const entitiesRef = useRef(bookRows);
	entitiesRef.current = bookRows;

	// Resolve a launch/intent target before navigating. A `Book/v1` opens
	// directly; a raw `File/v1` (a PDF the user opened from the Files app)
	// adopts-or-creates the `Book/v1` that wraps it so the reader has a catalog
	// record to mount — without this, opening a file in Books fell straight to
	// the "couldn't open" state because the reader only understands `Book/v1`.
	const openTarget = useCallback(
		async (entityId: string) => {
			if (booksRef.current.some((b) => b.id === entityId)) {
				openBook(entityId);
				return;
			}
			const get = rt.current?.services?.entities?.get;
			if (!get) {
				openBook(entityId);
				return;
			}
			let row: unknown;
			try {
				row = await get(entityId);
			} catch {
				openBook(entityId);
				return;
			}
			if ((row as { type?: unknown }).type !== FILE_ENTITY_TYPE) {
				openBook(entityId);
				return;
			}
			const resolved = resolveFileOpen({
				fileId: entityId,
				fileProps: (row as { properties?: Record<string, unknown> | null }).properties ?? null,
				books: booksRef.current,
				newBookId: `bk_${crypto.randomUUID()}`,
				now: Date.now(),
			});
			if (!resolved) {
				openBook(entityId);
				return;
			}
			if (resolved.record) {
				const create = entitiesSvc?.create;
				if (!create) {
					openBook(entityId);
					return;
				}
				try {
					await create(
						BOOK_ENTITY_TYPE,
						resolved.record as unknown as Record<string, unknown>,
						resolved.bookId,
					);
				} catch (error) {
					console.warn(`[books] failed to adopt file ${entityId}: ${(error as Error).message}`);
					openBook(entityId);
					return;
				}
			}
			openBook(resolved.bookId);
		},
		[openBook, entitiesSvc],
	);

	const isSample = selectedId === SAMPLE_BOOK_ID;
	const shelf = useMemo(() => withLiveProgress(books, liveProgress), [books, liveProgress]);
	const selectedBook = useMemo(() => {
		if (isSample) {
			return sample.current ? (withLiveProgress([sample.current], liveProgress)[0] ?? null) : null;
		}
		return selectedId ? (shelf.find((b) => b.id === selectedId) ?? null) : null;
	}, [isSample, selectedId, shelf, liveProgress]);
	// PRES-3 — who's-here on the open book (vault rows only; not the sample).
	const bookPeers = usePresence(
		isSample ? null : (selectedBook?.id ?? null),
		BOOK_ENTITY_TYPE,
		useSelf(),
	);

	// Launch handshake + later opens on the push channel. Both are real
	// navigations, so they go through `openBook` (history-recording).
	useEffect(() => {
		const runtime = rt.current;
		const launch = runtime?.launch;
		if (launch?.reason === "open-entity") {
			const id = entityIdFromPayload(launch);
			if (id) void openTarget(id);
		}
		runtime?.on?.("intent", (e) => {
			if (e.type !== "intent" || e.intent?.verb !== "open") return;
			const id = entityIdFromPayload(e.intent.payload ?? {});
			if (id) void openTarget(id);
		});
	}, [openTarget]);

	// Reopen the book the user was last reading when Books launches without an
	// explicit target (fresh / session-restore). The hint is device-local and
	// per-vault (`@brainstorm-os/sdk/last-viewed` over the settings service). A
	// since-deleted book is dropped silently — we stay on the shelf rather than
	// landing on a "couldn't open" state — and a user open during the awaited
	// staleness check wins (we only restore if the selection is still empty).
	useEffect(() => {
		if (restoredLastViewedRef.current) return;
		restoredLastViewedRef.current = true;
		const runtime = rt.current;
		if (!usingVault || runtime?.launch?.reason === "open-entity") return;
		void (async () => {
			const id = await recallLastViewed(runtime?.services?.settings ?? undefined);
			if (!id) return;
			const get = runtime?.services?.entities?.get;
			if (get) {
				try {
					if ((await get(id)) === null) return;
				} catch {
					return;
				}
			}
			if (selectedIdRef.current === null) void openTarget(id);
		})();
	}, [usingVault, openTarget]);

	// Remember the open book so the next launch lands back here. Clearing on the
	// empty shelf (selectedId === null) is intentional: returning to the shelf is
	// itself a location worth restoring to. The sample book is preview-only.
	useEffect(() => {
		if (!usingVault || selectedId === SAMPLE_BOOK_ID) return;
		void rememberLastViewed(rt.current?.services?.settings ?? undefined, selectedId);
	}, [usingVault, selectedId]);

	// Lock-5(b) — the lock of the OPEN book, and the app's one gated write path,
	// both read through refs: the reading surface is mounted by an effect that
	// runs before `locked` / `patchBook` are computed further down, and a
	// long-lived reader callback must see the CURRENT lock, not the one that
	// held when the book was opened.
	const lockedRef = useRef(false);
	const patchBookRef = useRef<(patch: Record<string, unknown>) => void>(() => {});
	const writeBook = useCallback((patch: Record<string, unknown>) => patchBookRef.current(patch), []);

	// Mount/swap the reading surface. Keyed on the selection identity ONLY —
	// snapshot churn (including our own reading-position writes) must not
	// remount the reader mid-read.
	// biome-ignore lint/correctness/useExhaustiveDependencies: openNonce is an intentional re-open key (the launched-by-id book arriving in a later snapshot), not a body dependency.
	useEffect(() => {
		const seq = ++openSeqRef.current;
		const stage = stageRef.current;
		const controls = controlsRef.current;
		if (!stage || !controls) return undefined;

		setToc([]);
		setLiveProgress(null);

		if (selectedId === null) {
			stage.replaceChildren();
			setStatus(ReaderStatus.Idle);
			return undefined;
		}

		// Every write this open makes goes to THIS book or nowhere.
		const writeOpened = writerForOpenBook(writeBook, () => seq === openSeqRef.current);
		const reportProgress = (progress: number): void => {
			if (seq === openSeqRef.current) setLiveProgress({ bookId: selectedId, progress });
		};

		if (selectedId === SAMPLE_BOOK_ID) {
			const handle = mountReader(stage, controls, SAMPLE_BOOK_CONTENT, {
				bookId: SAMPLE_BOOK_ID,
				onProgressChange: reportProgress,
			});
			readerRef.current = { dispose: handle.dispose, goTo: handle.goTo };
			setToc(tocFromContent(SAMPLE_BOOK_CONTENT));
			setStatus(ReaderStatus.Ready);
			return () => {
				openSeqRef.current++;
				readerRef.current?.dispose();
				readerRef.current = null;
			};
		}

		stage.replaceChildren();
		setStatus(ReaderStatus.Loading);
		setOpenFailure(null);
		void (async () => {
			// The name the failure notice shows — refined as the open learns
			// more (book title, then the backing file's own name).
			let shownName = "";
			try {
				const get = rt.current?.services?.entities?.get;
				if (!get) throw new Error("entities service unavailable");
				// Resolve the book directly rather than waiting on the live vault
				// snapshot — a just-imported row may not have broadcast yet, and
				// that race left the reader stuck on "Opening book…" forever.
				let book = booksRef.current.find((b) => b.id === selectedId) ?? null;
				if (book === null) {
					const row = await get(selectedId);
					book = bookFromEntity(row as Parameters<typeof bookFromEntity>[0]);
				}
				if (seq !== openSeqRef.current) return;
				if (book === null) throw new BookOpenError(BookOpenFailure.Missing, "no such book");
				shownName = book.name;
				// A file-less preview record has nothing to read.
				if (!book.fileId) {
					setStatus(ReaderStatus.EpubPending);
					return;
				}
				const fileId = book.fileId;
				const fileRow = (await get(fileId)) as
					| { properties?: Record<string, unknown> | null }
					| null
					| undefined;
				const source = fileSourceFromEntity(fileRow);
				if (!source) throw new Error(`no usable file URL on ${fileId}`);
				const fileProps = fileRow?.properties ?? null;
				const fileName = typeof fileProps?.name === "string" ? fileProps.name : "";
				if (fileName) shownName = fileName;
				const bytes = await withTimeout(fetchBookBytes(source.url), OPEN_TIMEOUT_MS);
				// Route on what the file IS. Its name and its catalog record are
				// hints a download site or an older build chose; the bytes decide
				// which reader mounts.
				const kind = sniffBookBytes(bytes);
				const format = formatOfSniff(kind);
				if (seq !== openSeqRef.current) return;
				if (format === null) {
					throw new BookOpenError(BookOpenFailure.Unsupported, `no reader for a ${kind} file`);
				}
				// Heal on open: a file stored before its format had a label gains
				// the truthful MIME (so Files shows and routes it as a book), and
				// a catalog record that named the wrong format is corrected.
				const mimePatch = staleFileMimePatch(fileProps, kind);
				const updateEntity = entitiesSvc?.update;
				if (mimePatch && updateEntity && !isEntityLocked(fileRow)) {
					void Promise.resolve(updateEntity(fileId, mimePatch)).catch((error: unknown) => {
						console.warn(`[books] file label heal failed: ${(error as Error).message}`);
					});
				}
				if (book.format !== format) {
					writeOpened({ format });
					book = { ...book, format };
				}
				const openedBook = book;
				const rawProperties = entitiesRef.current.find((e) => e.id === openedBook.id)?.properties;
				if (format !== BookFormat.Pdf) {
					// EPUB / FB2 → `BookContent` → the same reflow reader the
					// sample uses. epub.js is only the archive/spine parser.
					const loaded = await withTimeout(loadReflowBook(bytes, kind, { parseEpub }), OPEN_TIMEOUT_MS);
					if (seq !== openSeqRef.current) return;
					const { content } = loaded;
					const persist = makePositionPersister(writeOpened, openedBook, content.spine.length);
					const handle = mountReader(stage, controls, content, {
						bookId: openedBook.id,
						initialPosition: openedBook.reading.position,
						onPositionChange: persist,
						onProgressChange: reportProgress,
					});
					readerRef.current = { dispose: handle.dispose, goTo: handle.goTo };
					setToc(tocFromContent(content));
					setStatus(ReaderStatus.Ready);
					void enrichBookFromReflow({
						loaded,
						book: openedBook,
						fileName,
						rawProperties: rawProperties ?? null,
						write: entitiesSvc ? writeOpened : null,
						covers: coversSvc,
						stillCurrent: () => seq === openSeqRef.current,
					});
					return;
				}
				const doc = await withTimeout(
					openPdfDocument(bytes).catch((error: unknown) => {
						throw new BookOpenError(BookOpenFailure.Damaged, (error as Error).message);
					}),
					OPEN_TIMEOUT_MS,
				);
				if (seq !== openSeqRef.current) {
					void doc.destroy().catch(() => {});
					return;
				}
				const port = enginePagePort(doc);
				const persist = makePositionPersister(writeOpened, openedBook, doc.numPages);
				const title = openedBook.name.length > 0 ? openedBook.name : t("app.title");
				const handle = mountPdfReader(stage, controls, title, port, {
					initialPosition: openedBook.reading.position,
					onPositionChange: persist,
					onProgressChange: reportProgress,
					onOpenLink: (url) => {
						// Route page links through the `open` intent so web URLs land
						// in the browser app (the registered `https` opener) — Books
						// holds the `intents.dispatch:open` grant the menu's Open uses.
						void rt.current?.services?.intents?.dispatch?.({ verb: "open", payload: { url } });
					},
				});
				readerRef.current = {
					dispose: handle.dispose,
					goTo: (locator) => handle.goToPage(locator.spineIndex),
				};
				setStatus(ReaderStatus.Ready);
				const outline = await resolvePdfOutline(doc);
				if (seq === openSeqRef.current) setToc(tocFromPdfOutline(outline, doc.numPages));
				void enrichBookFromPdf({
					doc,
					port,
					book: openedBook,
					rawProperties: rawProperties ?? null,
					write: entitiesSvc ? writeOpened : null,
					covers: coversSvc,
					stillCurrent: () => seq === openSeqRef.current,
				});
			} catch (error) {
				if (seq !== openSeqRef.current) return;
				console.warn(`[books] failed to open ${selectedId}: ${(error as Error).message}`);
				// A reader that threw mid-mount must not leave half a page under
				// the notice.
				readerRef.current?.dispose();
				readerRef.current = null;
				stage.replaceChildren();
				setToc([]);
				setOpenFailure({ failure: failureOf(error), name: shownName });
				setStatus(ReaderStatus.Failed);
			}
		})();

		return () => {
			openSeqRef.current++;
			readerRef.current?.dispose();
			readerRef.current = null;
		};
		// The reader is chosen from the file's bytes, which are fixed for a
		// given id, so id + nonce is the full open identity.
	}, [selectedId, openNonce, entitiesSvc]);

	// Re-arm the one-shot catch-up for each genuinely new selection (keyed on
	// `selectedId`, so an `openNonce` re-open doesn't re-arm it and re-enter the
	// loop the dedup exists to prevent).
	// biome-ignore lint/correctness/useExhaustiveDependencies: selectedId is an intentional trigger, not read in the body — re-arm the one-shot on each new selection
	useEffect(() => {
		caughtUpRef.current = null;
	}, [selectedId]);

	// A vault book that wasn't in the snapshot at open time (launched by id
	// before the first snapshot landed) opens once the shelf catches up.
	useEffect(() => {
		if (status !== ReaderStatus.Loading || selectedId === null || isSample) return;
		if (readerRef.current) return;
		if (caughtUpRef.current === selectedId) return;
		if (books.some((b) => b.id === selectedId)) {
			caughtUpRef.current = selectedId;
			setOpenNonce((n) => n + 1);
		}
	}, [books, status, selectedId, isSample]);

	// EVERY property write in this app funnels through here — the inspector
	// cells, the header's Lock toggle, the page-turn persister and the PDF
	// metadata backfill — and the gate that decides them lives in
	// `logic/book-writes.ts`, where it is unit-tested against real patches.
	const patchBook = useCallback(
		(patch: Record<string, unknown>) => {
			writeBookPatch(
				{
					bookId: selectedId,
					sample: selectedId === SAMPLE_BOOK_ID,
					locked: lockedRef.current,
					update: entitiesSvc?.update?.bind(entitiesSvc),
				},
				patch,
			);
		},
		[entitiesSvc, selectedId],
	);
	patchBookRef.current = patchBook;

	const removeBook = useCallback(() => {
		// The refusal lives INSIDE `removeBookEntity`, ahead of the delete it
		// owns — a locked book refuses a write with no patch to exempt.
		const removed = removeBookEntity({
			bookId: selectedId,
			sample: selectedId === SAMPLE_BOOK_ID,
			locked: lockedRef.current,
			remove: entitiesSvc?.delete?.bind(entitiesSvc),
		});
		if (!removed) return;
		openBook(null);
	}, [entitiesSvc, selectedId, openBook]);

	// A library row's menu acts on THAT book, not the open one, through the
	// same gates: its own lock decides, read off its own vault row.
	const bookLocked = useCallback(
		(id: string) => isEntityLocked(bookRows.find((entity) => entity.id === id)),
		[bookRows],
	);
	const removeOtherBook = useCallback(
		(id: string) =>
			removeBookEntity({
				bookId: id,
				sample: id === SAMPLE_BOOK_ID,
				locked: bookLocked(id),
				remove: entitiesSvc?.delete?.bind(entitiesSvc),
			}),
		[entitiesSvc, bookLocked],
	);
	const toggleOtherLock = useCallback(
		(id: string) => {
			const wasLocked = bookLocked(id);
			writeBookPatch(
				{
					bookId: id,
					sample: id === SAMPLE_BOOK_ID,
					locked: wasLocked,
					update: entitiesSvc?.update?.bind(entitiesSvc),
				},
				lockTogglePatch(wasLocked),
			);
		},
		[entitiesSvc, bookLocked],
	);

	// Import a book: pick one-or-more EPUB/PDF files, seal each into the
	// encrypted asset store (`files.import` — bytes never cross IPC on the
	// picker path), then write a `File/v1` + a `Book/v1` pointing at it.
	// Opens the last-imported book so the user lands on what they just added.
	const importBook = useCallback(async () => {
		setImportError(null);
		const filesSvc = rt.current?.services?.files;
		const create = entitiesSvc?.create;
		if (!filesSvc?.requestOpen || !filesSvc.import || !create) {
			console.warn("[books] import unavailable: no files service");
			setImportError(t("import.unavailable"));
			return;
		}
		let handles: readonly { handleId: string; displayName: string }[];
		try {
			handles = await filesSvc.requestOpen({
				title: t("import.dialogTitle"),
				filters: [{ name: t("import.fileKind"), extensions: IMPORT_EXTENSIONS }],
				multi: true,
			});
		} catch (error) {
			console.warn(`[books] import picker failed: ${(error as Error).message}`);
			setImportError(t("import.pickerFailed"));
			return;
		}
		if (handles.length === 0) return;

		let lastBookId: string | null = null;
		const failed: string[] = [];
		for (const handle of handles) {
			const format = formatFromName(handle.displayName);
			if (!format) {
				failed.push(handle.displayName);
				continue;
			}
			try {
				const reply = await filesSvc.import({ handle });
				const fileEntity = await create(FILE_ENTITY_TYPE, fileRecordFromImport(reply));
				const fileId = createdEntityId(fileEntity);
				if (!fileId) throw new Error("created file has no id");
				const bookId = `bk_${crypto.randomUUID()}`;
				const record = bookRecordFromImport({
					id: bookId,
					fileId,
					title: titleFromName(handle.displayName),
					format,
					now: Date.now(),
				});
				await create(BOOK_ENTITY_TYPE, record as unknown as Record<string, unknown>, bookId);
				lastBookId = bookId;
			} catch (error) {
				console.warn(
					`[books] ${t("import.failed", { name: handle.displayName })}: ${(error as Error).message}`,
				);
				failed.push(handle.displayName);
			}
		}
		if (lastBookId) openBook(lastBookId);
		// Only surface failures when nothing landed — a partial multi-import
		// that opened at least one book shouldn't nag about the rest.
		if (!lastBookId && failed.length > 0) {
			setImportError(t("import.failed", { name: failed.join(", ") }));
		}
	}, [entitiesSvc, openBook]);

	const canImport = Boolean(rt.current?.services?.files?.import && entitiesSvc?.create);

	const navigateTo = useCallback((locator: Locator) => {
		readerRef.current?.goTo(locator);
	}, []);

	const subject = useMemo(() => {
		if (!selectedBook) return null;
		if (isSample) return { id: SAMPLE_BOOK_ID, properties: {} };
		const raw = bookRows.find((e) => e.id === selectedBook.id);
		return { id: selectedBook.id, properties: raw?.properties ?? {} };
	}, [selectedBook, isSample, bookRows]);

	// Lock-5(b) — the fleet's synced read-only lock. Books' existing `readOnly`
	// only ever meant "this is the built-in sample", so a book the user LOCKED
	// stayed fully editable; these are two different questions and the inspector
	// now ORs them.
	const locked = isEntityLocked(subject);
	// `patchBook` is declared above this point (it feeds the inspector), so it
	// reads the lock through a ref rather than closing over a value that does
	// not exist yet.
	lockedRef.current = locked;
	// The toggle is not a side door: it persists through the SAME gated
	// `patchBook` every other write uses, which lets the lock-flip past
	// precisely because it is the whole patch. A toggle that called
	// `entities.update` directly was how Books' guard came to be untested —
	// the only test that "proved" the lock could pass with the gate deleted.
	const toggleLock = useCallback(() => patchBook(lockTogglePatch(locked)), [patchBook, locked]);

	const menuContext = useCallback((): OpenObjectMenuOptions | null => {
		if (!selectedBook || isSample) return null;
		return {
			...bookMenuOptions(selectedBook, rt.current),
			locked,
			onToggleLock: toggleLock,
			// The header ⋯ acts on the book already open in this window, so
			// "Open" would re-open the current view (a no-op) — drop it.
			omitOpen: true,
			onRemove: removeBook,
		};
	}, [selectedBook, isSample, removeBook, locked, toggleLock]);

	const libraryRowMenu = useCallback(
		(book: Book): OpenObjectMenuOptions | null => {
			if (book.id === SAMPLE_BOOK_ID) return null;
			if (book.id === selectedId) return menuContext();
			return {
				...bookMenuOptions(book, rt.current),
				locked: bookLocked(book.id),
				onToggleLock: () => toggleOtherLock(book.id),
				onRemove: () => {
					removeOtherBook(book.id);
				},
			};
		},
		[selectedId, menuContext, bookLocked, toggleOtherLock, removeOtherBook],
	);

	// Library view-level actions the ⋯ always offers, independent of a selected
	// book — so the trailing overflow is never inert in the default library
	// state (F-249). Mirrors Graph's view-actions ⋯ pattern: shown as object-menu
	// extra items when a book is bound, and as the whole menu when none is.
	const libraryViewActions = useCallback((): ObjectMenuExtraItem[] => {
		const items: ObjectMenuExtraItem[] = [];
		if (canImport) {
			items.push({
				id: "import-book",
				label: t("library.importBook"),
				icon: IconName.Plus,
				run: () => void importBook(),
			});
		}
		items.push({
			id: "toggle-library",
			label: showLibrary ? t("library.hide") : t("library.show"),
			icon: IconName.View,
			run: () => setShowLibrary((v) => !v),
		});
		return items;
	}, [canImport, importBook, showLibrary]);

	const headerMoreRef = useRef<HTMLButtonElement>(null);
	useEffect(() => closeObjectMenu, []);
	const openHeaderMenu = useCallback(() => {
		const el = headerMoreRef.current;
		if (!el) return;
		const r = el.getBoundingClientRect();
		const point = { x: r.left, y: r.bottom + 4 };
		const viewActions = libraryViewActions();
		const ctx = menuContext();
		if (ctx) {
			void openObjectMenu(point, {
				...ctx,
				extraItems: [...(ctx.extraItems ?? []), ...viewActions],
				anchor: el,
				align: MenuAlign.End,
			});
			return;
		}
		openAnchoredMenu(
			point,
			viewActions.map((a) => ({
				label: a.label,
				onSelect: a.run,
				...(a.icon ? { icon: a.icon } : {}),
			})),
			{ menuLabel: t("menu.more"), anchor: el, align: MenuAlign.End },
		);
	}, [libraryViewActions, menuContext]);

	const title = selectedBook ? selectedBook.name || t("library.sampleName") : t("app.title");

	return (
		<div className="books-shell">
			<header className="app-header">
				<div className="app-header__left">
					<NavButtons history={nav} onNavigate={applyLocation} />
					<ObjectMenuTrigger context={menuContext} moreActionsLabel={t("menu.more")} noMoreButton>
						<h1 className="app-header__title">{title}</h1>
					</ObjectMenuTrigger>
					{isSample ? <span className="books__preview-badge">{t("reader.previewBadge")}</span> : null}
				</div>
				<div className="app-header__right">
					{bookPeers.length > 0 && <PresenceStack peers={bookPeers} />}
					{canImport ? (
						<button
							type="button"
							className="header-icon-btn"
							onClick={() => void importBook()}
							aria-label={t("library.importBook")}
							data-bs-tooltip={t("library.importBook")}
						>
							<Icon name={IconName.Plus} size={16} />
						</button>
					) : null}
					<span className="books__reader-controls" ref={controlsRef} />
					{selectedBook && !isSample ? (
						<LockButton
							locked={locked}
							onToggle={toggleLock}
							lockLabel={t("menu.lock")}
							unlockLabel={t("menu.unlock")}
						/>
					) : null}
					<PanelToggleButton
						side={PanelSide.Left}
						open={showLibrary}
						onClick={() => setShowLibrary((v) => !v)}
						labels={{ show: t("library.show"), hide: t("library.hide") }}
						controls="books-library"
					/>
					<PanelToggleButton
						side={PanelSide.Right}
						open={showInspector}
						onClick={() =>
							setShowInspector((v) => {
								writeInspectorPref(!v);
								return !v;
							})
						}
						labels={{ show: t("inspector.show"), hide: t("inspector.hide") }}
						disabled={!selectedBook}
						{...(selectedBook ? {} : { hint: t("inspector.disabledHint") })}
					/>
					<button
						ref={headerMoreRef}
						type="button"
						className="bs-object-menu__more"
						aria-haspopup="menu"
						aria-label={t("menu.more")}
						data-bs-tooltip={t("menu.more")}
						onClick={openHeaderMenu}
					>
						<span className="bs-object-menu__more-dot" />
						<span className="bs-object-menu__more-dot" />
						<span className="bs-object-menu__more-dot" />
					</button>
				</div>
			</header>
			<div
				className="books__layout"
				data-library-open={showLibrary ? "true" : "false"}
				data-inspector-open={selectedBook && subject && showInspector ? "true" : "false"}
			>
				<LibraryPanel
					books={shelf}
					selectedId={selectedId}
					open={libraryAutoHide.visible}
					autoHide={libraryAutoHide.panelProps}
					onSelect={openBook}
					menuFor={libraryRowMenu}
					importError={importError}
					onDismissError={() => setImportError(null)}
				/>
				{libraryAutoHide.edgeProps && <div {...libraryAutoHide.edgeProps} />}
				<div className="books__content">
					<main className="books" ref={stageRef} />
					{status !== ReaderStatus.Ready ? (
						<div className="books__placeholder">
							<ReaderNotice
								status={status}
								openFailure={openFailure}
								hasBooks={books.length > 0}
								usingVault={usingVault}
								onImport={canImport ? importBook : undefined}
							/>
						</div>
					) : null}
				</div>
				{selectedBook && subject ? (
					<BookInspector
						book={selectedBook}
						subject={subject}
						toc={toc}
						open={showInspector}
						readOnly={isSample || locked}
						onPatch={patchBook}
						onNavigate={navigateTo}
						onClose={() => {
							writeInspectorPref(false);
							setShowInspector(false);
						}}
					/>
				) : null}
			</div>
		</div>
	);
}

function ReaderNotice({
	status,
	openFailure,
	hasBooks,
	usingVault,
	onImport,
}: {
	status: ReaderStatus;
	openFailure: OpenFailure | null;
	hasBooks: boolean;
	usingVault: boolean;
	onImport?: (() => void) | undefined;
}): ReactElement {
	// Loading is a momentary state on every book open — a flashing glyph chip
	// reads worse than a quiet line, so it stays plain text.
	if (status === ReaderStatus.Loading) {
		return <p className="books__notice-text">{t("reader.loading")}</p>;
	}
	if (status === ReaderStatus.Failed) {
		const name = openFailure?.name ?? "";
		return (
			<EmptyState
				icon={IconName.Warning}
				title={name ? t("reader.failed.title", { name }) : t("reader.loadFailed")}
				hint={t(FAILURE_HINT_KEYS[openFailure?.failure ?? BookOpenFailure.Missing])}
			/>
		);
	}
	if (status === ReaderStatus.EpubPending) {
		return (
			<EmptyState
				icon={IconName.View}
				title={t("reader.epubPendingTitle")}
				hint={t("reader.epubPending")}
			/>
		);
	}
	if (usingVault && !hasBooks) {
		return (
			<EmptyState
				icon={IconName.View}
				title={t("reader.emptyLibraryTitle")}
				hint={t("reader.emptyLibraryHint")}
				action={
					onImport ? (
						<button type="button" className="bs-btn" data-bs-primary onClick={onImport}>
							<Icon name={IconName.Download} size={16} />
							{t("library.importBook")}
						</button>
					) : undefined
				}
			/>
		);
	}
	return <EmptyState icon={IconName.View} title={t("reader.empty")} hint={t("reader.none")} />;
}
