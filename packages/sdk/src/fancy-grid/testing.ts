/**
 * `@brainstorm-os/sdk/fancy-grid/testing` — for component tests only. jsdom
 * lays nothing out, so every box is 0×0 and the grid's virtualiser would
 * draw no rows. This gives the grid's scroller a viewport and every other
 * element a size, the way the package's own tests do.
 */

const SCROLLERS = ".fg-scroller";
const SIZES = [
	["offsetWidth", 320, 280],
	["clientWidth", 320, 280],
	["offsetHeight", 800, 36],
	["clientHeight", 800, 36],
] as const;

/** Install the sizes; returns a function that puts the originals back. */
export function stubGridLayout(): () => void {
	const originals = SIZES.map(
		([name]) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const,
	);
	for (const [name, viewport, other] of SIZES) {
		Object.defineProperty(HTMLElement.prototype, name, {
			configurable: true,
			get(this: HTMLElement) {
				return this.matches(SCROLLERS) ? viewport : other;
			},
		});
	}
	return () => {
		for (const [name, descriptor] of originals) {
			if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
		}
	};
}
