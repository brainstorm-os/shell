// @vitest-environment jsdom
/**
 * The contact sidebar on `<SidebarGrid>` (Grid-5): group headings per axis,
 * the "Upcoming birthdays" section ahead of them, the open contact marked on
 * the row the user picked, and the empty / no-results states.
 */

import { stubGridLayout } from "@brainstorm-os/sdk/fancy-grid/testing";
import { BrainstormMenuProvider } from "@brainstorm-os/sdk/menus";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ContactsGrouping, ContactsSorting } from "../logic/person-view";
import type { Person } from "../types/person";
import { PersonSidebar, type PersonSidebarProps } from "./person-list";

vi.mock("@brainstorm-os/sdk/object-menu", () => ({
	openObjectMenu: vi.fn(async () => {}),
	closeObjectMenu: vi.fn(),
	ObjectMenuMoreButton: () => null,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = 86_400_000;
const NOW = new Date(2026, 5, 15, 12).getTime();

function person(id: string, name: string, extra: Partial<Person> = {}): Person {
	return {
		id,
		name,
		emails: [],
		phones: [],
		companyId: null,
		role: "",
		birthday: null,
		anniversary: null,
		linkIds: [],
		bio: "",
		icon: null,
		cover: null,
		locked: false,
		...extra,
	};
}

const PEOPLE = [
	person("p1", "Ada Lovelace", { role: "Engineer" }),
	person("p2", "Alan Turing", { birthday: new Date(1990, 5, 17).getTime() }),
	person("p3", "Grace Hopper", { role: "Admiral" }),
];

let restoreLayout: () => void;
let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
	restoreLayout = stubGridLayout();
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe(): void {}
			unobserve(): void {}
			disconnect(): void {}
		},
	);
});

afterAll(() => {
	restoreLayout();
	vi.unstubAllGlobals();
});

afterEach(() => {
	act(() => root?.unmount());
	host?.remove();
	root = null;
	host = null;
});

function props(overrides: Partial<PersonSidebarProps> = {}): PersonSidebarProps {
	return {
		persons: PEOPLE,
		query: "",
		now: NOW,
		demo: false,
		open: true,
		activeId: null,
		companyNameOf: () => null,
		grouping: ContactsGrouping.FirstLetter,
		sorting: ContactsSorting.Name,
		menuContextFor: () => null,
		duplicateCount: 0,
		onQueryChange: vi.fn(),
		onSelect: vi.fn(),
		onCreate: vi.fn(),
		onSetGrouping: vi.fn(),
		onSetSorting: vi.fn(),
		onReviewDuplicates: vi.fn(),
		...overrides,
	};
}

function render(p: PersonSidebarProps): HTMLDivElement {
	if (!host) {
		host = document.createElement("div");
		document.body.appendChild(host);
		root = createRoot(host);
	}
	act(() =>
		root?.render(
			<BrainstormMenuProvider>
				<PersonSidebar {...p} />
			</BrainstormMenuProvider>,
		),
	);
	return host;
}

function headings(el: HTMLElement): string[] {
	return [...el.querySelectorAll(".fg-group-toggle")].map((h) =>
		(h.textContent ?? "").replace(/\d+$/, ""),
	);
}

function rows(el: HTMLElement): HTMLElement[] {
	return [...el.querySelectorAll<HTMLElement>(".fg-list-row")];
}

function rowNames(el: HTMLElement): string[] {
	return rows(el).map((r) => r.querySelector(".contacts-row__name")?.textContent ?? "");
}

describe("PersonSidebar", () => {
	it("lists upcoming birthdays first, then the letter groups", () => {
		const el = render(props());
		expect(headings(el)).toEqual(["Upcoming birthdays", "A", "G"]);
		expect(rowNames(el)).toEqual(["Alan Turing", "Ada Lovelace", "Alan Turing", "Grace Hopper"]);
		expect(rows(el)[0]?.querySelector(".contacts-row__secondary")?.textContent).toBe(
			"Birthday in 2 days",
		);
	});

	it("is a flat list when ungrouped and no birthday is near", () => {
		const el = render(props({ grouping: ContactsGrouping.None, now: NOW + 30 * DAY }));
		expect(headings(el)).toEqual([]);
		expect(rowNames(el)).toEqual(["Ada Lovelace", "Alan Turing", "Grace Hopper"]);
	});

	it("files the rest under People when ungrouped beside upcoming birthdays", () => {
		const el = render(props({ grouping: ContactsGrouping.None }));
		expect(headings(el)).toEqual(["Upcoming birthdays", "People"]);
	});

	it("groups by role with the no-role bucket last", () => {
		const el = render(props({ grouping: ContactsGrouping.Role, now: NOW + 30 * DAY }));
		expect(headings(el)).toEqual(["Admiral", "Engineer", "No role"]);
	});

	it("opens the contact behind either of its rows and marks the row picked", () => {
		const onSelect = vi.fn();
		const el = render(props({ onSelect }));
		const birthdayRow = rows(el)[0];
		act(() => birthdayRow?.querySelector<HTMLElement>(".contacts-row")?.click());
		expect(onSelect).toHaveBeenCalledWith("p2");
		render(props({ onSelect, activeId: "p2" }));
		const marked = rows(el).filter((r) => r.getAttribute("aria-current") === "true");
		expect(marked).toHaveLength(1);
		expect(marked[0]).toBe(rows(el)[0]);
	});

	it("marks the contact's group row when it was opened from elsewhere", () => {
		const el = render(props({ activeId: "p2" }));
		const marked = rows(el).filter((r) => r.getAttribute("aria-current") === "true");
		expect(marked).toHaveLength(1);
		expect(marked[0]).toBe(rows(el)[2]);
	});

	it("drops the birthday section while searching", () => {
		const el = render(props({ query: "ada" }));
		expect(headings(el)).toEqual(["A"]);
		expect(rowNames(el)).toEqual(["Ada Lovelace"]);
	});

	it("says nothing matched a search", () => {
		const el = render(props({ query: "zzz" }));
		expect(el.querySelector(".contacts-list__no-results")?.textContent).toContain("zzz");
	});

	it("offers New contact from the empty address book", () => {
		const onCreate = vi.fn();
		const el = render(props({ persons: [], onCreate }));
		act(() => el.querySelector<HTMLButtonElement>('[data-testid="contacts-empty-new"]')?.click());
		expect(onCreate).toHaveBeenCalled();
	});
});
