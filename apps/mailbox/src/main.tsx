import "@brainstorm-os/sdk/app-theme.css";
import "@brainstorm-os/sdk/segmented.css";
import { initAnalytics } from "@brainstorm-os/sdk/analytics";
import "@brainstorm-os/sdk/count-badge.css";
import "@brainstorm-os/sdk/select-menu.css";
import "@brainstorm-os/sdk/empty-state.css";
import "@react-fancy-grid/core/runtime.css";
import "@brainstorm-os/sdk/fancy-grid.css";
import { AppErrorBoundary } from "@brainstorm-os/sdk/error-boundary";
import { BrainstormMenuProvider, mountMenuHost } from "@brainstorm-os/sdk/menus";
import { getWidgetLaunch } from "@brainstorm-os/sdk/widget";
import { createRoot } from "react-dom/client";
import { MailboxApp } from "./app";
import { MailboxI18nProvider } from "./i18n-provider";
import "./styles.css";
import { MailboxWidget } from "./widget";

initAnalytics();

const root = document.getElementById("root");
if (!root) throw new Error("Mailbox: #root not found in index.html");
// No <StrictMode>: dev double-mount re-binds @lexical/yjs editors to an
// already-applied doc and blanks them (see project memory). Mailbox has no
// editor today, but the convention is followed for consistency.

// Widget-mode: the dashboard launched this bundle as a widget. Mount the
// compact inbox glance list instead of the full Mailbox app.
const widgetLaunch = getWidgetLaunch();
if (widgetLaunch) {
	mountMenuHost();
	createRoot(root).render(
		<AppErrorBoundary appName="mailbox">
			<MailboxI18nProvider>
				<MailboxWidget launch={widgetLaunch} />
			</MailboxI18nProvider>
		</AppErrorBoundary>,
	);
} else {
	createRoot(root).render(
		<AppErrorBoundary appName="mailbox">
			{/* The one fancy-menus root: the message list renders its own grid
			    menus inside it, and the header ⋯ / composer / object menus open
			    through the store it publishes. */}
			<BrainstormMenuProvider>
				<MailboxI18nProvider>
					<MailboxApp />
				</MailboxI18nProvider>
			</BrainstormMenuProvider>
		</AppErrorBoundary>,
	);
}
