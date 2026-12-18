/**
 * The grid's built-in glyphs drawn from Brainstorm's icon set, so an installed
 * `IconPack/v1` restyles the grid with the rest of the chrome.
 *
 * Only glyphs with a real SDK equivalent are mapped. The others (filter, group,
 * freeze, align, the view kinds, zoom-fit, …) keep the package's Phosphor
 * defaults, which is the family the SDK set is drawn from, so the grid reads as
 * one set either way. `icons.test.ts` pins every `GridIcon` member to a mapping
 * or to the deliberate-default list below, so a new member is a decision.
 */

import { GridIcon } from "@react-fancy-grid/core/types";
import type { IconParam } from "@react-fancy-menus/core";
import { IconName } from "../icon";
import { sdkMenuIcon } from "../menus/sdk-icon";

export const GRID_ICON_NAMES: Partial<Record<GridIcon, IconName>> = {
	[GridIcon.KindText]: IconName.KindText,
	[GridIcon.KindLongText]: IconName.KindText,
	[GridIcon.KindNumber]: IconName.KindNumber,
	[GridIcon.KindSelect]: IconName.KindSelect,
	[GridIcon.KindMultiSelect]: IconName.KindMultiSelect,
	[GridIcon.KindDate]: IconName.KindDate,
	[GridIcon.KindCheckbox]: IconName.KindBoolean,
	[GridIcon.KindUrl]: IconName.KindUrl,
	[GridIcon.KindEmail]: IconName.KindEmail,
	[GridIcon.KindPhone]: IconName.KindPhone,
	[GridIcon.KindFile]: IconName.KindFile,
	[GridIcon.KindReference]: IconName.KindLink,
	[GridIcon.Search]: IconName.Search,
	[GridIcon.Settings]: IconName.Settings,
	[GridIcon.Add]: IconName.Plus,
	[GridIcon.Remove]: IconName.Close,
	[GridIcon.Delete]: IconName.Trash,
	[GridIcon.Duplicate]: IconName.Copy,
	[GridIcon.Open]: IconName.ArrowRight,
	[GridIcon.Rename]: IconName.Pencil,
	[GridIcon.SortAsc]: IconName.CaretUp,
	[GridIcon.SortDesc]: IconName.CaretDown,
	[GridIcon.HeaderMenu]: IconName.CaretDown,
	[GridIcon.DragHandle]: IconName.DragHandle,
	[GridIcon.Check]: IconName.Check,
	[GridIcon.Indeterminate]: IconName.Minus,
	[GridIcon.GroupExpanded]: IconName.CaretDown,
	[GridIcon.GroupCollapsed]: IconName.CaretRight,
	[GridIcon.Dropdown]: IconName.CaretDown,
	[GridIcon.Previous]: IconName.CaretLeft,
	[GridIcon.Next]: IconName.CaretRight,
	[GridIcon.File]: IconName.KindFile,
	[GridIcon.ExternalLink]: IconName.OpenExternal,
	[GridIcon.ZoomIn]: IconName.Plus,
	[GridIcon.ZoomOut]: IconName.Minus,
};

/** Glyphs with no SDK equivalent, left on the package default on purpose. */
export const GRID_ICONS_ON_PACKAGE_DEFAULT: readonly GridIcon[] = [
	GridIcon.KindCustom,
	GridIcon.ViewGrid,
	GridIcon.ViewList,
	GridIcon.ViewBoard,
	GridIcon.ViewGallery,
	GridIcon.ViewChart,
	GridIcon.ViewGraph,
	GridIcon.ViewCalendar,
	GridIcon.ViewTimeline,
	GridIcon.ViewCustom,
	GridIcon.Filter,
	GridIcon.Sort,
	GridIcon.Group,
	GridIcon.Properties,
	GridIcon.Hide,
	GridIcon.Freeze,
	GridIcon.Calculate,
	GridIcon.AlignLeft,
	GridIcon.AlignCenter,
	GridIcon.AlignRight,
	GridIcon.HeaderTail,
	GridIcon.ZoomFit,
	GridIcon.Wrap,
	GridIcon.IconOnly,
];

/** `GridConfig.icons` for every Brainstorm data view. */
export const BRAINSTORM_GRID_ICONS: Partial<Record<GridIcon, IconParam>> = Object.fromEntries(
	Object.entries(GRID_ICON_NAMES).map(([icon, name]) => [icon, sdkMenuIcon(name)]),
);
