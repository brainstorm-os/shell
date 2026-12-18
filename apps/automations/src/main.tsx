import "@brainstorm-os/sdk/app-theme.css";
import { initAnalytics } from "@brainstorm-os/sdk/analytics";
import "@brainstorm-os/sdk/empty-state.css";
import "@react-fancy-grid/core/runtime.css";
import "@brainstorm-os/sdk/fancy-grid.css";
import { AppErrorBoundary } from "@brainstorm-os/sdk/error-boundary";
import { BrainstormMenuProvider, mountMenuHost } from "@brainstorm-os/sdk/menus";
import { getWidgetLaunch } from "@brainstorm-os/sdk/widget";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AutomationsApp } from "./app";
import { AutomationsI18nProvider } from "./i18n-provider";
import "./styles.css";
import { AutomationsWidget } from "./widget";

initAnalytics();

const root = document.getElementById("root");
if (!root) throw new Error("automations: #root not found in index.html");

document.body.classList.remove("is-booting");

// Widget-mode: the dashboard launched this bundle as a widget. Mount the
// compact recent-runs glance list instead of the full Automations app.
const widgetLaunch = getWidgetLaunch();
if (widgetLaunch) {
	// The widget draws no grid, so its menus stay on the standalone host.
	mountMenuHost();
	createRoot(root).render(
		<StrictMode>
			<AppErrorBoundary appName="automations">
				<AutomationsI18nProvider>
					<AutomationsWidget launch={widgetLaunch} />
				</AutomationsI18nProvider>
			</AppErrorBoundary>
		</StrictMode>,
	);
} else {
	createRoot(root).render(
		<StrictMode>
			<AppErrorBoundary appName="automations">
				{/* One menu runtime for the renderer, wrapping the tree: the row ⋯ and
				    header menus open through it, and the fancy-grid tables register
				    their own menus on its context. */}
				<BrainstormMenuProvider>
					<AutomationsI18nProvider>
						<AutomationsApp />
					</AutomationsI18nProvider>
				</BrainstormMenuProvider>
			</AppErrorBoundary>
		</StrictMode>,
	);
}
