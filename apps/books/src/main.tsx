import "@brainstorm-os/sdk/app-theme.css";
import { initAnalytics } from "@brainstorm-os/sdk/analytics";
import "@brainstorm-os/sdk/empty-state.css";
import "@brainstorm-os/editor/editor.css";
import { AppErrorBoundary } from "@brainstorm-os/sdk/error-boundary";
import { BrainstormMenuProvider, mountMenuHost } from "@brainstorm-os/sdk/menus";
import { getWidgetLaunch } from "@brainstorm-os/sdk/widget";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BooksApp } from "./app";
import { BooksI18nProvider } from "./i18n-provider";
import "./styles.css";
import { BooksWidget } from "./widget";

initAnalytics();

const root = document.getElementById("root");
if (!root) throw new Error("books: #root not found in index.html");

document.body.classList.remove("is-booting");

// Widget-mode: the dashboard launched this bundle as a widget. Mount the
// compact currently-reading glance list instead of the full Books app.
const widgetLaunch = getWidgetLaunch();
if (widgetLaunch) {
	// The fancy-menus runtime for the widget's menus, on its own root.
	mountMenuHost();
	createRoot(root).render(
		<StrictMode>
			<AppErrorBoundary appName="books">
				<BooksI18nProvider>
					<BooksWidget launch={widgetLaunch} />
				</BooksI18nProvider>
			</AppErrorBoundary>
		</StrictMode>,
	);
} else {
	// The menu provider wraps the tree (not `mountMenuHost`'s separate root):
	// the library grid registers its menus through the provider's context.
	createRoot(root).render(
		<StrictMode>
			<AppErrorBoundary appName="books">
				<BrainstormMenuProvider>
					<BooksI18nProvider>
						<BooksApp />
					</BooksI18nProvider>
				</BrainstormMenuProvider>
			</AppErrorBoundary>
		</StrictMode>,
	);
}
