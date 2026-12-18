/**
 * Bin overlay — privileged shell view (Stage 9.19). Soft-deleted objects
 * from every app collect here; the user restores them or deletes them
 * for good. Shell-internal by design (OQ-BIN-1) — restore/purge write
 * back across app data spaces, which a sandboxed app can't do.
 *
 * Chrome mirrors the Marketplace / Settings overlays (backdrop + spring
 * panel + 44px header) so cross-overlay muscle memory and the panel-
 * header baseline carry over. Destructive actions (delete-forever,
 * empty-bin) route through the shared `confirm()` primitive.
 */

import { ConfirmKind } from "@brainstorm-os/sdk-types";
import { useFocusTrap } from "@brainstorm-os/sdk/a11y";
import { presets } from "@react-fancy-grid/core/grid";
import {
	type GridConfig,
	type GridCtx,
	GridHeight,
	HeaderClick,
	Pin,
	PropertyKind,
	SelectionMode,
	SourceKind,
	defineGrid,
} from "@react-fancy-grid/core/types";
import { motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BinItem } from "../../preload/bin-types";
import { UNPLACED_ICON_POSITION } from "../../shared/dashboard-icon-grid";
import { ShellSurfaceId, shellSurfacePinIconId } from "../dashboard/shell-surfaces";
import { t } from "../i18n/t";
import { Button, ButtonVariant } from "../ui/button";
import { ConfirmVariant, confirm } from "../ui/confirm";
import { DataGrid, rowShortcuts } from "../ui/data-grid";
import { EntityIcon } from "../ui/entity-icon";
import { Icon, IconName } from "../ui/icon";
import { IconButton, IconButtonSize } from "../ui/icon-button";
import { ToastKind, pushToast } from "../ui/toasts";
import { useBin } from "./use-bin";
import "./bin.css";

export type BinProps = {
	onClose: () => void;
};

/** Local one-shot relative-time label ("2 hours ago"). Not a shared
 *  helper — single use, per the no-abstraction-without-three-uses rule;
 *  promote if a second surface needs it. */
function deletedWhen(at: number): string {
	const diffMs = Date.now() - at;
	const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
	const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
		["year", 31_536_000_000],
		["month", 2_592_000_000],
		["day", 86_400_000],
		["hour", 3_600_000],
		["minute", 60_000],
	];
	for (const [unit, ms] of units) {
		if (Math.abs(diffMs) >= ms) return rtf.format(-Math.round(diffMs / ms), unit);
	}
	return rtf.format(-Math.round(diffMs / 1000), "second");
}

const BIN_ROW_HEIGHT = 44;
const ROW_ACTIONS_WIDTH = 76;

type BinGridHandlers = {
	busyId: string | null;
	onRestore: (item: BinItem) => void;
	onPurge: (item: BinItem) => void;
	onRestoreMany: (ids: string[], ctx: GridCtx<BinItem>) => void;
	onPurgeMany: (ids: string[], ctx: GridCtx<BinItem>) => void;
	onSelectionChange: (ids: string[]) => void;
};

/**
 * The deleted objects as a sortable table: checkbox selection with a
 * Restore / Delete-forever selection bar, per-row actions in a pinned end
 * column, and the active row's verbs on the registry chords
 * (`shell/bin.restore`, `shell/bin.purge`).
 */
