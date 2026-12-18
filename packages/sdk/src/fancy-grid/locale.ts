/**
 * The grid's built-in strings in every app locale. English is the package's
 * own `defaultLocale`, so an English host passes nothing; the other packs are
 * flat `{name}`-interpolated JSON (the same shape `createT` reads), code-split
 * per locale so a grid in an English session adds no translation weight.
 */

import type { LocaleStrings } from "@react-fancy-grid/core/types";
import { useEffect, useState } from "react";
import { type LocalePackImporters, resolveLocalePack } from "../i18n/common-labels";
import { type LocaleRuntime, useLocale } from "../i18n/react";

export const FANCY_GRID_LOCALE_PACKS: LocalePackImporters<LocaleStrings> = {
	de: () => import("./locales/de.json"),
	es: () => import("./locales/es.json"),
	fr: () => import("./locales/fr.json"),
	it: () => import("./locales/it.json"),
	pt: () => import("./locales/pt.json"),
};

/** The `GridConfig.locale` overlay for a BCP-47 tag; `null` means English. */
export function resolveFancyGridLocale(locale: string): Promise<Partial<LocaleStrings> | null> {
	return resolveLocalePack(locale, FANCY_GRID_LOCALE_PACKS);
}

/**
 * `GridConfig.locale` for the active app locale, following locale switches.
 * `undefined` until a non-English pack has loaded, and for English.
 */
export function useFancyGridLocale(
	runtime?: LocaleRuntime | null,
): Partial<LocaleStrings> | undefined {
	const locale = useLocale(runtime);
	const [pack, setPack] = useState<Partial<LocaleStrings> | undefined>(undefined);

	useEffect(() => {
		let live = true;
		resolveFancyGridLocale(locale)
			.then((next) => {
				if (live) setPack(next ?? undefined);
			})
			.catch(() => {
				if (live) setPack(undefined);
			});
		return () => {
			live = false;
		};
	}, [locale]);

	return pack;
}
