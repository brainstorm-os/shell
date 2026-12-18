// @vitest-environment happy-dom
/**
 * Grid-1 render numbers: a 10k-request log through `<RequestsTable>` — first
 * render, then a header-click sort. Excluded from `test:ci` by its name; run it
 * on its own and set `BENCH_OUT` to keep the medians:
 *
 *   BENCH_OUT=/tmp/egress.json bun --bun vitest run packages/shell/src/renderer/settings/network-egress-tables.bench.test.tsx
 *
 * Before the move (tanstack-virtual table, sort = re-render with a sorted
 * array): render 5.97 ms, sort 7.00 ms. The commit body records the after.
 */

import "../test-support/data-grid-dom";
import { writeFileSync } from "node:fs";
import { NetworkAuditOutcome } from "@brainstorm-os/protocol/network-wire-types";
import { afterEach, expect, it } from "vitest";
import {
	bodyRows,
	cleanupGrids,
	clickEl,
	columnText,
	renderGrid,
} from "../test-support/data-grid-dom";
import { RequestsTable } from "./network-egress-tables";

afterEach(cleanupGrids);

const OUTCOMES = Object.values(NetworkAuditOutcome);
const ROWS = Array.from({ length: 10_000 }, (_, i) => ({
	ts: 1_700_000_000_000 - i * 1000,
	appId: `app.${i % 17}`,
	method: "GET",
	host: `h${(i * 7919) % 10_000}.example.com`,
	path: "/",
	status: 200,
	bytes: (i * 31) % 100_000,
	durationMs: i % 900,
	outcome: OUTCOMES[i % OUTCOMES.length] ?? NetworkAuditOutcome.Completed,
	reason: "",
}));
const RUNS = 7;
const WARMUP = 2;

const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

it("renders and sorts a 10k-request log", () => {
	const render: number[] = [];
	const sort: number[] = [];
	for (let run = 0; run < RUNS; run++) {
		let start = performance.now();
		const { el } = renderGrid(
			<RequestsTable
				rows={ROWS}
				appNameById={new Map()}
				appIconById={new Map()}
				showReason={false}
				label="Recent requests"
				emptyKey="shell.settings.network.recent.empty"
				testId="bench"
			/>,
		);
		render.push(performance.now() - start);
		start = performance.now();
		clickEl(el.querySelector('.fg-head-cell[data-key="host"]'));
		sort.push(performance.now() - start);
		expect(bodyRows(el).length).toBeLessThan(100);
		expect(columnText(el, "host")[0]).toBe("h0.example.com");
		cleanupGrids();
	}
	const result = {
		rows: ROWS.length,
		renderMs: median(render.slice(WARMUP)),
		sortMs: median(sort.slice(WARMUP)),
	};
	if (process.env.BENCH_OUT) writeFileSync(process.env.BENCH_OUT, JSON.stringify(result));
});
