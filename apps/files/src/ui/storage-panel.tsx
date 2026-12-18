/**
 * StoragePanel — the Files "Storage" inventory (the answer to "what's taking
 * up vault disk"). Lists every stored blob the shell aggregates across the
 * encrypted asset store + the cover / wallpaper / icon content stores
 * (`files.listStorageInventory`), largest-first, with a running total.
 *
 * Deliberately an overlay (shared `<Popover>`) rather than a new content
 * view: it reads across stores without touching the folder/store model, so
 * it's additive and self-contained. Preview / reclaim land as follow-ups.
 *
 * The inventory is a `@react-fancy-grid/core` static table (Grid-3). An
 * upload bound to a File entity opens in Preview from a click on its row,
 * or from its name, which is a button so the keyboard reaches it.
 */

import type { StoredAsset } from "@brainstorm-os/sdk-types";
import { StoredAssetKind } from "@brainstorm-os/sdk-types";
import { useFancyGridLocale, withBrainstormGrid } from "@brainstorm-os/sdk/fancy-grid";
import { Icon, IconName } from "@brainstorm-os/sdk/icon";
import { Popover, PopoverSize } from "@brainstorm-os/sdk/popover";
import {
	Align,
	FancyGrid,
	PropertyKind,
	type PropertySpec,
	RowHeight,
	RowOpenTrigger,
	SourceKind,
	defineGrid,
	presets,
} from "@react-fancy-grid/core/grid";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { plural, t } from "../i18n";
import { useFilesT } from "../i18n-hooks";
import { formatBytes } from "./entity-view";
import "./storage-panel.css";

const KIND_LABEL = {
	[StoredAssetKind.Upload]: "brainstorm.files.storage.kind.upload",
	[StoredAssetKind.Cover]: "brainstorm.files.storage.kind.cover",
	[StoredAssetKind.Wallpaper]: "brainstorm.files.storage.kind.wallpaper",
	[StoredAssetKind.Icon]: "brainstorm.files.storage.kind.icon",
	[StoredAssetKind.Favicon]: "brainstorm.files.storage.kind.favicon",
} as const;

const KIND_ICON: Record<StoredAssetKind, IconName> = {
	[StoredAssetKind.Upload]: IconName.KindFile,
	[StoredAssetKind.Cover]: IconName.Palette,
	[StoredAssetKind.Wallpaper]: IconName.Palette,
	[StoredAssetKind.Icon]: IconName.Sparkle,
	[StoredAssetKind.Favicon]: IconName.KindLink,
};

function StorageThumb({ asset }: { asset: StoredAsset }): ReactElement {
	if (asset.mime.startsWith("image/")) {
		return (
			<img
				className="storage-row__thumb"
				src={asset.thumbUrl ?? asset.url}
				alt=""
				loading="lazy"
				draggable={false}
			/>
		);
	}
	return (
		<span className="storage-row__thumb storage-row__thumb--glyph" aria-hidden="true">
			<Icon name={KIND_ICON[asset.kind]} size={18} />
		</span>
	);
}

/** The 32px thumbnail plus the row's breathing room. */
const STORAGE_ROW_HEIGHT = 44;

const isOpenable = (asset: StoredAsset): boolean => asset.entityId !== undefined;
const assetKey = (asset: StoredAsset): string => `${asset.kind}:${asset.id}`;

function StorageTable({
	items,
	onOpen,
}: {
	items: StoredAsset[];
	onOpen: (asset: StoredAsset) => void;
}): ReactElement {
	const tr = useFilesT();
	const locale = useFancyGridLocale();
	const config = useMemo(() => {
		const properties: PropertySpec<StoredAsset>[] = [
			{
				key: "name",
				kind: PropertyKind.Custom,
				name: tr("brainstorm.files.sort.name"),
				primary: true,
				width: { flex: 1, min: 160 },
				cell: {
					render: (name: string, asset) =>
						isOpenable(asset) ? (
							<button
								type="button"
								className="storage-row__name storage-row__open"
								title={t("brainstorm.files.storage.openInPreview")}
								onClick={() => onOpen(asset)}
							>
								{name}
							</button>
						) : (
							<span className="storage-row__name" title={name}>
								{name}
							</span>
						),
					format: (name: string) => name,
				},
			},
			{
				key: "kind",
				kind: PropertyKind.Custom,
				name: tr("brainstorm.files.columns.kind"),
				width: { default: 112 },
				cell: {
					render: (kind: StoredAssetKind) => (
						<span className="storage-row__kind">{t(KIND_LABEL[kind])}</span>
					),
					format: (kind: StoredAssetKind) => t(KIND_LABEL[kind]),
				},
			},
			{
				key: "sizeBytes",
				kind: PropertyKind.Custom,
				name: tr("brainstorm.files.columns.size"),
				align: Align.Right,
				width: { default: 96 },
				cell: {
					render: (bytes: number) => <span className="storage-row__size">{sizeText(bytes)}</span>,
					format: sizeText,
				},
			},
		];
		return withBrainstormGrid(
			defineGrid<StoredAsset>({
				...presets.staticTable({
					chrome: {
						className: "storage-table",
						metrics: { rowHeights: { [RowHeight.Short]: STORAGE_ROW_HEIGHT } },
						getRecordIcon: (asset) => <StorageThumb asset={asset} />,
					},
					features: { rowOpen: { trigger: RowOpenTrigger.RowClick } },
				}),
				id: "files-storage",
				properties,
				source: { kind: SourceKind.Memory, records: items, getId: assetKey, readonly: true },
				views: { initial: [{ id: "files-storage", name: tr("brainstorm.files.storage.title") }] },
				lifecycle: {
					onRecordOpen: (asset) => {
						if (isOpenable(asset)) onOpen(asset);
					},
				},
			}),
			{ locale },
		);
	}, [items, onOpen, tr, locale]);
	return <FancyGrid config={config} />;
}

function sizeText(bytes: number): string {
	return bytes >= 0 ? formatBytes(bytes) : "—";
}

export function StoragePanel({
	loadInventory,
	onOpen,
	onClose,
}: {
	loadInventory: () => Promise<ReadonlyArray<StoredAsset>>;
	onOpen: (asset: StoredAsset) => void;
	onClose: () => void;
}): ReactElement {
	const [items, setItems] = useState<StoredAsset[] | null>(null);

	useEffect(() => {
		let active = true;
		loadInventory()
			.then((rows) => {
				if (active) setItems([...rows]);
			})
			.catch(() => {
				if (active) setItems([]);
			});
		return () => {
			active = false;
		};
	}, [loadInventory]);

	const total = (items ?? []).reduce((sum, a) => sum + (a.sizeBytes > 0 ? a.sizeBytes : 0), 0);

	return (
		<Popover
			title={t("brainstorm.files.storage.title")}
			onClose={onClose}
			size={PopoverSize.Large}
			testId="storage-panel"
		>
			<div className="storage-panel">
				<p className="storage-panel__summary">
					{items === null
						? t("brainstorm.files.storage.loading")
						: `${plural(items.length, "brainstorm.files.storage.count.one", "brainstorm.files.storage.count.other")} · ${formatBytes(total)}`}
				</p>
				{items !== null && items.length === 0 ? (
					<p className="storage-panel__empty">{t("brainstorm.files.storage.empty")}</p>
				) : null}
				{items !== null && items.length > 0 ? <StorageTable items={items} onOpen={onOpen} /> : null}
			</div>
		</Popover>
	);
}
