/**
 * Bookmarks entry — mounts the React app into `#root` inside the shared
 * fancy-menus provider (object / context menus, the grids), pre-applies the persisted
 * sidebar width before first paint, and wires the shared editor's media upload
 * (drag-drop / paste / `/image` in the bookmark detail's notes) through the
 * storage service.
 */

import "@brainstorm-os/sdk/app-theme.css";
import "@brainstorm-os/sdk/empty-state.css";
import "@react-fancy-grid/core/runtime.css";
import "@brainstorm-os/sdk/fancy-grid.css";
import { setEditorHost } from "@brainstorm-os/editor";
import { initAnalytics } from "@brainstorm-os/sdk/analytics";
import { AppErrorBoundary } from "@brainstorm-os/sdk/error-boundary";
import { BrainstormMenuProvider } from "@brainstorm-os/sdk/menus";
import { applyPersistedPanelWidth } from "@brainstorm-os/sdk/resizable";
import { getWidgetLaunch } from "@brainstorm-os/sdk/widget";
import { createRoot } from "react-dom/client";
import { BookmarksApp } from "./app";
import { BookmarksI18nProvider } from "./i18n-provider";
import { getBrainstorm } from "./storage/runtime";
import { mountBookmarksWidget } from "./widget";
import "./styles.css";

initAnalytics();

// Widget-mode (Stage 7.3): the dashboard launched this bundle as a widget.
// Mount the compact React widget surface (recent-bookmarks glance) instead of
// the full app, and skip the full-app bootstrap below.
const widgetLaunch = getWidgetLaunch();
if (widgetLaunch) {
	const widgetRoot = document.getElementById("root");
	if (widgetRoot) mountBookmarksWidget(widgetRoot, widgetLaunch);
} else {
	bootstrapBookmarksApp();
}

function bootstrapBookmarksApp(): void {
	// Set the persisted sidebar width before any DOM work, to avoid a flash where
	// the first paint uses the CSS-default width and then `.bookmarks`'s
	// grid-template-columns transition animates to the persisted value.
	applyPersistedPanelWidth({
		storageKey: "bookmarks:sidebar-width",
		cssVar: "--bookmarks-sidebar-width",
		defaultWidth: 248,
	});

	// Wire the shared editor's media upload through the storage service. Degrades
	// to an inline data URL when absent (preview / older shell).
	const storageSvc = getBrainstorm()?.services?.storage;
	if (storageSvc) {
		setEditorHost({
			uploadFile: (filename, bytes, mime) => storageSvc.uploadFile(filename, bytes, mime),
		});
	}

	const root = document.getElementById("root");
	if (!root) throw new Error("bookmarks: #root missing");

	createRoot(root).render(
		<AppErrorBoundary appName="bookmarks">
			{/* The one fancy-menus root: the card list and board render their grid
			    menus inside it, and the object / context menus open through the
			    store it publishes (Stage 8.8). */}
			<BrainstormMenuProvider>
				<BookmarksI18nProvider>
					<BookmarksApp />
				</BookmarksI18nProvider>
			</BrainstormMenuProvider>
		</AppErrorBoundary>,
	);
}
