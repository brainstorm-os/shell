// @vitest-environment jsdom
/**
 * Mounting a Files surface that draws through `@react-fancy-grid/core` in
 * jsdom: inside the menu runtime the app's root provides. Pair it with
 * `stubGridLayout()` from `@brainstorm-os/sdk/fancy-grid/testing`.
 */

import { BrainstormMenuProvider } from "@brainstorm-os/sdk/menus";
import { type ReactNode, act } from "react";
import { type Root, createRoot } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export type GridHandle = {
	container: HTMLDivElement;
	rerender(node: ReactNode): Promise<void>;
	unmount(): Promise<void>;
};

const mounted = new Set<GridHandle>();

/** Call from `afterEach`, so a failed test's tree never leaks into the next. */
export async function unmountGrids(): Promise<void> {
	for (const handle of Array.from(mounted)) await handle.unmount();
}

export async function mountGrid(node: ReactNode): Promise<GridHandle> {
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root: Root = createRoot(container);
	const render = async (next: ReactNode) => {
		await act(async () => {
			root.render(<BrainstormMenuProvider>{next}</BrainstormMenuProvider>);
		});
	};
	await render(node);
	const handle: GridHandle = {
		container,
		rerender: render,
		unmount: async () => {
			if (!mounted.delete(handle)) return;
			await act(async () => root.unmount());
			container.remove();
		},
	};
	mounted.add(handle);
	return handle;
}

export async function settle(): Promise<void> {
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
}

/** A grid's record rows, in display order (header and detail rows left out). */
export function gridRows(root: ParentNode): HTMLElement[] {
	return Array.from(root.querySelectorAll<HTMLElement>('[role="row"][data-line]'));
}

export function gridCell(row: Element | undefined, key: string): HTMLElement | null {
	return row?.querySelector<HTMLElement>(`[data-key="${key}"]`) ?? null;
}
