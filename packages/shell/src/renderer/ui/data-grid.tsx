/**
 * `<DataGrid>` — the shell renderer's one way onto `@react-fancy-grid/core`.
 *
 * Every shell table goes through here so the grid's stylesheets, the SDK
 * bridge (icons, theme tokens, object menu) and the grid's built-in strings in
 * the active shell language are applied once. It renders the grid-only entry:
 * shell surfaces are tables, so the board, gallery, chart and drag layers stay
 * out of the bundle.
 *
 * The shell's language comes from `getActiveLocale()`, not the app runtime:
 * `<LocaleGate>` remounts the tree on a switch, so reading it at mount is live.
 * The grid must sit under the `<BrainstormMenuProvider>` that `main.tsx` mounts.
 */

import "@react-fancy-grid/core/runtime.css";
import "@brainstorm-os/sdk/fancy-grid.css";
import {
	type RecordMenuResolver,
	useFancyGridLocale,
	withBrainstormGrid,
} from "@brainstorm-os/sdk/fancy-grid";
import { FancyGrid } from "@react-fancy-grid/core/grid";
import type { GridConfig, GridCtx, KeyboardConfig } from "@react-fancy-grid/core/types";
import { useMemo } from "react";
import { getActiveLocale } from "../i18n/t";
import { defaultChordFor } from "../shortcuts/default-chords";
import { matchesChord } from "../shortcuts/use-shortcut";

export type DataGridProps<TRecord> = {
	config: GridConfig<TRecord>;
	recordMenu?: RecordMenuResolver<TRecord>;
	className?: string;
	"data-testid"?: string;
};

export function DataGrid<TRecord>({
	config,
	recordMenu,
	className,
	"data-testid": testId,
}: DataGridProps<TRecord>) {
	const runtime = useMemo(() => ({ locale: getActiveLocale() }), []);
	const locale = useFancyGridLocale(runtime);
	const full = useMemo(
		() => withBrainstormGrid(config, recordMenu ? { locale, recordMenu } : { locale }),
		[config, locale, recordMenu],
	);
	return (
		<div className={className} data-testid={testId}>
			<FancyGrid config={full} />
		</div>
	);
}

/** A registry action (`default-chords.ts`) run on the grid's active row. */
export type RowShortcut<TRecord> = {
	id: string;
	run: (recordId: string, ctx: GridCtx<TRecord>) => void;
};

/**
 * `keyboard.onKeyDown` that routes registry chords to the active row, so a
 * grid surface binds keys by action id rather than by `e.key`. Keys pressed on
 * a control inside a cell stay with that control, and anything unmatched falls
 * through to the grid's own keyboard model.
 */
export function rowShortcuts<TRecord>(
	shortcuts: readonly RowShortcut<TRecord>[],
): NonNullable<KeyboardConfig<TRecord>["onKeyDown"]> {
	return (event, ctx) => {
		if (event.target !== event.currentTarget) return false;
		const recordId = ctx.activeCell?.recordId;
		if (!recordId) return false;
		const shortcut = shortcuts.find(({ id }) => {
			const chord = defaultChordFor(id);
			return chord !== null && matchesChord(event.nativeEvent, chord);
		});
		if (!shortcut) return false;
		event.preventDefault();
		shortcut.run(recordId, ctx);
		return true;
	};
}
