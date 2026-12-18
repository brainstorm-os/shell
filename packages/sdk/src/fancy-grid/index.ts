/**
 * `@brainstorm-os/sdk/fancy-grid` — the shared bridge every Brainstorm data
 * view goes through to `@react-fancy-grid/core`: the SDK icon set, the grid's
 * strings in every app locale, and the shared object menu on right-click.
 * The theme half is the stylesheet `@brainstorm-os/sdk/fancy-grid.css`.
 */

export {
	type BrainstormGridOptions,
	type RecordMenuResolver,
	objectMenuOnContextMenu,
	withBrainstormGrid,
} from "./bridge";
export { OPEN_RECORD_CHORD, openRecordOnEnter } from "./keyboard";
export { type RecordStore, createRecordStore, useRecordStore } from "./store-source";
export { BRAINSTORM_GRID_ICONS, GRID_ICON_NAMES, GRID_ICONS_ON_PACKAGE_DEFAULT } from "./icons";
export { FANCY_GRID_LOCALE_PACKS, resolveFancyGridLocale, useFancyGridLocale } from "./locale";
export { SidebarGrid, type SidebarGridProps, type SidebarGridSection } from "./sidebar-grid";
