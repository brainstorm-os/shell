/**
 * Person sidebar — the persistent left panel of the two-pane layout (the
 * Tasks / Notes / Journal convention): search, an "Upcoming birthdays"
 * section, and the grouped contact list, all one `<SidebarGrid>`. Selecting a
 * row drives the detail pane on the right; every row also carries the shared
 * object menu (right-click + hover ⋯) so Open / Delete are reachable from the
 * list.
 */

import { EmptyState } from "@brainstorm-os/sdk/empty-state";
import { SidebarGrid, type SidebarGridSection } from "@brainstorm-os/sdk/fancy-grid";
import "@brainstorm-os/sdk/fancy-grid/sidebar-grid.css";
import { Icon, IconName } from "@brainstorm-os/sdk/icon";
import type { ObjectMenuContext } from "@brainstorm-os/sdk/object-menu";
import type { AutoHidePanelProps } from "@brainstorm-os/sdk/panel-toggle";
import { Searchbar } from "@brainstorm-os/sdk/searchbar";
import { openSelectMenu } from "@brainstorm-os/sdk/select-menu";
import "@brainstorm-os/sdk/select-menu.css";
import { useCallback, useMemo, useRef, useState } from "react";
import { type ContactsI18nKey, plural, t } from "../i18n";
import { type NextBirthday, isBirthdaySoon, nextBirthday } from "../logic/birthday";
import {
	CONTACTS_GROUPINGS,
	CONTACTS_SORTINGS,
	ContactsGrouping,
	ContactsSorting,
	type PersonViewResolvers,
	filterPersons,
	groupPersons,
	personInitials,
} from "../logic/person-view";
import type { Person } from "../types/person";

const BIRTHDAY_WINDOW_DAYS = 30;

export type PersonSidebarProps = {
	persons: Person[];
	query: string;
	now: number;
	demo: boolean;
	/** The list is on screen — pinned open, or revealed by auto-hide. */
	open: boolean;
	/** 7.15 — auto-hide overlay wiring from `useAutoHidePanel` (inert while the
	 *  sidebar is pinned or the preference is off). */
	autoHide?: AutoHidePanelProps;
	activeId: string | null;
	companyNameOf: (id: string | null) => string | null;
	grouping: ContactsGrouping;
	sorting: ContactsSorting;
	/** Shared object-menu context for a row (right-click + hover ⋯). */
	menuContextFor: (person: Person) => ObjectMenuContext;
	/** Candidate duplicate groups (F-158). Zero hides the review affordance. */
	duplicateCount: number;
	onQueryChange: (q: string) => void;
	onSelect: (id: string) => void;
	onCreate: () => void;
	onSetGrouping: (grouping: ContactsGrouping) => void;
	onSetSorting: (sorting: ContactsSorting) => void;
	onReviewDuplicates: () => void;
};

/** i18n key for each grouping axis's display label. */
const GROUP_LABEL_KEY: Record<ContactsGrouping, ContactsI18nKey> = {
	[ContactsGrouping.FirstLetter]: "list.group.firstLetter",
	[ContactsGrouping.Company]: "list.group.company",
	[ContactsGrouping.Role]: "list.group.role",
	[ContactsGrouping.None]: "list.group.none",
};

/** i18n key for each sort axis's display label. */
const SORT_LABEL_KEY: Record<ContactsSorting, ContactsI18nKey> = {
	[ContactsSorting.Name]: "list.sort.name",
	[ContactsSorting.Company]: "list.sort.company",
};

function rowSecondary(person: Person, companyName: string | null): string {
	return person.role || companyName || person.emails[0] || "";
}

function birthdayBadge(next: NextBirthday): string {
	if (next.daysUntil === 0) return t("birthday.today");
	if (next.daysUntil === 1) return t("birthday.tomorrow");
	return t("birthday.inDays", { days: next.daysUntil });
}

/** One row of the list: a person, once under their group and once more in
 *  "Upcoming birthdays" when one is near. */
type PersonEntry = {
	key: string;
	person: Person;
	birthday: NextBirthday | null;
	section: SidebarGridSection | null;
};

const BIRTHDAY_KEY_PREFIX = "b:";
const UPCOMING_SECTION = "upcoming";
const ALL_SECTION = "all";
const ROW_HEIGHT = 46;

const entryKey = (entry: PersonEntry): string => entry.key;
const entryTitle = (entry: PersonEntry): string => entry.person.name;
const entrySection = (entry: PersonEntry): SidebarGridSection =>
	entry.section ?? { id: ALL_SECTION, label: "" };

