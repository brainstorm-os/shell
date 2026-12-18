/**
 * What every Brainstorm data view sets on its `GridConfig`: the SDK icon set,
 * the active locale's strings, and the shared object menu on right-click.
 */

import type { GridConfig, GridCtx, LocaleStrings } from "@react-fancy-grid/core/types";
import { type OpenObjectMenuOptions, openObjectMenu } from "../object-menu";
import { BRAINSTORM_GRID_ICONS } from "./icons";

/**
 * Builds the object-menu options for the right-clicked records (the whole
 * selection when the clicked row is part of it). Return `null` to keep the
 * grid's own row menu, e.g. for a multi-record selection the host has no
 * object menu for.
 */
export type RecordMenuResolver<TRecord> = (
	records: TRecord[],
	ctx: GridCtx<TRecord>,
) => OpenObjectMenuOptions | null;

type RecordContextMenuHandler<TRecord> = NonNullable<
	NonNullable<GridConfig<TRecord>["lifecycle"]>["onRecordContextMenu"]
>;

/** `lifecycle.onRecordContextMenu` that opens the shared object menu at the cursor. */
export function objectMenuOnContextMenu<TRecord>(
	resolve: RecordMenuResolver<TRecord>,
): RecordContextMenuHandler<TRecord> {
	return (records, event, ctx) => {
		const options = resolve(records, ctx);
		if (!options) return false;
		event.preventDefault();
		openObjectMenu({ x: event.clientX, y: event.clientY }, options).catch((error: unknown) => {
			console.error("[fancy-grid] object menu failed to open", error);
		});
		return true;
	};
}

export type BrainstormGridOptions<TRecord> = {
	/** From `useFancyGridLocale()`; leave out for English. */
	locale?: Partial<LocaleStrings> | undefined;
	/** Opens the shared object menu on right-click. */
	recordMenu?: RecordMenuResolver<TRecord>;
};

/**
 * Fills in the Brainstorm defaults. Anything the config already sets wins:
 * its own icons and locale keys override the SDK's, and its own
 * `onRecordContextMenu` is kept.
 */
export function withBrainstormGrid<TRecord>(
	config: GridConfig<TRecord>,
	options: BrainstormGridOptions<TRecord> = {},
): GridConfig<TRecord> {
	const next: GridConfig<TRecord> = {
		...config,
		icons: { ...BRAINSTORM_GRID_ICONS, ...config.icons },
	};
	if (options.locale || config.locale) next.locale = { ...options.locale, ...config.locale };
	if (options.recordMenu && !config.lifecycle?.onRecordContextMenu) {
		next.lifecycle = {
			...config.lifecycle,
			onRecordContextMenu: objectMenuOnContextMenu(options.recordMenu),
		};
	}
	return next;
}
