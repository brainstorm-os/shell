/**
 * Test support for apps drawing through `@react-fancy-grid/core`: jsdom and
 * happy-dom lay nothing out, so the grid's virtualisers see a 0×0 viewport
 * and draw no rows or columns. `stubGridLayout()` (from `beforeAll`) gives
 * every element a fixed box and the scroll methods jsdom lacks; undo the
 * size spies with `vi.restoreAllMocks()`.
 */

import { vi } from "vitest";

const VIEWPORT = { width: 960, height: 640 };

export function stubGridLayout(): void {
	Element.prototype.scrollTo ??= () => {};
	window.scrollTo = () => {};
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(VIEWPORT.width);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(VIEWPORT.height);
	vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(VIEWPORT.width);
	vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(VIEWPORT.height);
}
