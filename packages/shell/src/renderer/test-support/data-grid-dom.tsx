/**
 * DOM helpers for tests that render a `<DataGrid>` under happy-dom.
 *
 * happy-dom lays nothing out, so every box is 0×0 and the grid's virtualiser
 * would draw no rows. Importing this module gives the grid's scroll container
 * a viewport and every other element a size, the same shim the library's own
 * component tests use. Wrap renders in `<MenuProvider>`: the grid registers
 * its menus there.
 */

import { MenuProvider } from "@react-fancy-menus/core";
import { type ReactNode, act } from "react";
import { type Root, createRoot } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCROLLERS = ".fg-scroller";
for (const [name, viewport, other] of [
	["offsetWidth", 1200, 280],
	["clientWidth", 1200, 280],
	["offsetHeight", 800, 100],
	["clientHeight", 800, 100],
] as const) {
	Object.defineProperty(HTMLElement.prototype, name, {
		configurable: true,
		get(this: HTMLElement) {
			return this.matches(SCROLLERS) ? viewport : other;
		},
	});
}

const mounted: Array<{ root: Root; el: HTMLElement }> = [];

export function renderGrid(node: ReactNode): {
	el: HTMLElement;
	rerender: (next: ReactNode) => void;
} {
	const el = document.createElement("div");
	document.body.append(el);
	const root = createRoot(el);
	mounted.push({ root, el });
	act(() => root.render(<MenuProvider>{node}</MenuProvider>));
	return {
		el,
		rerender: (next) => act(() => root.render(<MenuProvider>{next}</MenuProvider>)),
	};
}

/** Unmount everything `renderGrid` mounted; call from `afterEach`. */
export function cleanupGrids(): void {
	for (const { root, el } of mounted.splice(0)) {
		act(() => root.unmount());
		el.remove();
	}
}

export function clickEl(el: Element | null | undefined): void {
	if (!el) throw new Error("clickEl: element not found");
	act(() => {
		el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
		el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
	});
}

/** The text of one column, top to bottom, over the rendered body rows. */
export function columnText(root: ParentNode, key: string): string[] {
	return [...root.querySelectorAll(`.fg-body [role="row"] [data-key="${key}"]`)].map(
		(cell) => cell.textContent?.trim() ?? "",
	);
}

/** Body rows currently drawn (record rows; header excluded). */
export function bodyRows(root: ParentNode): HTMLElement[] {
	return [...root.querySelectorAll<HTMLElement>('.fg-body [role="row"]')];
}
