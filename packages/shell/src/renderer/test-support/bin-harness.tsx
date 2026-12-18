/**
 * Mounts `<Bin>` over a stubbed `window.brainstorm.bin` bridge for the Bin
 * keyboard + selection tests. Import after `data-grid-dom` (its layout shim
 * lets the grid draw rows under happy-dom).
 */

import { getEscapeStack, installEscapeHandler } from "@brainstorm-os/sdk/a11y";
import { MenuProvider } from "@react-fancy-menus/core";
import { MotionGlobalConfig } from "framer-motion";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { type Mock, vi } from "vitest";
import { Bin } from "../bin/bin";

// happy-dom's Web Animations stub rejects every animation framer-motion starts
// with an unhandled AbortError on unmount; the tests don't read motion.
MotionGlobalConfig.skipAnimations = true;

export const BIN_ITEMS = [
	{ id: "i1", type: "note", title: "Alpha", icon: null, deletedAt: 1_700_000_300_000 },
	{ id: "i2", type: "note", title: "Bravo", icon: null, deletedAt: 1_700_000_100_000 },
	{ id: "i3", type: "note", title: "Charlie", icon: null, deletedAt: 1_700_000_200_000 },
];

export type BinHarness = {
	host: HTMLDivElement;
	onClose: Mock<() => void>;
	restore: Mock<(id: string) => Promise<boolean>>;
	purge: Mock<(id: string) => Promise<boolean>>;
	empty: Mock<() => Promise<number>>;
	grid: () => HTMLElement | null;
	rows: () => HTMLElement[];
	press: (target: EventTarget | null, key: string) => Promise<void>;
	button: (label: string, scope?: string) => HTMLButtonElement | null;
	unmount: () => void;
};

export async function mountBin(): Promise<BinHarness> {
	const restore = vi.fn<(id: string) => Promise<boolean>>(() => Promise.resolve(true));
	const purge = vi.fn<(id: string) => Promise<boolean>>(() => Promise.resolve(true));
	const empty = vi.fn<() => Promise<number>>(() => Promise.resolve(BIN_ITEMS.length));
	(window as unknown as { brainstorm: unknown }).brainstorm = {
		bin: { list: () => Promise.resolve(BIN_ITEMS), restore, purge, empty },
		dashboard: {
			snapshot: () => Promise.resolve({ icons: {} }),
			on: () => () => undefined,
			upsertIcon: () => Promise.resolve(),
			removeIcon: () => Promise.resolve(),
		},
	};
	const host = document.createElement("div");
	document.body.appendChild(host);
	const root: Root = createRoot(host);
	const uninstallEscape = installEscapeHandler(getEscapeStack());
	const onClose = vi.fn<() => void>();
	await act(async () => {
		root.render(
			<MenuProvider>
				<Bin onClose={onClose} />
			</MenuProvider>,
		);
	});
	await act(async () => undefined);
	return {
		host,
		onClose,
		restore,
		purge,
		empty,
		grid: () => host.querySelector<HTMLElement>('[data-testid="bin-grid"] [role="grid"]'),
		rows: () => [...host.querySelectorAll<HTMLElement>('.fg-body [role="row"]')],
		press: async (target, key) => {
			await act(async () => {
				target?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
			});
			await act(async () => undefined);
		},
		button: (label, scope = "") =>
			[...host.querySelectorAll<HTMLButtonElement>(`${scope} button`)].find(
				(b) => (b.textContent ?? "").trim() === label || b.getAttribute("aria-label") === label,
			) ?? null,
		unmount: () => {
			uninstallEscape();
			act(() => root.unmount());
			host.remove();
		},
	};
}
