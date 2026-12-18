/**
 * `PropertyDef` → fancy-grid `PropertySpec` (Grid-4).
 *
 * The vault catalog stays the schema: a spec is derived per column from the
 * property's def (or, with no def, from the column's values, the way
 * `effectiveColumnDef` always has), and every value the grid writes goes
 * back through `writeValue`, which turns it into the entity's stored shape
 * (epoch-ms dates, bare `string[]` multi-values, `{ text }` rich text, the
 * title in `properties.name`).
 *
 * Three rules hold for every spec, whatever its kind:
 *   - a locked record is read-only (`isEntityLocked`); a List's own lock
 *     guards its membership, not its members' properties, so it is not
 *     consulted here;
 *   - a reserved key (agent provenance, `RESERVED_PROPERTY_KEYS`) and the
 *     shell's own fields (id, type, timestamps) are read-only, and
 *     `writeValue` refuses them, so no grid gesture can stamp them;
 *   - a select option's colour reaches the grid only when it is a `#rrggbb`
 *     hex (`HEX`), and then as the shared chip tint (`chipColours`), not the
 *     accent itself: the grid paints the option as the tag's fill under the
 *     theme's text colour, and a solid accent under light text fails contrast
 *     on dark themes. Any non-hex string would be read as a token name and
 *     interpolated into `var(--fg-tag-…)`. `accentOf` hands the raw accent to
 *     the surfaces that draw it as a mark (the calendar dot).
 *
 * Formula and rollup columns, formula properties, and values no kind fits
 * render through `PropertyKind.Custom`, read-only.
 */

import {
	type ColumnFormula,
	type ColumnRollup,
	DateGranularity,
	type Dictionary,
	type DictionaryItem,
	type PropertyDef,
	PropertyFormat,
	RESERVED_PROPERTY_KEYS,
	ValueType,
	isMultiValued,
} from "@brainstorm-os/sdk-types";
import { isEntityLocked } from "@brainstorm-os/sdk/entity-lock";
import {
	type AggregateKind,
	type GridCtx,
	PropertyKind,
	type PropertySpec,
	type ReferenceItem,
	type SelectOption,
} from "@brainstorm-os/sdk/fancy-grid";
import { HEX, addItem, chipColours, parseNumberInput } from "@brainstorm-os/sdk/property-ui/pure";
import type { ReactElement } from "react";
import { TITLE_COLUMN_ID } from "../logic/column-layout";
import { columnValueSuggestions } from "../logic/column-suggestions";
import { effectiveColumnDef } from "../logic/effective-def";
import { type EntityRow, readPropertyPath } from "../logic/in-memory-entities";
import { FormulaCell, RollupCell, computedColumnLabel } from "../react/computed-cells";
import { DomSlot } from "../react/dom-slot";
import { entityTitle, paintPropertyValue, renderCell } from "../render/cells";
import type { ColumnSpec } from "../types/list-view";
import { AggregateFamily, GRID_AGGREGATES_BY_KIND } from "./view-state";

/** The property a generic object's title is stored in. */
export const TITLE_PROPERTY = "name";

/** Shell-owned entity fields: never written through a cell. */
const SYSTEM_FIELDS: ReadonlySet<string> = new Set([
	"id",
	"type",
	"createdat",
	"updatedat",
	"deletedat",
	"created_at",
	"updated_at",
	"deleted_at",
	"ownerappid",
	"owner_app_id",
]);

/** Declared `title`/`name` columns duplicate the Name column, which the grid
 *  draws as its primary property; they are kept in the view but not shown. */
const TITLE_ALIASES: ReadonlySet<string> = new Set(["title", TITLE_PROPERTY]);

const MAX_REFERENCE_RESULTS = 50;

export function isWritableKey(key: string): boolean {
	return !RESERVED_PROPERTY_KEYS.includes(key) && !SYSTEM_FIELDS.has(key.toLowerCase());
}

