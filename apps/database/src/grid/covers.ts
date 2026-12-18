/**
 * Gallery and board card covers for the grid (Grid-4).
 *
 * The grid draws a cover as an `<img src>`, while the SDK's one cover rule
 * (`resolveCoverForView`: the view's cover property, else the object's own
 * cover, else an id-seeded gradient, or the first body image) answers with
 * an image URL or a CSS paint. A paint becomes a one-pixel SVG data URL so
 * every card keeps the band it had. Each colour that reaches the SVG is
 * re-validated here: a theme token is resolved to its computed value first,
 * and anything that is not a plain hex or `rgb()` colour drops the cover.
 */

import {
	CoverRenderKind,
	type CoverViewSource,
	ViewCoverMode,
	resolveCoverForView,
} from "@brainstorm-os/sdk/entity-cover";
import type { EntityRow } from "../logic/in-memory-entities";
import { GalleryCoverSource } from "../types/list-view";

const HEX_COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_COLOUR =
	/^rgba?\(\s*[\d.]+%?\s*,?\s*[\d.]+%?\s*,?\s*[\d.]+%?\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/i;
const TOKEN = /^var\((--[a-z0-9-]+)\)$/i;
const GRADIENT = /^linear-gradient\(135deg,\s*([^,]+),\s*([^,)]+)\)$/i;
const SAFE_IMAGE_URL = /^(?:brainstorm:|https?:|data:image\/(?:png|jpe?g|gif|webp|avif);)/i;

export type TokenReader = (name: string) => string;

const readDocumentToken: TokenReader = (name) =>
	typeof document === "undefined"
		? ""
		: getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** A paint colour as a literal the SVG can carry, or `null`. */
export function safeColour(raw: string, readToken: TokenReader = readDocumentToken): string | null {
	const value = raw.trim();
	const token = TOKEN.exec(value);
	const resolved = token?.[1] ? readToken(token[1]) : value;
	if (HEX_COLOUR.test(resolved) || RGB_COLOUR.test(resolved)) return resolved;
	return null;
}

function svgDataUrl(fill: string, defs = ""): string {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" preserveAspectRatio="none">${defs}<rect width="1" height="1" fill="${fill}"/></svg>`;
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** A cover paint (a solid colour or the 135° two-stop gradient) as an image URL. */
export function paintToImageUrl(
	css: string,
	readToken: TokenReader = readDocumentToken,
): string | null {
	const gradient = GRADIENT.exec(css.trim());
	if (gradient?.[1] && gradient[2]) {
		const from = safeColour(gradient[1], readToken);
		const to = safeColour(gradient[2], readToken);
		if (!from || !to) return null;
		const defs = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>`;
		return svgDataUrl("url(#g)", defs);
	}
	const colour = safeColour(css, readToken);
	return colour ? svgDataUrl(colour) : null;
}

export type CoverInput = {
	coverSource: GalleryCoverSource | undefined;
	coverProperty: string | null;
	/** The first body image, for `FirstMedia`; `null` while unresolved or absent. */
	firstMedia: string | null;
};

export function coverUrlFor(
	entity: EntityRow,
	input: CoverInput,
	readToken: TokenReader = readDocumentToken,
): string | null {
	if (input.coverSource === GalleryCoverSource.None) return null;
	const source: CoverViewSource =
		input.coverSource === GalleryCoverSource.FirstMedia
			? { mode: ViewCoverMode.FirstMedia, mediaUrl: input.firstMedia }
			: input.coverProperty
				? { mode: ViewCoverMode.Property, key: input.coverProperty }
				: { mode: ViewCoverMode.Inherit };
	const cover = resolveCoverForView({ id: entity.id, properties: entity.properties }, source);
	switch (cover.kind) {
		case CoverRenderKind.Image:
			return SAFE_IMAGE_URL.test(cover.url) ? cover.url : null;
		case CoverRenderKind.Paint:
			return paintToImageUrl(cover.css, readToken);
		default:
			return null;
	}
}
