/**
 * Test helper for fancy-grid views under jsdom / happy-dom. Those lay nothing
 * out, so every box is 0×0 and the grid's virtualisers draw no rows. This
 * gives the grid's scroll containers a viewport and every other element a
 * small size. Call once at the top of a test file.
 */

const SCROLLERS = ".fg-scroller, .fg-board-scroller, .fg-board-body, .fg-timeline-scroll";

export function stubGridLayout(): void {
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
}