export type PropertySpecInput = {
	/** The view's columns, in order, hidden ones included. */
	columns: ReadonlyArray<ColumnSpec>;
	/** Properties the view needs beyond its columns (the board's group, the
	 *  calendar's date, a chart's value…): offered hidden. */
	extraKeys: ReadonlyArray<string>;
	/** The view's rows: types un-catalogued columns and lists their values. */
	rows: ReadonlyArray<EntityRow>;
	/** Every entity, by id: reference pickers and rollups walk outside the view. */
	byId: ReadonlyMap<string, EntityRow>;
	catalog: ReadonlyArray<PropertyDef>;
	dictionaries: Readonly<Record<string, Dictionary>>;
	displayName: (key: string) => string;
	/** Persists a dictionary with an option the user just made. */
	saveDictionary?: ((dict: Dictionary) => Promise<void>) | undefined;
};

export type PropertySpecs = {
	specs: PropertySpec<EntityRow>[];
	/**
	 * The stored write for a value the grid committed under `key`: the
	 * property it lands in and its stored shape, or `null` when the key is
	 * not writable (computed, reserved, system, unknown).
	 */
	writeValue: (key: string, value: unknown) => [string, unknown] | null;
	/** The `#rrggbb` accent of option `optionId` on dictionary property `key`. */
	accentOf: (key: string, optionId: string) => string | undefined;
};

type Writer = (value: unknown) => unknown;

/** Epoch ms from anything the grid's date editor hands back. */
export function toEpochMs(value: unknown): number | null {
	if (value === null || value === undefined || value === "") return null;
	if (typeof value === "number") return Number.isFinite(value) ? value : null;
	if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
	if (typeof value === "string") {
		const parsed = Date.parse(value);
		return Number.isFinite(parsed) ? parsed : null;
	}
	if (typeof value === "object" && typeof (value as { at?: unknown }).at === "number") {
		return (value as { at: number }).at;
	}
	return null;
}

function toIdList(value: unknown): string[] {
	if (Array.isArray(value)) {
		return value.flatMap((v) => {
			if (typeof v === "string") return v.length > 0 ? [v] : [];
			if (v && typeof v === "object" && typeof (v as { value?: unknown }).value === "string") {
				return [(v as { value: string }).value];
			}
			return [];
		});
	}
	return typeof value === "string" && value.length > 0 ? [value] : [];
}

function textOf(value: unknown): string {
	if (typeof value === "string") return value;
	if (value && typeof value === "object" && typeof (value as { text?: unknown }).text === "string") {
		return (value as { text: string }).text;
	}
	return "";
}

function emptyToNull(value: unknown): string | null {
	const text =
		typeof value === "string" ? value : value === null || value === undefined ? "" : String(value);
	return text.length > 0 ? text : null;
}

function familyOf(kind: PropertyKind): AggregateFamily {
	switch (kind) {
		case PropertyKind.Number:
			return AggregateFamily.Number;
		case PropertyKind.Date:
			return AggregateFamily.Date;
		case PropertyKind.Checkbox:
			return AggregateFamily.Checkbox;
		default:
			return AggregateFamily.Other;
	}
}

function aggregatesFor(kind: PropertyKind): AggregateKind[] {
	return GRID_AGGREGATES_BY_KIND[familyOf(kind)];
}

/** The item's colour when it is a hex; nothing else is safe to interpolate. */
function hexOf(item: DictionaryItem | undefined): string | undefined {
	const colour = item?.colour?.trim();
	return colour && HEX.test(colour) ? colour : undefined;
}

/** A dictionary item as a select option, tinted like every other chip. */
export function optionOf(item: DictionaryItem): SelectOption {
	const colour = hexOf(item);
	return {
		id: item.id,
		name: item.label,
		...(colour ? { color: chipColours(colour).background } : {}),
	};
}

function dictionaryOptions(dict: Dictionary | undefined): SelectOption[] {
	if (!dict) return [];
	return [...dict.items]
		.sort(
			(a, b) =>
				Number(Boolean(a.archivedAt)) - Number(Boolean(b.archivedAt)) || a.sortIndex - b.sortIndex,
		)
		.map(optionOf);
}

function valueOptions(rows: ReadonlyArray<EntityRow>, key: string): SelectOption[] {
	const seen = new Set<string>();
	for (const row of rows) {
		for (const id of toIdList(readPropertyPath(row, key))) seen.add(id);
	}
	return [...seen].sort((a, b) => a.localeCompare(b)).map((id) => ({ id, name: id }));
}