type AxisPickerProps<T extends string> = {
	axes: readonly T[];
	active: T;
	leadingIcon: IconName;
	labelKeyOf: (axis: T) => ContactsI18nKey;
	captionKey: Extract<ContactsI18nKey, "list.groupBy" | "list.sortBy">;
	menuLabelKey: Extract<ContactsI18nKey, "list.groupBy.menuLabel" | "list.sortBy.menuLabel">;
	onSet: (axis: T) => void;
};

// Group/Sort triggers on the shared `.bs-select` face (POLISH-DSN-4): one
// boxed trigger face for every "pick one of N" toolbar control, matching the
// Files toolbar. A leading glyph tells the two axes apart; the visible
// caption is just the active axis value so both triggers fit two-up on one
// sidebar row — the "Group by / Sort by" phrasing carries in the tooltip,
// the aria-label and the menu label.
function AxisPicker<T extends string>({
	axes,
	active,
	leadingIcon,
	labelKeyOf,
	captionKey,
	menuLabelKey,
	onSet,
}: AxisPickerProps<T>): React.ReactElement {
	const buttonRef = useRef<HTMLButtonElement>(null);
	const fullCaption = t(captionKey, { axis: t(labelKeyOf(active)) });
	return (
		<button
			ref={buttonRef}
			type="button"
			className="bs-select bs-select--sm contacts-list__control"
			aria-haspopup="menu"
			aria-label={fullCaption}
			data-bs-tooltip={fullCaption}
			onClick={() => {
				const button = buttonRef.current;
				if (!button) return;
				// The SHARED select opener, not a hand-built anchored menu. Passing
				// the check as the LEADING icon (what this did before) leaves every
				// unselected row with an empty gutter, so nothing aligns and the
				// popup collapses to the width of its longest label. `openSelectMenu`
				// reserves the gutter on every row and gives the popup a readable
				// floor — the same face every other "pick one of N" control wears.
				openSelectMenu({
					anchor: button,
					menuLabel: t(menuLabelKey),
					value: active,
					options: axes.map((axis) => ({ value: axis, label: t(labelKeyOf(axis)) })),
					onSelect: (next) => onSet(next),
				});
			}}
		>
			<Icon name={leadingIcon} size={14} />
			<span className="bs-select__value">{t(labelKeyOf(active))}</span>
			<Icon name={IconName.CaretDown} size={12} className="bs-select__caret" />
		</button>
	);
}

