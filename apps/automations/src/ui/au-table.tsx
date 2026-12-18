/**
 * The Automations list surfaces (workflows, reminders, runs) as one shape: a
 * `@react-fancy-grid/core` static table over the live snapshot the app's
 * `useVaultEntities` projection already holds, with a pinned trailing column
 * for the row's controls and right-click opening the same row actions the ⋯
 * offers.
 */

import { useFancyGridLocale, withBrainstormGrid } from "@brainstorm-os/sdk/fancy-grid";
import { type AnchoredMenuItem, openAnchoredMenu } from "@brainstorm-os/sdk/object-menu";
import {
	type ExpansionConfig,
	FancyGrid,
	type FeaturesConfig,
	Pin,
	PropertyKind,
	type PropertySpec,
	SourceKind,
	defineGrid,
	presets,
} from "@react-fancy-grid/core/grid";
import { type ReactNode, useMemo } from "react";

const TRAILING_KEY = "trailing";
/** Wide enough for the shared 28px ⋯ chip and the cell's padding. */
export const ROW_MENU_WIDTH = 48;

export type RowActions = { label: string; items: AnchoredMenuItem[] };

export type AuTableProps<TRecord> = {
	id: string;
	/** The grid's accessible name. */
	label: string;
	records: TRecord[];
	getId: (record: TRecord) => string;
	properties: PropertySpec<TRecord>[];
	/** The pinned trailing cell: the row's ⋯, or a disclosure button. */
	trailing: (record: TRecord) => ReactNode;
	trailingLabel: string;
	trailingWidth: number;
	/** What right-click offers; absent → the browser's own menu stays. */
	actions?: (record: TRecord) => RowActions;
	expansion?: ExpansionConfig<TRecord>;
	features?: FeaturesConfig;
};

export function AuTable<TRecord>({
	id,
	label,
	records,
	getId,
	properties,
	trailing,
	trailingLabel,
	trailingWidth,
	actions,
	expansion,
	features,
}: AuTableProps<TRecord>) {
	const locale = useFancyGridLocale();
	const config = useMemo(
		() =>
			withBrainstormGrid(
				defineGrid<TRecord>({
					...presets.staticTable({
						chrome: { className: "au-table" },
						...(features ? { features } : {}),
					}),
					id,
					properties: [
						...properties,
						{
							key: TRAILING_KEY,
							kind: PropertyKind.Custom,
							name: trailingLabel,
							pin: Pin.End,
							width: { default: trailingWidth },
							getValue: () => null,
							cell: { render: (_value, record) => trailing(record) },
						},
					],
					source: { kind: SourceKind.Memory, records, getId, readonly: true },
					views: { initial: [{ id, name: label }], ...(expansion ? { expansion } : {}) },
					lifecycle: actions
						? {
								onRecordContextMenu: ([record], event) => {
									if (!record) return false;
									const { label: menuLabel, items } = actions(record);
									openAnchoredMenu({ x: event.clientX, y: event.clientY }, items, { menuLabel });
									return true;
								},
							}
						: {},
				}),
				{ locale },
			),
		[
			id,
			label,
			records,
			getId,
			properties,
			trailing,
			trailingLabel,
			trailingWidth,
			actions,
			expansion,
			features,
			locale,
		],
	);
	return <FancyGrid config={config} />;
}