function ReadOnlyValue({
	row,
	propertyKey,
}: { row: EntityRow; propertyKey: string }): ReactElement {
	const raw = readPropertyPath(row, propertyKey);
	return (
		<DomSlot
			className="db-grid__value"
			build={() => paintPropertyValue(row, propertyKey, "cell")}
			deps={[row.id, propertyKey, raw]}
		/>
	);
}

type SpecBase = {
	key: string;
	name: string;
	getValue: (row: EntityRow) => unknown;
	readonly: boolean | ((row: EntityRow) => boolean);
	defaultHidden?: boolean;
	hidden?: boolean;
};

export function buildPropertySpecs(input: PropertySpecInput): PropertySpecs {
	const writers = new Map<string, Writer>();
	const specs: PropertySpec<EntityRow>[] = [];
	const lockedRow = (row: EntityRow): boolean => isEntityLocked(row);

	const title: PropertySpec<EntityRow> = {
		key: TITLE_COLUMN_ID,
		kind: PropertyKind.Text,
		name: input.displayName(TITLE_PROPERTY),
		primary: true,
		getValue: (row) => entityTitle(row),
		readonly: lockedRow,
		aggregates: aggregatesFor(PropertyKind.Text),
	};
	specs.push(title);
	writers.set(TITLE_COLUMN_ID, (value) => (typeof value === "string" ? value.trim() : ""));

	const seen = new Set<string>([TITLE_COLUMN_ID]);
	for (const column of input.columns) {
		if (seen.has(column.propertyId)) continue;
		seen.add(column.propertyId);
		const spec = columnSpec(column, input, lockedRow, writers);
		specs.push(spec);
	}
	for (const key of input.extraKeys) {
		if (seen.has(key)) continue;
		seen.add(key);
		specs.push({
			...columnSpec({ propertyId: key, visible: false }, input, lockedRow, writers),
			defaultHidden: true,
		});
	}

	return {
		specs,
		writeValue: (key, value) => {
			const write = writers.get(key);
			if (!write) return null;
			return [key === TITLE_COLUMN_ID ? TITLE_PROPERTY : key, write(value)];
		},
		accentOf: (key, optionId) => {
			const dictionaryId = defOf(key, input)?.vocabulary?.dictionaryId;
			const dict = dictionaryId ? input.dictionaries[dictionaryId] : undefined;
			return hexOf(dict?.items.find((item) => item.id === optionId));
		},
	};
}

function computedSpec(
	column: ColumnSpec,
	name: string,
	byId: ReadonlyMap<string, EntityRow>,
	targetDef: PropertyDef | null,
): PropertySpec<EntityRow> {
	const rollup: ColumnRollup | undefined = column.rollup;
	const formula: ColumnFormula | undefined = column.formula;
	return {
		key: column.propertyId,
		kind: PropertyKind.Custom,
		name,
		readonly: true,
		getValue: (row) => row,
		sort: false,
		filter: false,
		group: false,
		aggregates: false,
		cell: {
			render: (_value: unknown, row: EntityRow) =>
				rollup ? (
					<RollupCell rollup={rollup} entity={row} byId={byId} targetDef={targetDef} />
				) : formula ? (
					<FormulaCell formula={formula} entity={row} />
				) : null,
			format: (_value: unknown, row: EntityRow) => renderCell(row, column.propertyId).text,
		},
	};
}

function readOnlySpec(base: SpecBase): PropertySpec<EntityRow> {
	return {
		...base,
		kind: PropertyKind.Custom,
		readonly: true,
		aggregates: aggregatesFor(PropertyKind.Custom),
		cell: {
			render: (_value: unknown, row: EntityRow) => <ReadOnlyValue row={row} propertyKey={base.key} />,
			format: (_value: unknown, row: EntityRow) => renderCell(row, base.key).text,
		},
	};
}

function defOf(key: string, input: PropertySpecInput): PropertyDef | null {
	return input.catalog.find((d) => d.key === key) ?? effectiveColumnDef(key, input.rows) ?? null;
}