export function PersonSidebar({
	persons,
	query,
	now,
	demo,
	open,
	autoHide,
	activeId,
	companyNameOf,
	grouping,
	sorting,
	menuContextFor,
	duplicateCount,
	onQueryChange,
	onSelect,
	onCreate,
	onSetGrouping,
	onSetSorting,
	onReviewDuplicates,
}: PersonSidebarProps): React.ReactElement {
	const filtered = useMemo(() => filterPersons(persons, query), [persons, query]);
	const resolvers = useMemo<PersonViewResolvers>(
		() => ({ companyName: companyNameOf }),
		[companyNameOf],
	);
	const groups = useMemo(
		() =>
			groupPersons(filtered, grouping, sorting, resolvers, {
				otherLetter: t("list.group.other"),
				noCompany: t("list.group.noCompany"),
				noRole: t("list.group.noRole"),
			}),
		[filtered, grouping, sorting, resolvers],
	);

	const upcoming = useMemo(() => {
		if (query.trim()) return [];
		return persons
			.map((person) => ({ person, next: nextBirthday(person.birthday, now) }))
			.filter((row): row is { person: Person; next: NextBirthday } =>
				isBirthdaySoon(row.next, BIRTHDAY_WINDOW_DAYS),
			)
			.sort((a, b) => a.next.daysUntil - b.next.daysUntil);
	}, [persons, now, query]);

	const entries = useMemo<PersonEntry[]>(() => {
		const withHeadings = upcoming.length > 0 || groups.some((group) => group.label);
		const out: PersonEntry[] = upcoming.map(({ person, next }) => ({
			key: `${BIRTHDAY_KEY_PREFIX}${person.id}`,
			person,
			birthday: next,
			section: { id: UPCOMING_SECTION, label: t("list.upcomingBirthdays") },
		}));
		for (const group of groups) {
			const section = withHeadings
				? { id: `g:${group.key}`, label: group.label || t("list.people") }
				: null;
			for (const person of group.persons) {
				out.push({ key: person.id, person, birthday: null, section });
			}
		}
		return out;
	}, [upcoming, groups]);
	const sectioned = entries[0]?.section != null;
	const personOf = useMemo(() => new Map(entries.map((e) => [e.key, e.person.id])), [entries]);

	// The open contact can sit on two rows (its group and its birthday); the
	// one the user picked keeps the highlight.
	const [pickedKey, setPickedKey] = useState<string | null>(null);
	const currentKey =
		pickedKey && activeId && personOf.get(pickedKey) === activeId ? pickedKey : activeId;
	const openEntry = useCallback(
		(key: string) => {
			setPickedKey(key);
			const personId = personOf.get(key);
			if (personId) onSelect(personId);
		},
		[personOf, onSelect],
	);
	const entryMenu = useCallback(
		(entry: PersonEntry) => menuContextFor(entry.person),
		[menuContextFor],
	);
	const renderEntry = useCallback(
		(entry: PersonEntry) => {
			const { person, birthday } = entry;
			const secondary = birthday
				? birthdayBadge(birthday)
				: rowSecondary(person, companyNameOf(person.companyId));
			return (
				<div className="contacts-row" data-entity-id={person.id}>
					<span
						className={
							birthday ? "contacts-row__avatar contacts-row__avatar--soft" : "contacts-row__avatar"
						}
						aria-hidden="true"
					>
						{personInitials(person.name) || <Icon name={IconName.Entity} size={16} />}
					</span>
					<span className="contacts-row__text">
						<span className="contacts-row__name">{person.name || t("row.noName")}</span>
						{secondary && <span className="contacts-row__secondary">{secondary}</span>}
					</span>
					{birthday && <Icon name={IconName.KindDate} size={14} />}
				</div>
			);
		},
		[companyNameOf],
	);

	return (
		<aside
			{...autoHide}
			id="contacts-sidebar"
			className="contacts__sidebar"
			aria-label={t("sidebar.region")}
			aria-hidden={!open}
			inert={!open ? true : undefined}
		>
			<div className="contacts-list__search">
				<Searchbar
					value={query}
					onChange={onQueryChange}
					placeholder={t("list.search.placeholder")}
					ariaLabel={t("list.search.aria")}
					clearLabel={t("list.search.clear")}
				/>
			</div>

			<div className="contacts-list__controls">
				<AxisPicker
					axes={CONTACTS_GROUPINGS}
					active={grouping}
					leadingIcon={IconName.KindMultiSelect}
					labelKeyOf={(axis) => GROUP_LABEL_KEY[axis]}
					captionKey="list.groupBy"
					menuLabelKey="list.groupBy.menuLabel"
					onSet={onSetGrouping}
				/>
				<AxisPicker
					axes={CONTACTS_SORTINGS}
					active={sorting}
					leadingIcon={IconName.KindText}
					labelKeyOf={(axis) => SORT_LABEL_KEY[axis]}
					captionKey="list.sortBy"
					menuLabelKey="list.sortBy.menuLabel"
					onSet={onSetSorting}
				/>
			</div>

			{duplicateCount > 0 && (
				<button
					type="button"
					className="contacts-list__dups"
					data-testid="contacts-dups-open"
					aria-label={plural(
						duplicateCount,
						"duplicates.button.aria.one",
						"duplicates.button.aria.other",
						{ count: duplicateCount },
					)}
					onClick={onReviewDuplicates}
				>
					<Icon name={IconName.Copy} size={14} />
					<span>{t("duplicates.button", { count: duplicateCount })}</span>
					<span className="contacts-list__dups-cta">{t("duplicates.group.review")}</span>
				</button>
			)}

			{demo && <p className="contacts-list__banner">{t("demo.banner")}</p>}

			<SidebarGrid
				id="contacts-sidebar"
				label={t("sidebar.region")}
				records={entries}
				getId={entryKey}
				getTitle={entryTitle}
				render={renderEntry}
				rowHeight={ROW_HEIGHT}
				sectionOf={sectioned ? entrySection : undefined}
				currentId={currentKey}
				onOpen={openEntry}
				recordMenu={entryMenu}
				moreActionsLabel={t("detail.menu.more")}
				emptyState={
					persons.length === 0 ? (
						<EmptyState
							icon={IconName.AddressBook}
							title={t("list.empty.title")}
							hint={t("list.empty.blurb")}
							action={
								<button
									type="button"
									className="bs-btn"
									data-bs-primary=""
									onClick={onCreate}
									data-testid="contacts-empty-new"
								>
									{t("list.new")}
								</button>
							}
						/>
					) : (
						<p className="contacts-list__no-results">{t("list.noResults", { query })}</p>
					)
				}
			/>
		</aside>
	);
}
