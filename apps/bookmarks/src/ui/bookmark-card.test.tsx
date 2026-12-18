// @vitest-environment happy-dom
/**
 * `BookmarkCard` content: the entity stamps and the thumbnail. Right-click and
 * open are the grid's (`bookmark-grids.test.tsx`).
 */

import { closeObjectMenu } from "@brainstorm-os/sdk/object-menu";
import type { OpenObjectMenuOptions } from "@brainstorm-os/sdk/object-menu";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bookmark } from "../types/bookmark";
import { BOOKMARK_ENTITY_TYPE } from "../types/bookmark";
import { BookmarkSurface } from "../types/surface";
import { BookmarkCard } from "./bookmark-card";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bookmark = (id: string): Bookmark => ({
	id,
	url: `https://example.test/${id}`,
	title: `Bookmark ${id}`,
	faviconUrl: null,
	coverImageUrl: null,
	tags: ["design"],
	savedAt: 1,
	readAt: null,
	archivedAt: null,
	colorHint: null,
	createdAt: 1,
	updatedAt: 1,
});

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
	container = document.createElement("div");
	document.body.appendChild(container);
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
	closeObjectMenu();
	document.body.replaceChildren();
});

function renderCard(menuContext: () => OpenObjectMenuOptions | null): void {
	act(() => {
		root.render(
			<BookmarkCard
				bookmark={bookmark("b")}
				surface={BookmarkSurface.Inbox}
				onOpen={() => {}}
				menuContext={menuContext}
			/>,
		);
	});
}

describe("BookmarkCard entity stamps", () => {
	it("stamps the card with the bookmark's entity id + type", () => {
		renderCard(() => null);
		const li = container.querySelector<HTMLElement>(".bookmarks__card");
		expect(li?.getAttribute("data-entity-id")).toBe("b");
		expect(li?.getAttribute("data-entity-type")).toBe(BOOKMARK_ENTITY_TYPE);
	});
});

describe("BookmarkCard thumbnail", () => {
	function renderBookmark(b: Bookmark): void {
		act(() => {
			root.render(
				<BookmarkCard
					bookmark={b}
					surface={BookmarkSurface.Inbox}
					onOpen={() => {}}
					menuContext={() => null}
				/>,
			);
		});
	}

	it("renders the bare neutral tile (no seeded-gradient swatch) when the bookmark has no cover", () => {
		renderBookmark(bookmark("b"));
		const thumb = container.querySelector(".bookmarks__card-thumb");
		expect(thumb?.classList.contains("bookmarks__card-thumb--bare")).toBe(true);
		expect(container.querySelector(".bookmarks__card-swatch")).toBeNull();
	});

	it("paints the cover swatch when the bookmark carries a captured image", () => {
		renderBookmark({ ...bookmark("c"), coverImageUrl: "https://img.test/c.png" });
		const thumb = container.querySelector(".bookmarks__card-thumb");
		expect(thumb?.classList.contains("bookmarks__card-thumb--bare")).toBe(false);
		expect(container.querySelector(".bookmarks__card-swatch")).not.toBeNull();
	});
});
