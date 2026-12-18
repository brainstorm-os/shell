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
import type { GridConfig } from "@react-fancy-grid/core/types";
import { useMemo } from "react";
import { getActiveLocale } from "../i18n/t";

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