export function binGridConfig(items: BinItem[], handlers: BinGridHandlers): GridConfig<BinItem> {
	const { busyId, onRestore, onPurge } = handlers;
	const byId = (recordId: string, ctx: GridCtx<BinItem>) => ctx.getRecord(recordId);
	return defineGrid<BinItem>({
		...presets.staticTable<BinItem>({
			features: {
				cellNavigation: true,
				rowSelection: { mode: SelectionMode.Multiple, checkboxColumn: true },
				sorting: { headerClick: HeaderClick.Sort, multi: false },
			},
			chrome: {
				height: GridHeight.Auto,
				maxHeight: "min(520px, calc(100vh - 220px))",
				metrics: {
					rowHeights: { short: BIN_ROW_HEIGHT, medium: BIN_ROW_HEIGHT, tall: BIN_ROW_HEIGHT },
				},
				selectionBar: {
					actions: [
						{ id: "restore", label: t("shell.bin.restore"), onClick: handlers.onRestoreMany },
						{ id: "purge", label: t("shell.bin.purge"), danger: true, onClick: handlers.onPurgeMany },
					],
				},
			},
		}),
		id: "shell-bin",
		properties: [
			{
				key: "title",
				kind: PropertyKind.Text,
				name: t("shell.bin.col.name"),
				primary: true,
				width: { flex: 1, min: 200 },
				cell: {
					render: (title: string, item) => (
						<span className="bin__row-name">
							<EntityIcon icon={item.icon} size={20} className="bin__row-icon" />
							<span className="bin__row-title" title={title}>
								{title}
							</span>
						</span>
					),
				},
			},
			{
				key: "deletedAt",
				kind: PropertyKind.Custom,
				name: t("shell.bin.col.deleted"),
				width: { default: 160 },
				compare: (a: number, b: number) => a - b,
				cell: {
					render: (at: number) => <span className="bin__row-meta">{deletedWhen(at)}</span>,
					format: deletedWhen,
				},
			},
			{
				key: "actions",
				kind: PropertyKind.Custom,
				name: t("shell.bin.col.actions"),
				pin: Pin.End,
				width: { default: ROW_ACTIONS_WIDTH },
				getValue: (item) => item,
				cell: {
					render: (item: BinItem) => (
						<span className="bin__row-actions">
							<IconButton
								icon={IconName.Restore}
								label={t("shell.bin.restoreAria", { title: item.title })}
								onClick={() => onRestore(item)}
								disabled={busyId === item.id}
								tabIndex={-1}
							/>
							<IconButton
								icon={IconName.Trash}
								label={t("shell.bin.purgeAria", { title: item.title })}
								onClick={() => onPurge(item)}
								disabled={busyId === item.id}
								tabIndex={-1}
							/>
						</span>
					),
				},
			},
		],
		source: { kind: SourceKind.Memory, records: items, getId: (item) => item.id, readonly: true },
		views: { initial: [{ id: "bin", name: t("shell.bin.title") }] },
		keyboard: {
			onKeyDown: rowShortcuts<BinItem>([
				{ id: "shell/bin.restore", run: (id, ctx) => withItem(byId(id, ctx), onRestore) },
				{ id: "shell/bin.purge", run: (id, ctx) => withItem(byId(id, ctx), onPurge) },
				{ id: "shell/bin.purge.backspace", run: (id, ctx) => withItem(byId(id, ctx), onPurge) },
			]),
		},
		lifecycle: { onSelectionChange: handlers.onSelectionChange },
	});
}

function withItem(item: BinItem | undefined, run: (item: BinItem) => void): void {
	if (item) run(item);
}