function columnSpec(
	column: ColumnSpec,
	input: PropertySpecInput,
	lockedRow: (row: EntityRow) => boolean,
	writers: Map<string, Writer>,
): PropertySpec<EntityRow> {
	const key = column.propertyId;
	const computedName = computedColumnLabel(column);
	if (column.rollup || column.formula) {
		const targetDef = column.rollup
			? effectiveColumnDef(column.rollup.targetPropertyKey, [...input.byId.values()])
			: null;
		return computedSpec(column, computedName ?? input.displayName(key), input.byId, targetDef);
	}
	const base: SpecBase = {
		key,
		name: input.displayName(key),
		getValue: (row) => readPropertyPath(row, key),
		readonly: lockedRow,
		...(TITLE_ALIASES.has(key) ? { hidden: true } : {}),
	};
	if (!isWritableKey(key)) return readOnlySpec(base);
	const def = defOf(key, input);
	if (!def) return readOnlySpec(base);
	return typedSpec(def, base, input, writers);
}

function typedSpec(
	def: PropertyDef,
	base: SpecBase,
	input: PropertySpecInput,
	writers: Map<string, Writer>,
): PropertySpec<EntityRow> {
	const key = base.key;
	const multi = isMultiValued(def.count);
	if (def.format === PropertyFormat.Formula) return readOnlySpec(base);

	const dictionaryId = def.vocabulary?.dictionaryId;
	if (dictionaryId && (def.valueType === ValueType.Text || def.valueType === ValueType.Number)) {
		const options = (): SelectOption[] => dictionaryOptions(input.dictionaries[dictionaryId]);
		const save = input.saveDictionary;
		const onOptionCreate = save
			? async (name: string): Promise<SelectOption> => {
					const dict = input.dictionaries[dictionaryId] ?? {
						id: dictionaryId,
						name: def.name,
						items: [],
					};
					const { dict: next, item } = addItem(dict, name);
					await save(next);
					return optionOf(item);
				}
			: undefined;
		if (multi) {
			writers.set(key, (value) => toIdList(value));
			return {
				...base,
				kind: PropertyKind.MultiSelect,
				options,
				...(onOptionCreate ? { onOptionCreate } : {}),
				...(def.count ? { maxCount: def.count.max } : {}),
				getValue: (row) => toIdList(readPropertyPath(row, key)),
				aggregates: aggregatesFor(PropertyKind.MultiSelect),
			};
		}
		writers.set(key, emptyToNull);
		return {
			...base,
			kind: PropertyKind.Select,
			options,
			...(onOptionCreate ? { onOptionCreate } : {}),
			getValue: (row) => emptyToNull(toIdList(readPropertyPath(row, key))[0] ?? null),
			aggregates: aggregatesFor(PropertyKind.Select),
		};
	}

	switch (def.valueType) {
		case ValueType.Boolean:
			writers.set(key, (value) => value === true);
			return {
				...base,
				kind: PropertyKind.Checkbox,
				getValue: (row) => readPropertyPath(row, key) === true,
				aggregates: aggregatesFor(PropertyKind.Checkbox),
			};
		case ValueType.Number:
			writers.set(key, (value) =>
				typeof value === "number"
					? Number.isFinite(value)
						? value
						: null
					: typeof value === "string"
						? parseNumberInput(value)
						: null,
			);
			return {
				...base,
				kind: PropertyKind.Number,
				getValue: (row) => {
					const raw = readPropertyPath(row, key);
					return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
				},
				cell: { format: (_value: number | null, row: EntityRow) => renderCell(row, key).text },
				aggregates: aggregatesFor(PropertyKind.Number),
			};
		case ValueType.Date:
			writers.set(key, toEpochMs);
			return {
				...base,
				kind: PropertyKind.Date,
				includeTime: def.granularity === DateGranularity.DateTime,
				getValue: (row) => toEpochMs(readPropertyPath(row, key)),
				aggregates: aggregatesFor(PropertyKind.Date),
			};
		case ValueType.EntityRef:
			return referenceSpec(def, base, input, writers);
		case ValueType.RichText:
			writers.set(key, (value) => {
				const text = textOf(value);
				return text.length > 0 ? { text } : null;
			});
			return {
				...base,
				kind: PropertyKind.LongText,
				getValue: (row) => textOf(readPropertyPath(row, key)),
				readonly: (row) =>
					(typeof base.readonly === "function" ? base.readonly(row) : base.readonly) ||
					hasRichState(readPropertyPath(row, key)),
				aggregates: aggregatesFor(PropertyKind.LongText),
			};
		case ValueType.Text:
			break;
	}

	if (multi) {
		writers.set(key, (value) => toIdList(value));
		return {
			...base,
			kind: PropertyKind.MultiSelect,
			options: () => valueOptions(input.rows, key),
			onOptionCreate: (name: string) => ({ id: name, name }),
			getValue: (row) => toIdList(readPropertyPath(row, key)),
			aggregates: aggregatesFor(PropertyKind.MultiSelect),
		};
	}
	writers.set(key, emptyToNull);
	const text = { ...base, getValue: (row: EntityRow) => textOf(readPropertyPath(row, key)) };
	if (def.format === undefined && columnValueSuggestions([...input.byId.values()], key).length > 0) {
		return {
			...base,
			kind: PropertyKind.Select,
			options: () => valueOptions([...input.byId.values()], key),
			onOptionCreate: (name: string) => ({ id: name, name }),
			getValue: (row) => emptyToNull(textOf(readPropertyPath(row, key))),
			aggregates: aggregatesFor(PropertyKind.Select),
		};
	}
	switch (def.format) {
		case PropertyFormat.Url:
			return { ...text, kind: PropertyKind.Url, aggregates: aggregatesFor(PropertyKind.Url) };
		case PropertyFormat.Email:
			return { ...text, kind: PropertyKind.Email, aggregates: aggregatesFor(PropertyKind.Email) };
		case PropertyFormat.Phone:
			return { ...text, kind: PropertyKind.Phone, aggregates: aggregatesFor(PropertyKind.Phone) };
		case PropertyFormat.Markdown:
		case PropertyFormat.Code:
			return {
				...text,
				kind: PropertyKind.LongText,
				aggregates: aggregatesFor(PropertyKind.LongText),
			};
		default:
			return { ...text, kind: PropertyKind.Text, aggregates: aggregatesFor(PropertyKind.Text) };
	}
}

