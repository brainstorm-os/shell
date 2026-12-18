/**
 * The Network panel's two tables (Grid-1): requests (Recent + Blocked share
 * one) and the per-app egress summary. Both are read-only `<DataGrid>` static
 * tables, sorted by a header click, virtualised by the grid.
 */

import type {
	NetworkAuditRecord,
	NetworkPerAppSummary,
} from "@brainstorm-os/protocol/network-wire-types";
import { NetworkAuditOutcome } from "@brainstorm-os/protocol/network-wire-types";
import { presets } from "@react-fancy-grid/core/grid";
import {
	Align,
	type GridConfig,
	HeaderClick,
	Pin,
	PropertyKind,
	type PropertySpec,
	type PropertyWidth,
	SourceKind,
	defineGrid,
} from "@react-fancy-grid/core/types";
import { useMemo } from "react";
import { AppIcon } from "../dashboard/app-icon";
import { formatBytes, formatRelative as formatRelativeShared } from "../format/relative-time";
import { t } from "../i18n/t";
import { DataGrid } from "../ui/data-grid";
import { IconName } from "../ui/icon";
import { IconButton } from "../ui/icon-button";

/** Rows shown before the table scrolls inside itself. */
const REQUESTS_VISIBLE_ROWS = 12;
const PER_APP_VISIBLE_ROWS = 6;
const ROW_PX = 36;
const HEADER_PX = 32;
const PER_APP_ACTIONS_PX = 44;

const maxHeightFor = (rows: number) => rows * ROW_PX + HEADER_PX;

function staticTable<TRecord>(visibleRows: number, rowClassName?: (record: TRecord) => string) {
	return presets.staticTable<TRecord>({
		features: { sorting: { headerClick: HeaderClick.Sort, multi: false } },
		chrome: {
			maxHeight: maxHeightFor(visibleRows),
			metrics: {
				headerHeight: HEADER_PX,
				rowHeights: { short: ROW_PX, medium: ROW_PX, tall: ROW_PX },
			},
			...(rowClassName ? { rowClassName } : {}),
		},
	});
}

/** The shared `formatRelative` with this panel's absent sentinel ("—") and an
 *  `(ms)`-first call shape (the audit rows pass a single timestamp). */
export function formatRelative(ms: number, now: number = Date.now()): string {
	if (!Number.isFinite(ms) || ms <= 0) return "—";
	return formatRelativeShared(now, ms);
}

export function outcomeLabelKey(outcome: NetworkAuditOutcome): string {
	switch (outcome) {
		case NetworkAuditOutcome.Completed:
			return "shell.settings.network.outcome.completed";
		case NetworkAuditOutcome.Refused:
			return "shell.settings.network.outcome.refused";
		case NetworkAuditOutcome.Aborted:
			return "shell.settings.network.outcome.aborted";
		case NetworkAuditOutcome.Errored:
			return "shell.settings.network.outcome.errored";
	}
}

/** The status cell's text: the HTTP status of a completed request, else its outcome. */
export function requestStatusText(row: NetworkAuditRecord): string {
	return row.outcome === NetworkAuditOutcome.Completed
		? String(row.status)
		: t(outcomeLabelKey(row.outcome));
}

type AppLookup = {
	appNameById: Map<string, string>;
	appIconById: Map<string, string | null>;
};

function AppCell({ appId, lookup, size }: { appId: string; lookup: AppLookup; size: number }) {
	const name = lookup.appNameById.get(appId) ?? appId;
	return (
		<span className="network-egress__app-cell">
			<AppIcon name={name} seed={appId} src={lookup.appIconById.get(appId) ?? null} size={size} />
			<span className="network-egress__app-cell-name">{name}</span>
		</span>
	);
}

function appProperty<TRecord extends { appId: string }>(
	lookup: AppLookup,
	iconSize: number,
	width: PropertyWidth,
): PropertySpec<TRecord> {
	const nameOf = (appId: string) => lookup.appNameById.get(appId) ?? appId;
	return {
		key: "appId",
		kind: PropertyKind.Custom,
		name: t("shell.settings.network.recent.col.app"),
		width,
		compare: (a: string, b: string) => nameOf(a).localeCompare(nameOf(b)),
		cell: {
			render: (appId: string) => <AppCell appId={appId} lookup={lookup} size={iconSize} />,
			format: nameOf,
		},
	};
}

