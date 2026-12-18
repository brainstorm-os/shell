import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { flattenTokens, themes } from "@brainstorm-os/tokens";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const packageCss = readFileSync(require.resolve("@react-fancy-grid/core/runtime.css"), "utf8");
const bridgeCss = readFileSync(join(import.meta.dirname, "fancy-grid.css"), "utf8");

/** Layout tokens: set per grid through `chrome.metrics` or left at the package value. */
const SIZE_TOKENS = new Set([
	"--fg-cell-padding-x",
	"--fg-cell-padding-y",
	"--fg-filter-inset",
	"--fg-calendar-row-height",
	"--fg-calendar-day-head",
	"--fg-calendar-more-height",
	"--fg-timeline-bar-height",
	"--fg-lane-max-height",
	"--fg-board-gap",
	"--fg-z-frozen",
	"--fg-z-head",
]);

function block(css: string, selector: string): string {
	const start = css.indexOf(`${selector} {`);
	expect(start, `${selector} block`).toBeGreaterThanOrEqual(0);
	return css.slice(start, css.indexOf("}", start));
}

function declared(css: string): Map<string, string> {
	const out = new Map<string, string>();
	for (const match of css.matchAll(/(--fg-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
		out.set(match[1] as string, (match[2] as string).replace(/\s+/g, " ").trim());
	}
	return out;
}

const packageTokens = declared(block(packageCss, ":root"));
const darkTokens = declared(block(packageCss, '[data-theme="dark"]'));
const bridge = declared(bridgeCss);

describe("fancy-grid theme bridge", () => {
	it("maps every theme token the package declares", () => {
		const unmapped = [...packageTokens.keys()].filter((t) => !SIZE_TOKENS.has(t) && !bridge.has(t));
		expect(unmapped).toEqual([]);
	});

	it("overrides every token the package's dark palette changes", () => {
		const unmapped = [...darkTokens.keys()].filter((t) => !SIZE_TOKENS.has(t) && !bridge.has(t));
		expect(unmapped).toEqual([]);
	});

	it("maps nothing the package does not declare", () => {
		expect([...bridge.keys()].filter((t) => !packageTokens.has(t))).toEqual([]);
	});

	it("reads only tokens that exist in every Brainstorm theme", () => {
		const references = new Set(
			[...bridgeCss.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1] as string),
		);
		for (const [name, theme] of Object.entries(themes)) {
			const known = new Set(Object.keys(flattenTokens(theme)));
			expect(
				[...references].filter((r) => !known.has(r)),
				name,
			).toEqual([]);
		}
	});

	it("puts labels on an accent fill in accent.onFill", () => {
		expect(bridge.get("--fg-accent-fg")).toBe("var(--color-accent-on-fill)");
	});

	it("outranks the package's [data-theme] palette regardless of load order", () => {
		expect(bridgeCss).toMatch(/:root,\s*:root\[data-theme\]\s*\{/);
	});
});
