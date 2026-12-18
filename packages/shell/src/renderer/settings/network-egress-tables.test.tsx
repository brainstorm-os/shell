// @vitest-environment happy-dom
/**
 * Grid-1 — the Network panel's request + per-app tables on `<DataGrid>`.
 * Renders the real grid (happy-dom + the layout shim in `data-grid-dom`) and
 * reads the drawn cells: columns, outcome classes, header-click sort, the
 * pinned revoke action, and the empty state.
 */

import "../test-support/data-grid-dom";
import {
	NetworkAuditOutcome,
	type NetworkAuditRecord,
	type NetworkPerAppSummary,
} from "@brainstorm-os/protocol/network-wire-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../i18n/t";
import {
	bodyRows,
	cleanupGrids,
	clickEl,
	columnText,
	renderGrid,
} from "../test-support/data-grid-dom";
import {
	PerAppTable,
	RequestsTable,
	formatRelative,
	formatTopHosts,
	outcomeLabelKey,
	requestStatusText,
} from "./network-egress-tables";

afterEach(cleanupGrids);

const NOW = Date.now();

function request(partial: Partial<NetworkAuditRecord>): NetworkAuditRecord {
	return {
		ts: NOW - 60_000,
		appId: "io.example.a",
		method: "GET",
		host: "a.example.com",
		path: "/",
		status: 200,
		bytes: 1024,
		durationMs: 12,
		outcome: NetworkAuditOutcome.Completed,
		reason: "",
		...partial,
	};
}

const names = new Map([
	["io.example.a", "Alpha"],
	["io.example.b", "Bravo"],
]);
const icons = new Map<string, string | null>();

const appNames = (root: ParentNode) =>
	[...root.querySelectorAll(".fg-body .network-egress__app-cell-name")].map((n) => n.textContent);

function renderRequests(rows: NetworkAuditRecord[], showReason = false) {
	return renderGrid(
		<RequestsTable
			rows={rows}
			appNameById={names}
			appIconById={icons}
			showReason={showReason}
			label="Recent requests"
			emptyKey="shell.settings.network.recent.empty"
			testId="requests"
		/>,
	);
}

describe("RequestsTable", () => {
	it("shows the empty line instead of a grid when there are no rows", () => {
		const { el } = renderRequests([]);
		expect(el.querySelector('[data-testid="requests-empty"]')?.textContent).toBe(
			t("shell.settings.network.recent.empty"),
		);
		expect(el.querySelector('[role="grid"]')).toBeNull();
	});

	it("draws one row per request, with app names, status and latency text", () => {
		const { el } = renderRequests([
			request({ host: "a.example.com", status: 204, durationMs: 40 }),
			request({ appId: "io.example.b", host: "b.example.com", outcome: NetworkAuditOutcome.Refused }),
		]);
		const grid = el.querySelector('[data-testid="requests"] [role="grid"]');
		expect(grid?.getAttribute("aria-label")).toBe("Recent requests");
		expect(bodyRows(el)).toHaveLength(2);
		expect(appNames(el)).toEqual(["Alpha", "Bravo"]);
		expect(columnText(el, "status")).toEqual(["204", t("shell.settings.network.outcome.refused")]);
		expect(columnText(el, "durationMs")[0]).toBe(
			t("shell.settings.network.recent.latencyValue", { ms: 40 }),
		);
		expect(el.querySelector('[data-key="reason"]')).toBeNull();
	});

	it("colours rows and status cells by outcome", () => {
		const { el } = renderRequests([
			request({ host: "ok.example.com" }),
			request({ host: "err.example.com", outcome: NetworkAuditOutcome.Errored }),
			request({ host: "abort.example.com", outcome: NetworkAuditOutcome.Aborted }),
		]);
		const rows = bodyRows(el);
		expect(rows[0]?.className).toContain("network-egress__request--completed");
		expect(rows[1]?.className).toContain("network-egress__request--errored");
		expect(rows[2]?.querySelector(".network-egress__outcome--aborted")).not.toBeNull();
	});

	it("sorts by a header click: ascending, then descending, then back to log order", () => {
		const { el } = renderRequests([
			request({ host: "m.example.com", bytes: 50 }),
			request({ host: "z.example.com", bytes: 5 }),
			request({ host: "a.example.com", bytes: 500 }),
		]);
		const header = () => el.querySelector('.fg-head-cell[data-key="host"]');
		clickEl(header());
		expect(columnText(el, "host")).toEqual(["a.example.com", "m.example.com", "z.example.com"]);
		clickEl(header());
		expect(columnText(el, "host")).toEqual(["z.example.com", "m.example.com", "a.example.com"]);
		clickEl(header());
		expect(columnText(el, "host")).toEqual(["m.example.com", "z.example.com", "a.example.com"]);

		clickEl(el.querySelector('.fg-head-cell[data-key="bytes"]'));
		expect(columnText(el, "host")).toEqual(["z.example.com", "m.example.com", "a.example.com"]);
	});

	it("sorts the app column by display name, not id", () => {
		const { el } = renderRequests([
			request({ appId: "io.example.b" }),
			request({ appId: "io.unknown.zzz" }),
			request({ appId: "io.example.a" }),
		]);
		clickEl(el.querySelector('.fg-head-cell[data-key="appId"]'));
		expect(appNames(el)).toEqual(["Alpha", "Bravo", "io.unknown.zzz"]);
	});

	it("adds the reason column for blocked requests, with a dash for none", () => {
		const { el } = renderRequests(
			[
				request({ outcome: NetworkAuditOutcome.Refused, reason: "privacy-mode" }),
				request({ outcome: NetworkAuditOutcome.Refused, reason: "" }),
			],
			true,
		);
		expect(columnText(el, "reason")).toEqual(["privacy-mode", "—"]);
	});
});

