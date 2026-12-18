// @vitest-environment jsdom
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { defaultLocale } from "@react-fancy-grid/core/types";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { FANCY_GRID_LOCALE_PACKS, resolveFancyGridLocale, useFancyGridLocale } from "./locale";

const dir = join(import.meta.dirname, "locales");
const english: Record<string, string> = defaultLocale;
const FRENCH = JSON.parse(readFileSync(join(dir, "fr.json"), "utf8"));
const ITALIAN = JSON.parse(readFileSync(join(dir, "it.json"), "utf8"));
const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();

describe("fancy-grid locale packs", () => {
	const files = readdirSync(dir).filter((f) => f.endsWith(".json"));

	it("ships a pack for every app locale, each one registered", () => {
		expect(files.map((f) => f.replace(".json", "")).sort()).toEqual(["de", "es", "fr", "it", "pt"]);
		expect(Object.keys(FANCY_GRID_LOCALE_PACKS).sort()).toEqual(["de", "es", "fr", "it", "pt"]);
	});

	for (const file of files) {
		const pack: Record<string, string> = JSON.parse(readFileSync(join(dir, file), "utf8"));

		it(`${file} translates exactly the package's keys`, () => {
			expect(Object.keys(pack).sort()).toEqual(Object.keys(english).sort());
		});

		it(`${file} keeps every placeholder and leaves nothing empty`, () => {
			for (const [key, source] of Object.entries(english)) {
				const value = pack[key] ?? "";
				expect(value.trim(), key).not.toBe("");
				expect(placeholders(value), key).toEqual(placeholders(source));
			}
		});
	}
});

describe("resolveFancyGridLocale", () => {
	it("is null for English: the package default is the English source", async () => {
		expect(await resolveFancyGridLocale("en")).toBeNull();
		expect(await resolveFancyGridLocale("en-GB")).toBeNull();
	});

	it("falls back from a region tag to its language pack", async () => {
		const pack = await resolveFancyGridLocale("de-AT");
		expect(pack?.addRecord).toBe("Neuer Datensatz");
	});

	it("is null for a locale with no pack", async () => {
		expect(await resolveFancyGridLocale("ja")).toBeNull();
	});
});

describe("useFancyGridLocale", () => {
	it("follows locale switches", async () => {
		const listeners = new Set<(locale: string) => void>();
		const runtime = {
			locale: "fr",
			onLocaleChange(handler: (locale: string) => void) {
				listeners.add(handler);
				return () => listeners.delete(handler);
			},
		};
		let current: ReturnType<typeof useFancyGridLocale>;
		function Probe() {
			current = useFancyGridLocale(runtime);
			return null;
		}
		const host = document.createElement("div");
		const root = createRoot(host);
		const emit = (locale: string) =>
			act(() => {
				for (const fn of listeners) fn(locale);
			});

		act(() => root.render(<Probe />));
		await vi.waitFor(() => expect(current?.addView).toBe(FRENCH.addView));

		emit("en");
		await vi.waitFor(() => expect(current).toBeUndefined());

		emit("it");
		await vi.waitFor(() => expect(current?.addView).toBe(ITALIAN.addView));
		act(() => root.unmount());
	});
});