function bytesProperty<TRecord>(key: string, name: string): PropertySpec<TRecord> {
	return {
		key,
		kind: PropertyKind.Custom,
		name,
		align: Align.Right,
		width: { default: 96 },
		compare: (a: number, b: number) => a - b,
		cell: {
			render: (bytes: number) => formatBytes(bytes),
			format: (bytes: number) => formatBytes(bytes),
		},
	};
}

function relativeTimeProperty<TRecord>(key: string, name: string): PropertySpec<TRecord> {
	return {
		key,
		kind: PropertyKind.Custom,
		name,
		width: { default: 104 },
		compare: (a: number, b: number) => a - b,
		cell: {
			render: (ms: number) => <span title={new Date(ms).toISOString()}>{formatRelative(ms)}</span>,
			format: (ms: number) => formatRelative(ms),
		},
	};
}

/** Hosts are lowercase ASCII, so code-unit order is their order. The grid's
 *  default text compare roughly doubles the sort of a 10k-row log. */
function compareCodeUnits(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

type RequestRow = NetworkAuditRecord & { id: string };

export function requestProperties(
	lookup: AppLookup,
	showReason: boolean,
): PropertySpec<RequestRow>[] {
	const properties: PropertySpec<RequestRow>[] = [
		relativeTimeProperty<RequestRow>("ts", t("shell.settings.network.recent.col.timestamp")),
		{ ...appProperty<RequestRow>(lookup, 18, { flex: 1.4, min: 120 }), primary: true },
		{
			key: "method",
			kind: PropertyKind.Text,
			name: t("shell.settings.network.recent.col.method"),
			width: { default: 80 },
		},
		{
			key: "host",
			kind: PropertyKind.Text,
			name: t("shell.settings.network.recent.col.host"),
			width: { flex: 2, min: 160 },
			sort: { compare: compareCodeUnits },
			cell: { render: (host: string) => <span title={host}>{host}</span> },
		},
		{
			key: "status",
			kind: PropertyKind.Custom,
			name: t("shell.settings.network.recent.col.status"),
			width: { default: 96 },
			getValue: (row) => row,
			compare: (a: NetworkAuditRecord, b: NetworkAuditRecord) =>
				requestStatusText(a).localeCompare(requestStatusText(b), undefined, { numeric: true }),
			cell: {
				render: (row: NetworkAuditRecord) => (
					<span className={`network-egress__outcome network-egress__outcome--${row.outcome}`}>
						{requestStatusText(row)}
					</span>
				),
				format: requestStatusText,
			},
		},
		bytesProperty<RequestRow>("bytes", t("shell.settings.network.recent.col.bytes")),
		{
			key: "durationMs",
			kind: PropertyKind.Custom,
			name: t("shell.settings.network.recent.col.latency"),
			align: Align.Right,
			width: { default: 96 },
			compare: (a: number, b: number) => a - b,
			cell: {
				render: (ms: number) => t("shell.settings.network.recent.latencyValue", { ms }),
				format: (ms: number) => t("shell.settings.network.recent.latencyValue", { ms }),
			},
		},
	];
	if (showReason) {
		properties.push({
			key: "reason",
			kind: PropertyKind.Text,
			name: t("shell.settings.network.recent.col.reason"),
			width: { flex: 1.4, min: 120 },
			cell: {
				render: (reason: string) => <span title={reason}>{reason || "—"}</span>,
			},
		});
	}
	return properties;
}

export function RequestsTable({
	rows,
	appNameById,
	appIconById,
	showReason,
	label,
	emptyKey,
	testId,
}: {
	rows: readonly NetworkAuditRecord[];
	appNameById: Map<string, string>;
	appIconById: Map<string, string | null>;
	showReason: boolean;
	label: string;
	emptyKey: string;
	testId: string;
}) {
	const records = useMemo<RequestRow[]>(
		() => rows.map((row, i) => ({ ...row, id: `${row.ts}|${row.appId}|${row.host}|${i}` })),
		[rows],
	);
	const config = useMemo<GridConfig<RequestRow>>(
		() =>
			defineGrid<RequestRow>({
				...staticTable<RequestRow>(
					REQUESTS_VISIBLE_ROWS,
					(row) => `network-egress__request network-egress__request--${row.outcome}`,
				),
				id: testId,
				properties: requestProperties({ appNameById, appIconById }, showReason),
				source: { kind: SourceKind.Memory, records, getId: (row) => row.id, readonly: true },
				views: { initial: [{ id: "all", name: label }] },
			}),
		[records, appNameById, appIconById, showReason, label, testId],
	);
	if (rows.length === 0) {
		return (
			<p className="network-egress__empty" data-testid={`${testId}-empty`}>
				{t(emptyKey)}
			</p>
		);
	}
	return <DataGrid config={config} className="network-egress__table" data-testid={testId} />;
}

type PerAppRow = NetworkPerAppSummary & { id: string };

export function perAppProperties(
	lookup: AppLookup,
	onRevoke: (appId: string) => void,
): PropertySpec<PerAppRow>[] {
	return [
		{ ...appProperty<PerAppRow>(lookup, 24, { flex: 1, min: 160 }), primary: true },
		{
			key: "requestCount",
			kind: PropertyKind.Number,
			name: t("shell.settings.network.perApp.col.requests"),
			width: { default: 104 },
		},
		bytesProperty<PerAppRow>("receivedBytes", t("shell.settings.network.perApp.col.received")),
		bytesProperty<PerAppRow>("sentBytes", t("shell.settings.network.perApp.col.sent")),
		relativeTimeProperty<PerAppRow>("lastSeenMs", t("shell.settings.network.perApp.col.lastSeen")),
		{
			key: "topHosts",
			kind: PropertyKind.Custom,
			name: t("shell.settings.network.perApp.topHostsLabel"),
			width: { flex: 1.6, min: 160 },
			sort: false,
			cell: {
				render: (hosts: NetworkPerAppSummary["topHosts"]) => {
					const text = formatTopHosts(hosts);
					return (
						<span className="network-egress__per-app-hosts" title={text}>
							{text}
						</span>
					);
				},
				format: formatTopHosts,
			},
		},
		{
			key: "revoke",
			kind: PropertyKind.Custom,
			name: t("shell.settings.network.perApp.revoke"),
			pin: Pin.End,
			width: { default: PER_APP_ACTIONS_PX },
			getValue: (row) => row.appId,
			cell: {
				render: (appId: string) => (
					<IconButton
						icon={IconName.Prohibit}
						label={t("shell.settings.network.perApp.revoke")}
						onClick={() => onRevoke(appId)}
						data-testid={`network-egress-revoke-${appId}`}
					/>
				),
			},
		},
	];
}

export function formatTopHosts(hosts: NetworkPerAppSummary["topHosts"]): string {
	return hosts
		.slice(0, 5)
		.map((h) => `${h.host} (${h.count})`)
		.join(", ");
}

export function PerAppTable({
	rows,
	appNameById,
	appIconById,
	onRevoke,
}: {
	rows: readonly NetworkPerAppSummary[];
	appNameById: Map<string, string>;
	appIconById: Map<string, string | null>;
	onRevoke: (appId: string) => void;
}) {
	const records = useMemo<PerAppRow[]>(() => rows.map((row) => ({ ...row, id: row.appId })), [rows]);
	const config = useMemo<GridConfig<PerAppRow>>(
		() =>
			defineGrid<PerAppRow>({
				...staticTable<PerAppRow>(PER_APP_VISIBLE_ROWS),
				id: "network-egress-per-app",
				properties: perAppProperties({ appNameById, appIconById }, onRevoke),
				source: { kind: SourceKind.Memory, records, getId: (row) => row.id, readonly: true },
				views: { initial: [{ id: "all", name: t("shell.settings.network.perApp.title") }] },
			}),
		[records, appNameById, appIconById, onRevoke],
	);
	return (
		<DataGrid
			config={config}
			className="network-egress__table"
			data-testid="network-egress-per-app-table"
		/>
	);
}