describe("PerAppTable", () => {
	const summary = (partial: Partial<NetworkPerAppSummary>): NetworkPerAppSummary => ({
		appId: "io.example.a",
		lastSeenMs: NOW - 120_000,
		requestCount: 3,
		sentBytes: 10,
		receivedBytes: 2048,
		topHosts: [{ host: "a.example.com", count: 3 }],
		...partial,
	});

	it("draws a row per app with counts, bytes and top hosts", () => {
		const { el } = renderGrid(
			<PerAppTable
				rows={[summary({}), summary({ appId: "io.example.b", requestCount: 9, topHosts: [] })]}
				appNameById={names}
				appIconById={icons}
				onRevoke={() => undefined}
			/>,
		);
		expect(appNames(el)).toEqual(["Alpha", "Bravo"]);
		expect(columnText(el, "requestCount")).toEqual(["3", "9"]);
		expect(columnText(el, "topHosts")).toEqual(["a.example.com (3)", ""]);
	});

	it("sorts by request count from the header", () => {
		const { el } = renderGrid(
			<PerAppTable
				rows={[summary({ requestCount: 9 }), summary({ appId: "io.example.b", requestCount: 2 })]}
				appNameById={names}
				appIconById={icons}
				onRevoke={() => undefined}
			/>,
		);
		clickEl(el.querySelector('.fg-head-cell[data-key="requestCount"]'));
		expect(appNames(el)).toEqual(["Bravo", "Alpha"]);
	});

	it("revokes from the pinned action column, per app", () => {
		const onRevoke = vi.fn();
		const { el } = renderGrid(
			<PerAppTable
				rows={[summary({}), summary({ appId: "io.example.b" })]}
				appNameById={names}
				appIconById={icons}
				onRevoke={onRevoke}
			/>,
		);
		const button = el.querySelector<HTMLButtonElement>(
			'[data-pin="end"] [data-testid="network-egress-revoke-io.example.b"]',
		);
		expect(button?.getAttribute("aria-label")).toBe(t("shell.settings.network.perApp.revoke"));
		clickEl(button);
		expect(onRevoke).toHaveBeenCalledWith("io.example.b");
	});
});

describe("helpers", () => {
	it("maps every outcome to a catalog key", () => {
		for (const outcome of Object.values(NetworkAuditOutcome)) {
			expect(t(outcomeLabelKey(outcome))).not.toMatch(/^\[\?/);
		}
	});

	it("status text is the HTTP status only for completed requests", () => {
		expect(requestStatusText(request({ status: 404 }))).toBe("404");
		expect(requestStatusText(request({ outcome: NetworkAuditOutcome.Aborted }))).toBe(
			t("shell.settings.network.outcome.aborted"),
		);
	});

	it("top hosts keep the first five", () => {
		const hosts = Array.from({ length: 7 }, (_, i) => ({ host: `h${i}`, count: i }));
		expect(formatTopHosts(hosts)).toBe("h0 (0), h1 (1), h2 (2), h3 (3), h4 (4)");
	});

	it("relative time has a dash for an absent timestamp", () => {
		expect(formatRelative(0)).toBe("—");
		expect(formatRelative(Number.NaN)).toBe("—");
	});
});
