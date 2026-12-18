// @vitest-environment jsdom
/**
 * Tiny React test harness — `createRoot` + async `act`, mirroring the
 * react-yjs suite (no @testing-library dependency), inside the menu runtime the
 * app's root mounts. `renderInto` mounts a
 * node and returns the container + an `unmount`; `flush` lets effects /
 * microtask-coalesced state settle before assertions.
 */

import { BrainstormMenuProvider } from "@brainstorm-os/sdk/menus";
import { type ReactNode, act } from "react";
import { type Root, createRoot } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no `Element#scrollTo` and only logs for `window.scrollTo`; the
// fancy-grid tables scroll both when they mount.
if (typeof Element !== "undefined") {
	Element.prototype.scrollTo ??= () => {};
	window.scrollTo = () => {};
}

export type RenderHandle = {
	container: HTMLDivElement;
	root: Root;
	unmount(): Promise<void>;
	rerender(node: ReactNode): Promise<void>;
};

export async function renderInto(node: ReactNode): Promise<RenderHandle> {
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	await act(async () => {
		root.render(<BrainstormMenuProvider>{node}</BrainstormMenuProvider>);
	});
	return {
		container,
		root,
		rerender: async (next) => {
			await act(async () => {
				root.render(<BrainstormMenuProvider>{next}</BrainstormMenuProvider>);
			});
		},
		unmount: async () => {
			await act(async () => root.unmount());
			container.remove();
		},
	};
}

export async function flush(): Promise<void> {
	await act(async () => {
		await Promise.resolve();
	});
}

/**
 * Drive a React-controlled `<input>` / `<textarea>` from a test. React tracks
 * the element's value via a private setter, so assigning `el.value` then
 * dispatching a raw `input` event is silently ignored — we must call the
 * prototype's native value setter first so React sees the change.
 */
export async function typeInto(
	el: HTMLInputElement | HTMLTextAreaElement,
	value: string,
): Promise<void> {
	const proto =
		el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
	const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
	setter?.call(el, value);
	await act(async () => {
		el.dispatchEvent(new Event("input", { bubbles: true }));
	});
}

/** A fancy-grid table's record rows, in display order (header and detail rows left out). */
export function gridRows(root: ParentNode): HTMLElement[] {
	return Array.from(root.querySelectorAll<HTMLElement>('[role="row"][data-line]'));
}

/** One cell of a grid record row, by its property key. */
export function gridCell(row: Element | undefined, key: string): HTMLElement | null {
	return row?.querySelector<HTMLElement>(`[data-key="${key}"]`) ?? null;
}