export function Bin({ onClose }: BinProps) {
	const { items, loading, restore, purge, restoreMany, purgeMany, empty } = useBin();
	const [busyId, setBusyId] = useState<string | null>(null);
	const [selectedCount, setSelectedCount] = useState(0);
	const bodyRef = useRef<HTMLDivElement | null>(null);

	// 9.19.2 — the Bin can be pinned to the dashboard as a shell-surface
	// tile (a preset over the 7.13 pin mechanism). Reuses the existing
	// privileged `dashboard:*` icon API; no new IPC/capability.
	const pinId = shellSurfacePinIconId(ShellSurfaceId.Bin);
	const [pinned, setPinned] = useState(false);
	useEffect(() => {
		let live = true;
		void window.brainstorm.dashboard.snapshot().then((snap) => {
			if (live) setPinned(snap?.icons[pinId]?.kind === "shell-surface");
		});
		return () => {
			live = false;
		};
	}, [pinId]);
	const togglePin = useCallback(async () => {
		if (pinned) {
			await window.brainstorm.dashboard.removeIcon(pinId);
			setPinned(false);
			return;
		}
		// Pin with NO position: the dashboard's icons layer picks the first free
		// on-screen slot and persists it (POLISH-LAY-9). Picking here would need
		// the dashboard surface's width, which the Bin overlay doesn't have — and
		// a {0,0} seed would drop the Bin tile on whatever sits at the origin,
		// since icon layout is FREE placement with no collision resolution
		// (POLISH-LAY-6's family).
		await window.brainstorm.dashboard.upsertIcon(pinId, {
			...UNPLACED_ICON_POSITION,
			kind: "shell-surface",
			target: ShellSurfaceId.Bin,
			label: t("shell.bin.title"),
		});
		setPinned(true);
	}, [pinned, pinId]);

	const count = items?.length ?? 0;

	const onRestore = useCallback(
		async (item: BinItem) => {
			if (busyId === item.id) return;
			setBusyId(item.id);
			try {
				if (await restore(item.id)) {
					pushToast({
						kind: ToastKind.Success,
						title: t("shell.bin.restoredToast.title"),
						body: t("shell.bin.restoredToast.body", { title: item.title }),
					});
				}
			} finally {
				setBusyId(null);
			}
		},
		[restore, busyId],
	);

	const onPurge = useCallback(
		async (item: BinItem) => {
			if (busyId === item.id) return;
			const accepted = await confirm({
				title: t("shell.bin.purgeConfirm.title", { title: item.title }),
				body: t("shell.bin.purgeConfirm.body", { title: item.title }),
				confirmLabel: t("shell.bin.purge"),
				confirmVariant: ConfirmVariant.Destructive,
				kind: ConfirmKind.PurgeFromBin,
			});
			if (!accepted) return;
			setBusyId(item.id);
			try {
				if (await purge(item.id)) {
					pushToast({
						kind: ToastKind.Success,
						title: t("shell.bin.purgedToast.title"),
						body: item.title,
					});
				}
			} finally {
				setBusyId(null);
			}
		},
		[purge, busyId],
	);

	const onEmpty = async () => {
		const accepted = await confirm({
			title: t("shell.bin.emptyConfirm.title"),
			body: t("shell.bin.emptyConfirm.body", { count }),
			confirmLabel: t("shell.bin.emptyBin"),
			confirmVariant: ConfirmVariant.Destructive,
			kind: ConfirmKind.EmptyBin,
		});
		if (!accepted) return;
		const purged = await empty();
		if (purged > 0) {
			pushToast({
				kind: ToastKind.Success,
				title: t("shell.bin.emptiedToast.title"),
				body: t("shell.bin.emptiedToast.body", { count: purged }),
			});
		}
	};

	// The grid's selection can outlive a row restored or purged elsewhere; the
	// batch verbs act only on ids still in the Bin, in Bin order.
	const liveIds = useCallback(
		(ids: readonly string[]) => {
			const wanted = new Set(ids);
			return (items ?? []).filter((item) => wanted.has(item.id)).map((item) => item.id);
		},
		[items],
	);

	const onRestoreMany = useCallback(
		async (selection: string[], ctx: GridCtx<BinItem>) => {
			const ids = liveIds(selection);
			if (ids.length === 0) return;
			const restored = await restoreMany(ids);
			ctx.setSelection([]);
			if (restored > 0) {
				pushToast({
					kind: ToastKind.Success,
					title: t("shell.bin.restoredManyToast.title"),
					body: t("shell.bin.restoredManyToast.body", { count: restored }),
				});
			}
		},
		[liveIds, restoreMany],
	);

	const onPurgeMany = useCallback(
		async (selection: string[], ctx: GridCtx<BinItem>) => {
			const ids = liveIds(selection);
			if (ids.length === 0) return;
			const accepted = await confirm({
				title: t("shell.bin.purgeManyConfirm.title", { count: ids.length }),
				body: t("shell.bin.purgeManyConfirm.body", { count: ids.length }),
				confirmLabel: t("shell.bin.purge"),
				confirmVariant: ConfirmVariant.Destructive,
				kind: ConfirmKind.PurgeFromBin,
			});
			if (!accepted) return;
			const purged = await purgeMany(ids);
			ctx.setSelection([]);
			if (purged > 0) {
				pushToast({
					kind: ToastKind.Success,
					title: t("shell.bin.purgedManyToast.title"),
					body: t("shell.bin.purgedManyToast.body", { count: purged }),
				});
			}
		},
		[liveIds, purgeMany],
	);

	const onSelectionChange = useCallback((ids: string[]) => setSelectedCount(ids.length), []);

	const config = useMemo(
		() =>
			binGridConfig(items ?? [], {
				busyId,
				onRestore: (item) => void onRestore(item),
				onPurge: (item) => void onPurge(item),
				onRestoreMany: (ids, ctx) => void onRestoreMany(ids, ctx),
				onPurgeMany: (ids, ctx) => void onPurgeMany(ids, ctx),
				onSelectionChange,
			}),
		[items, busyId, onRestore, onPurge, onRestoreMany, onPurgeMany, onSelectionChange],
	);

	// KBN-S-bin: trap focus inside the overlay (hand-rolled aria-modal, like
	// Settings / Marketplace) and restore to the opener on close. Escape rides the
	// trap's shared stack (replaces the old useEscapeStackEntry).
	const [opener] = useState<HTMLElement | null>(() => {
		if (typeof document === "undefined") return null;
		return (document.activeElement as HTMLElement | null) ?? null;
	});
	const { containerProps: trapProps } = useFocusTrap({
		enabled: true,
		onEscape: onClose,
		restoreFocusTo: opener,
		openerLabel: "bin",
	});

	// Focus the grid the first time it renders (items arrive async, so a
	// mount-only effect would fire while it is still absent), so the arrows work
	// at once. This parent effect runs after the trap's, so it wins; it fires
	// exactly once and never steals focus back on a later restore / purge.
	const focusedGridRef = useRef(false);
	useEffect(() => {
		if (focusedGridRef.current || loading || count === 0) return;
		bodyRef.current?.querySelector<HTMLElement>('[role="grid"]')?.focus();
		focusedGridRef.current = true;
	}, [loading, count]);

	return (
		<div
			className="bin"
			role="dialog"
			aria-modal="true"
			aria-labelledby="bin-title"
			data-testid="bin"
		>
			<motion.button
				type="button"
				className="bin__backdrop"
				onClick={onClose}
				aria-label={t("shell.actions.close")}
				tabIndex={-1}
				initial={{ opacity: 0 }}
				animate={{ opacity: 1 }}
				exit={{ opacity: 0 }}
				transition={{ duration: 0.18, ease: "easeOut" }}
			/>
			<motion.div
				{...trapProps}
				className="bin__panel glass--strong"
				initial={{ opacity: 0, y: 12 }}
				animate={{ opacity: 1, y: 0 }}
				exit={{ opacity: 0, y: 12 }}
				transition={{ type: "spring", stiffness: 340, damping: 32 }}
			>
				<header className="bin__header">
					<div className="bin__header-titles">
						<h2 id="bin-title" className="bin__title">
							{t("shell.bin.title")}
						</h2>
						{count > 0 ? (
							<span className="bin__count" aria-label={t("shell.bin.count", { count })}>
								{count}
							</span>
						) : null}
					</div>
					<div className="bin__header-actions">
						<IconButton
							icon={pinned ? IconName.Unpin : IconName.Pin}
							label={pinned ? t("shell.bin.unpinFromDashboard") : t("shell.bin.pinToDashboard")}
							onClick={togglePin}
							pressed={pinned}
							size={IconButtonSize.Md}
						/>
						<IconButton
							icon={IconName.Close}
							label={t("shell.actions.close")}
							onClick={onClose}
							size={IconButtonSize.Md}
						/>
					</div>
				</header>
				<div className="bin__body" ref={bodyRef}>
					{loading ? (
						<p className="bin__state">{t("shell.common.loading")}</p>
					) : count === 0 ? (
						<div className="bin__empty">
							<span className="bin__empty-glyph" aria-hidden="true">
								<Icon name={IconName.Trash} size={36} />
							</span>
							<p className="bin__empty-title">{t("shell.bin.empty")}</p>
							<p className="bin__empty-hint">{t("shell.bin.emptyHint")}</p>
						</div>
					) : (
						<DataGrid config={config} className="bin__grid" data-testid="bin-grid" />
					)}
				</div>
				{count > 0 && selectedCount === 0 ? (
					<footer className="bin__footer">
						<Button variant={ButtonVariant.Ghost} iconLeft={IconName.Trash} onClick={onEmpty}>
							{t("shell.bin.emptyBin")}
						</Button>
					</footer>
				) : null}
			</motion.div>
		</div>
	);
}
