/**
 * The CSV import wizard's column mapping (Grid-3): one row per source column,
 * with an Include checkbox and an editable target property name. A
 * `<DataGrid>` static table with editing on: the property cell edits inline
 * (Enter, F2, type, or double-click), and locks while its column is excluded.
 */

import { presets } from "@react-fancy-grid/core/grid";
import {
	type GridConfig,
	PropertyKind,
	SourceKind,
	defineGrid,
} from "@react-fancy-grid/core/types";
import { useMemo } from "react";
import type { ImportMappingEdit } from "../../preload";
import { t } from "../i18n/t";
import { Checkbox } from "../ui/checkbox";
import { DataGrid } from "../ui/data-grid";

/** One editable mapping row (carries the inferred valueType for display). */
export type MappingRow = ImportMappingEdit & { readonly valueType: string };

export type MappingPatch = Partial<Pick<MappingRow, "include" | "property">>;

const MAPPING_ROW_PX = 36;
const MAPPING_VISIBLE_ROWS = 8;

export function mappingGridConfig(
	rows: readonly MappingRow[],
	onChange: (column: string, patch: MappingPatch) => void,
): GridConfig<MappingRow> {
	return defineGrid<MappingRow>({
		...presets.staticTable<MappingRow>({
			features: { cellNavigation: true, editing: true, clipboard: false },
			chrome: {
				maxHeight: (MAPPING_VISIBLE_ROWS + 1) * MAPPING_ROW_PX,
				metrics: {
					headerHeight: MAPPING_ROW_PX,
					rowHeights: { short: MAPPING_ROW_PX, medium: MAPPING_ROW_PX, tall: MAPPING_ROW_PX },
				},
			},
		}),
		id: "backup-migration-mapping",
		properties: [
			{
				key: "include",
				kind: PropertyKind.Checkbox,
				name: t("shell.settings.backupMigration.import.mapping.include"),
				width: { default: 88 },
				cell: {
					render: (include: boolean, row) => (
						<Checkbox
							checked={include}
							onChange={(next) => onChange(row.column, { include: next })}
							ariaLabel={t("shell.settings.backupMigration.import.mapping.includeLabel", {
								column: row.column,
							})}
						/>
					),
				},
			},
			{
				key: "column",
				kind: PropertyKind.Text,
				name: t("shell.settings.backupMigration.import.mapping.column"),
				primary: true,
				readonly: true,
				width: { flex: 1, min: 120 },
			},
			{
				key: "property",
				kind: PropertyKind.Text,
				name: t("shell.settings.backupMigration.import.mapping.property"),
				readonly: (row) => !row.include,
				width: { flex: 1.4, min: 160 },
			},
			{
				key: "valueType",
				kind: PropertyKind.Text,
				name: t("shell.settings.backupMigration.import.mapping.type"),
				readonly: true,
				width: { default: 112 },
			},
		],
		source: { kind: SourceKind.Memory, records: [...rows], getId: (row) => row.column },
		lifecycle: {
			onCellChange: ({ id, changes }) => {
				const { include, property } = changes;
				onChange(id, {
					...(typeof include === "boolean" ? { include } : {}),
					...(typeof property === "string" ? { property } : {}),
				});
			},
		},
		views: {
			initial: [{ id: "mapping", name: t("shell.settings.backupMigration.import.mapping.title") }],
		},
	});
}

export function ImportMappingGrid({
	rows,
	onChange,
}: {
	rows: readonly MappingRow[];
	onChange: (column: string, patch: MappingPatch) => void;
}) {
	const config = useMemo(() => mappingGridConfig(rows, onChange), [rows, onChange]);
	if (rows.length === 0) return null;
	return (
		<DataGrid
			config={config}
			className="backup-migration__mapping"
			data-testid="backup-migration-mapping"
		/>
	);
}
