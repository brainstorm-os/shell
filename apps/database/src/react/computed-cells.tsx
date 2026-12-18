/**
 * Read-only computed-column cells (9.12.17 / DT-4): the data grid's Custom
 * cell for a rollup or formula column. Never editable, so the value face
 * (tabular numerals, muted, error chip) stays the same in every view.
 */

import type { ColumnFormula, ColumnRollup, PropertyDef } from "@brainstorm-os/sdk-types";
import { type ReactElement, useMemo } from "react";
import { formatAggregation } from "../logic/aggregations";
import { type CompiledFormula, compileFormula } from "../logic/formula";
import type { EntityRow } from "../logic/in-memory-entities";
import { columnRollupToSpec, computeRollup } from "../logic/rollup";
import type { ColumnSpec } from "../types/list-view";

/** A computed rollup value (9.12.17), rendered read-only: walk the row's
 *  relation to its linked entities, aggregate their target property, and
 *  format the result in the target property's own units. */
export function RollupCell({
	rollup,
	entity,
	byId,
	targetDef,
}: {
	rollup: ColumnRollup;
	entity: EntityRow;
	byId: ReadonlyMap<string, EntityRow>;
	targetDef: PropertyDef | null;
}): ReactElement {
	const result = computeRollup(entity, columnRollupToSpec(rollup), byId);
	return (
		<span className="dbv-computed__value">{formatAggregation(result, targetDef ?? undefined)}</span>
	);
}

/** Read-only formula column cell (9.12.17): compiles the column's expression
 *  once and evaluates it against this row's properties. A compile / evaluation
 *  error renders as a muted `⚠` chip carrying the message as a tooltip rather
 *  than a value. */
export function FormulaCell({
	formula,
	entity,
}: {
	formula: ColumnFormula;
	entity: EntityRow;
}): ReactElement {
	const compiled = useMemo<{ ok: true; formula: CompiledFormula } | { ok: false; error: string }>(
		() => compileFormula(formula.expression),
		[formula.expression],
	);
	const result = compiled.ok
		? compiled.formula.evaluate((key) => entity.properties[key])
		: { ok: false as const, error: compiled.error };
	if (!result.ok) {
		return (
			<span className="dbv-computed__error" title={result.error}>
				⚠
			</span>
		);
	}
	return <span className="dbv-computed__value">{result.value.toLocaleString()}</span>;
}

/** The display label for a computed column — its user-given (or generated)
 *  name; the synthetic `propertyId` would humanize to noise. `null` for a
 *  non-computed column. */
export function computedColumnLabel(column: ColumnSpec): string | null {
	if (column.rollup) return column.rollup.name;
	if (column.formula) return column.formula.name;
	return null;
}
