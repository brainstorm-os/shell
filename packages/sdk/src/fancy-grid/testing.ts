/**
 * Test support for apps that render a fancy-grid view under happy-dom/jsdom,
 * which lay nothing out: the grid's virtualiser would measure a zero-height
 * scroller and draw no rows. `stubGridLayout` gives the scroller a viewport
 * and every other element a size, stubs the scroll methods jsdom lacks, and
 * returns the undo for the sizes.
 */

const SCROLLERS = ".fg-scroller, .fg-board-scroller, .fg-board-body, .fg-timeline-scroll";
const SIZE_PROPS = ["offsetWidth", "clientWidth", "offsetHeight", "clientHeight"] as const;

export type GridLayoutStub = {
	/** Width and height of the grid's scroll containers (table, board, timeline). */
	viewport?: { width: number; height: number };
	/** Width and height of every other element (rows, cards, lanes). */
	item?: { width: number; height: number };
};

export function stubGridLayout({
	viewport = { width: 320, height: 800 },
	item = { width: 280, height: 36 },
}: GridLayoutStub = {}): () => void {
	Element.prototype.scrollTo ??= () => {};
	window.scrollTo = () => {};
	const original = new Map<string, PropertyDescriptor | undefined>();
	for (const name of SIZE_PROPS) {
		const axis = name.endsWith("Width") ? "width" : "height";
		original.set(name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name));
		Object.defineProperty(HTMLElement.prototype, name, {
			configurable: true,
			get(this: HTMLElement) {
				return this.matches(SCROLLERS) ? viewport[axis] : item[axis];
			},
		});
	}
	return () => {
		for (const [name, descriptor] of original) {
			if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
			else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
		}
	};
}