/** A rich-text value with structure the plain-text editor would flatten. */
function hasRichState(value: unknown): boolean {
	return Boolean(value && typeof value === "object" && (value as { state?: unknown }).state);
}

function referenceSpec(
	def: PropertyDef,
	base: SpecBase,
	input: PropertySpecInput,
	writers: Map<string, Writer>,
): PropertySpec<EntityRow> {
	const key = base.key;
	const multi = isMultiValued(def.count);
	const allowed = def.allowedTypes && def.allowedTypes.length > 0 ? new Set(def.allowedTypes) : null;
	const itemOf = (row: EntityRow): ReferenceItem => ({ id: row.id, name: entityTitle(row) });
	writers.set(key, (value) => {
		const ids = toIdList(value);
		return multi ? ids : (ids[0] ?? null);
	});
	return {
		...base,
		kind: PropertyKind.Reference,
		...(multi ? (def.count ? { maxCount: def.count.max } : {}) : { maxCount: 1 }),
		getValue: (row) => toIdList(readPropertyPath(row, key)),
		search: (query: string, _ctx: GridCtx<EntityRow>) => {
			const needle = query.trim().toLowerCase();
			const out: ReferenceItem[] = [];
			for (const row of input.byId.values()) {
				if (row.deletedAt !== null) continue;
				if (allowed && !allowed.has(row.type)) continue;
				const item = itemOf(row);
				if (needle && !item.name.toLowerCase().includes(needle)) continue;
				out.push(item);
				if (out.length >= MAX_REFERENCE_RESULTS) break;
			}
			return out;
		},
		resolve: (ids: string[]) =>
			ids.map((id) => {
				const row = input.byId.get(id);
				return row ? itemOf(row) : { id, name: id };
			}),
		aggregates: aggregatesFor(PropertyKind.Reference),
	};
}
