import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

// Pool-size cap: vitest's default spawns one worker per core (10 on a
// M2 Pro), and each fork imports the heavy module graph (pixi.js +
// Lexical + Yjs + react-dom). On a 16 GB workstation that's too tight
// once a handful of test files are mid-flight, so the default caps
// workers at 4. `BRAINSTORM_VITEST_MAX_WORKERS` lets a fatter CI host
// raise it. Vitest 4 flattened `poolOptions.forks.maxForks` → top-level
// `maxWorkers`.
const MAX_WORKERS_DEFAULT = 4;
const maxWorkersFromEnv = Number.parseInt(process.env.BRAINSTORM_VITEST_MAX_WORKERS ?? "", 10);
const MAX_WORKERS =
	Number.isFinite(maxWorkersFromEnv) && maxWorkersFromEnv > 0
		? maxWorkersFromEnv
		: MAX_WORKERS_DEFAULT;

export default defineConfig({
	// The dev MCP server (`tools/mcp-server`) lives at the harness root post-
	// restructure and is reached via a local `app/tools/mcp-server` symlink. Its
	// jsdom-env tests resolve to that real (out-of-app-root) path, so allow the
	// parent dir to be served by vite's dev-server file pipeline.
	server: { fs: { allow: [".", ".."] } },
	test: {
		include: [
			"packages/*/src/**/*.test.{ts,tsx}",
			// Native NAPI-RS smoke + argon2id contract tests (NAPI-1+). The .node
			// binary is built by the root `pretest` script; without it these
			// fail to import `../index.js` — a real signal, not a skip.
			"packages/native/test/**/*.test.ts",
			"packages/native-image/test/**/*.test.ts",
			// Per-app tests for first-party apps under `apps/`. The implementation
			// plan in docs/apps/42-file-manager-implementation.md (and future
			// per-app plans) places tests under `apps/<name>/tests/`.
			"apps/*/tests/**/*.test.{ts,tsx}",
			"apps/*/src/**/*.test.{ts,tsx}",
			// Dev tooling tests (Stage 0.10+: `tools/mcp-server`).
			"tools/*/tests/**/*.test.{ts,tsx}",
			"tools/*/src/**/*.test.{ts,tsx}",
			// Top-level `tools/check-*.mjs` lint gates (12.15: check-app-i18n).
			"tools/*.test.mjs",
			// Soak harness unit tests (Stage 10.9a). The Playwright spec
			// under `tests/soak/specs/` is excluded by its `.spec.ts`
			// suffix; only `.test.ts` library tests run under vitest.
			"tests/soak/lib/**/*.test.ts",
			// Perf-harness library tests (12.7). Same convention as soak:
			// only `.test.ts` runs under vitest; the Playwright specs in
			// `tests/perf/specs/` are excluded by their `.spec.ts` suffix.
			"tests/perf/lib/**/*.test.ts",
		],
		environment: "node",
		pool: "forks",
		maxWorkers: MAX_WORKERS,
		// The default 5s budget is too tight for the heaviest categories once
		// the whole monorepo runs under the 4-worker cap: the repo-walking
		// structural guards (tools/mcp-server/tests/*-check), per-app boot-smoke
		// dynamic `import()`s (heavy transitive graph), and the Argon2id-backed
		// app-lock/vault tests all brush 5–17s under parallel contention and
		// flake nondeterministically. They pass deterministically with headroom.
		testTimeout: 30_000,
		hookTimeout: 30_000,
		coverage: {
			provider: "v8",
			reporter: ["text", "lcov", "html"],
			include: ["packages/*/src/**/*.{ts,tsx}", "tools/*/src/**/*.{ts,tsx}"],
			exclude: [
				"**/*.test.{ts,tsx}",
				"**/*.d.ts",
				"packages/shell/src/main/test-support/**",
				"packages/shell/src/renderer/test-support/**",
				"packages/shell/src/renderer/main.tsx",
				"packages/shell/src/renderer/index.html",
				"packages/*/dist/**",
				"packages/*/out/**",
				"tools/*/dist/**",
				"tools/mcp-server/src/index.ts",
			],
			thresholds: {
				lines: 70,
				statements: 70,
				functions: 70,
				branches: 70,
			},
		},
	},
	resolve: {
		alias: {
			// `react-dom` is a workspace runtime dep of `packages/shell`
			// (symlinked into its node_modules) but only a *devDependency*
			// of `packages/sdk` — bun materialises `react`'s peer symlink
			// there but not `react-dom`'s, so the sdk property-ui
			// `*.test.tsx` files (the only `react-dom/client` importers
			// outside the shell) fail to resolve it under vitest. Pin both
			// specifiers to the shell's resolvable copy so resolution is
			// deterministic regardless of which package context imports it.
			// Test-only (vitest config); production property-ui runs in the
			// shell where react-dom is properly linked. Longer prefix first
			// per the ordering rule below.
			"react-dom/client": resolve(__dirname, "packages/shell/node_modules/react-dom/client.js"),
			"react-dom": resolve(__dirname, "packages/shell/node_modules/react-dom"),
			"@brainstorm-os/tokens": resolve(__dirname, "packages/tokens/src/index.ts"),
			// Subpath exports — must precede the bare `@brainstorm-os/sdk` entry
			// so the longer prefix wins (alias matching is order-sensitive),
			// else `@brainstorm-os/sdk/resizable` rewrites to `…/index.ts/resizable`.
			"@brainstorm-os/sdk/app-tool-args": resolve(__dirname, "packages/sdk/src/app-tool-args.ts"),
			"@brainstorm-os/sdk/tool-outcome.css": resolve(
				__dirname,
				"packages/sdk/src/tool-outcome/tool-outcome.css",
			),
			"@brainstorm-os/sdk/tool-outcome": resolve(__dirname, "packages/sdk/src/tool-outcome/index.ts"),
			"@brainstorm-os/sdk/run-changes.css": resolve(
				__dirname,
				"packages/sdk/src/run-changes/run-changes.css",
			),
			"@brainstorm-os/sdk/run-changes": resolve(__dirname, "packages/sdk/src/run-changes/index.ts"),
			"@brainstorm-os/sdk/proposal-tray.css": resolve(
				__dirname,
				"packages/sdk/src/proposal-tray/proposal-tray.css",
			),
			"@brainstorm-os/sdk/proposal-tray": resolve(
				__dirname,
				"packages/sdk/src/proposal-tray/index.ts",
			),
			"@brainstorm-os/sdk/tool-arg-prompt.css": resolve(
				__dirname,
				"packages/sdk/src/tool-arg-prompt/tool-arg-prompt.css",
			),
			"@brainstorm-os/sdk/tool-arg-prompt": resolve(
				__dirname,
				"packages/sdk/src/tool-arg-prompt/index.ts",
			),
			"@brainstorm-os/sdk/app-tool-commands": resolve(
				__dirname,
				"packages/sdk/src/app-tool-commands.tsx",
			),
			"@brainstorm-os/sdk/property-ui/pure": resolve(
				__dirname,
				"packages/sdk/src/property-ui-pure.ts",
			),
			// `.css` must precede the bare `…/dictionary-editor` (JS) alias — the
			// prefix matcher would otherwise rewrite it to `…/dictionary-editor.tsx.css`.
			"@brainstorm-os/sdk/property-ui/dictionary-editor.css": resolve(
				__dirname,
				"packages/sdk/src/property-ui/dictionary-editor.css",
			),
			"@brainstorm-os/sdk/property-ui/dictionary-editor": resolve(
				__dirname,
				"packages/sdk/src/property-ui/dictionary-editor.tsx",
			),
			"@brainstorm-os/sdk/property-ui": resolve(__dirname, "packages/sdk/src/property-ui.ts"),
			// `.css` first — the prefix matcher would otherwise rewrite
			// `…/layout-view.css` to `…/layout-view/index.ts.css`.
			"@brainstorm-os/sdk/layout-view.css": resolve(
				__dirname,
				"packages/sdk/src/layout-view/layout-view.css",
			),
			"@brainstorm-os/sdk/layout-view": resolve(__dirname, "packages/sdk/src/layout-view/index.ts"),
			"@brainstorm-os/sdk/layout-chrome.css": resolve(
				__dirname,
				"packages/sdk/src/layout-chrome/layout-chrome.css",
			),
			"@brainstorm-os/sdk/layout-chrome": resolve(
				__dirname,
				"packages/sdk/src/layout-chrome/index.ts",
			),
			"@brainstorm-os/sdk/segmented.css": resolve(
				__dirname,
				"packages/sdk/src/segmented/segmented.css",
			),
			"@brainstorm-os/sdk/resizable": resolve(__dirname, "packages/sdk/src/resizable.ts"),
			"@brainstorm-os/sdk/searchbar": resolve(__dirname, "packages/sdk/src/searchbar/index.ts"),
			"@brainstorm-os/sdk/perf": resolve(__dirname, "packages/sdk/src/perf.ts"),
			"@brainstorm-os/sdk/date-buckets": resolve(__dirname, "packages/sdk/src/date-buckets.ts"),
			"@brainstorm-os/sdk/date-formatters": resolve(__dirname, "packages/sdk/src/date-formatters.ts"),
			"@brainstorm-os/sdk/format-bytes": resolve(__dirname, "packages/sdk/src/format-bytes.ts"),
			"@brainstorm-os/sdk/path-names": resolve(__dirname, "packages/sdk/src/path-names.ts"),
			"@brainstorm-os/sdk/find-replace": resolve(__dirname, "packages/sdk/src/find-replace/index.ts"),
			"@brainstorm-os/sdk/frustum-cull": resolve(__dirname, "packages/sdk/src/frustum-cull.ts"),
			"@brainstorm-os/sdk/in-memory-entities": resolve(
				__dirname,
				"packages/sdk/src/in-memory-entities.ts",
			),
			"@brainstorm-os/sdk/system-entities": resolve(__dirname, "packages/sdk/src/system-entities.ts"),
			"@brainstorm-os/sdk/predicate-eval": resolve(
				__dirname,
				"packages/sdk/src/predicate-eval/index.ts",
			),
			"@brainstorm-os/sdk/note-references": resolve(__dirname, "packages/sdk/src/note-references.ts"),
			"@brainstorm-os/sdk/language-detect": resolve(__dirname, "packages/sdk/src/language-detect.ts"),
			"@brainstorm-os/sdk/code-highlight": resolve(
				__dirname,
				"packages/sdk/src/code-highlight/index.ts",
			),
			"@brainstorm-os/sdk/selection": resolve(__dirname, "packages/sdk/src/selection.ts"),
			"@brainstorm-os/sdk/codec-helpers": resolve(__dirname, "packages/sdk/src/codec-helpers.ts"),
			"@brainstorm-os/sdk/sanitize-text": resolve(__dirname, "packages/sdk/src/sanitize-text.ts"),
			"@brainstorm-os/sdk/spellcheck-menu": resolve(__dirname, "packages/sdk/src/spellcheck-menu.ts"),
			"@brainstorm-os/sdk/spellcheck": resolve(__dirname, "packages/sdk/src/spellcheck.ts"),
			"@brainstorm-os/sdk/peer-presence": resolve(__dirname, "packages/sdk/src/peer-presence.ts"),
			// `.css` must precede the bare `…/presence-stack` (JS) alias — the
			// prefix matcher otherwise falls through to the bare `@brainstorm-os/sdk`
			// entry and rewrites to `…/index.ts/presence-stack.css`, which is the
			// exact "Failed to resolve import" that red-flagged the database
			// app's boot-smoke suite (its app.ts imports this stylesheet).
			"@brainstorm-os/sdk/presence-stack.css": resolve(
				__dirname,
				"packages/sdk/src/presence-stack/presence-stack.css",
			),
			"@brainstorm-os/sdk/self-display-name": resolve(
				__dirname,
				"packages/sdk/src/use-self-display-name.ts",
			),
			"@brainstorm-os/sdk/presence-stack": resolve(
				__dirname,
				"packages/sdk/src/presence-stack/index.ts",
			),
			"@brainstorm-os/sdk/storage-repository": resolve(
				__dirname,
				"packages/sdk/src/storage-repository.ts",
			),
			"@brainstorm-os/sdk/last-viewed": resolve(__dirname, "packages/sdk/src/last-viewed.ts"),
			"@brainstorm-os/sdk/panel-state": resolve(__dirname, "packages/sdk/src/panel-state.ts"),
			"@brainstorm-os/sdk/lock-button": resolve(__dirname, "packages/sdk/src/lock-button/index.ts"),
			"@brainstorm-os/sdk/entity-icon": resolve(__dirname, "packages/sdk/src/entity-icon.ts"),
			"@brainstorm-os/sdk/entity-title": resolve(__dirname, "packages/sdk/src/entity-title.ts"),
			"@brainstorm-os/sdk/entity-authorship": resolve(
				__dirname,
				"packages/sdk/src/entity-authorship.ts",
			),
			"@brainstorm-os/sdk/entity-lock": resolve(__dirname, "packages/sdk/src/entity-lock.ts"),
			"@brainstorm-os/sdk/task-state": resolve(__dirname, "packages/sdk/src/task-state.ts"),
			"@brainstorm-os/sdk/tab-identity": resolve(__dirname, "packages/sdk/src/tab-identity.ts"),
			"@brainstorm-os/sdk/entity-cover": resolve(__dirname, "packages/sdk/src/entity-cover.ts"),
			"@brainstorm-os/sdk/entity-body-copy": resolve(
				__dirname,
				"packages/sdk/src/entity-body-copy.ts",
			),
			"@brainstorm-os/sdk/templates": resolve(__dirname, "packages/sdk/src/templates.ts"),
			"@brainstorm-os/sdk/entity-drag": resolve(__dirname, "packages/sdk/src/entity-drag.ts"),
			"@brainstorm-os/sdk/os-file-drop": resolve(__dirname, "packages/sdk/src/os-file-drop/index.ts"),
			"@brainstorm-os/sdk/backlinks": resolve(__dirname, "packages/sdk/src/backlinks.ts"),
			"@brainstorm-os/sdk/object-dnd": resolve(__dirname, "packages/sdk/src/object-dnd/index.ts"),
			"@brainstorm-os/sdk/icon-picker": resolve(__dirname, "packages/sdk/src/icon-picker/index.ts"),
			"@brainstorm-os/sdk/cover-picker": resolve(__dirname, "packages/sdk/src/cover-picker/index.ts"),
			// `.css` before the bare JS alias (same ordering rule as above).
			"@brainstorm-os/sdk/color-picker.css": resolve(
				__dirname,
				"packages/sdk/src/color-picker/color-picker.css",
			),
			"@brainstorm-os/sdk/color-picker": resolve(__dirname, "packages/sdk/src/color-picker/index.ts"),
			"@brainstorm-os/sdk/picker-host": resolve(__dirname, "packages/sdk/src/picker-host.tsx"),
			"@brainstorm-os/sdk/recurrence-labels": resolve(
				__dirname,
				"packages/sdk/src/i18n/recurrence-labels.ts",
			),
			"@brainstorm-os/sdk/recurrence-edit": resolve(__dirname, "packages/sdk/src/recurrence-edit.ts"),
			"@brainstorm-os/sdk/reminder-schedule": resolve(
				__dirname,
				"packages/sdk/src/reminder-schedule.ts",
			),
			// `.css` before the bare JS alias (same ordering rule as above).
			"@brainstorm-os/sdk/recurrence-editor.css": resolve(
				__dirname,
				"packages/sdk/src/recurrence-editor/recurrence-editor.css",
			),
			"@brainstorm-os/sdk/recurrence-editor": resolve(
				__dirname,
				"packages/sdk/src/recurrence-editor/index.ts",
			),
			"@brainstorm-os/sdk/i18n": resolve(__dirname, "packages/sdk/src/i18n/common-labels.ts"),
			"@brainstorm-os/sdk/i18n-react": resolve(__dirname, "packages/sdk/src/i18n/react.tsx"),
			"@brainstorm-os/sdk/object-menu": resolve(__dirname, "packages/sdk/src/object-menu/index.ts"),
			"@brainstorm-os/sdk/contributed-actions": resolve(
				__dirname,
				"packages/sdk/src/contributed-actions/index.ts",
			),
			// `.css` before the bare JS alias (same ordering rule as above).
			"@brainstorm-os/sdk/fancy-grid.css": resolve(
				__dirname,
				"packages/sdk/src/fancy-grid/fancy-grid.css",
			),
			"@brainstorm-os/sdk/fancy-grid/sidebar-grid.css": resolve(
				__dirname,
				"packages/sdk/src/fancy-grid/sidebar-grid.css",
			),
			"@brainstorm-os/sdk/fancy-grid/testing": resolve(
				__dirname,
				"packages/sdk/src/fancy-grid/testing.ts",
			),
			"@brainstorm-os/sdk/fancy-grid": resolve(__dirname, "packages/sdk/src/fancy-grid/index.ts"),
			"@brainstorm-os/sdk/menus.css": resolve(__dirname, "packages/sdk/src/menus/menus.css"),
			"@brainstorm-os/sdk/menus": resolve(__dirname, "packages/sdk/src/menus/index.ts"),
			// `.css` must precede the bare `…/tooltip` (JS) alias — the prefix
			// matcher would otherwise rewrite it to `…/tooltip/index.ts.css`.
			"@brainstorm-os/sdk/tooltip.css": resolve(__dirname, "packages/sdk/src/tooltip/tooltip.css"),
			"@brainstorm-os/sdk/tooltip": resolve(__dirname, "packages/sdk/src/tooltip/index.ts"),
			"@brainstorm-os/sdk/widget": resolve(__dirname, "packages/sdk/src/widget/index.tsx"),
			// `.css` before the bare JS alias (same ordering rule as above).
			"@brainstorm-os/sdk/select-menu.css": resolve(
				__dirname,
				"packages/sdk/src/select-menu/select-menu.css",
			),
			"@brainstorm-os/sdk/select-menu": resolve(__dirname, "packages/sdk/src/select-menu/index.ts"),
			// `.css` alias before the base so the matcher doesn't rewrite it to
			// `…/composer-context/index.ts.css`.
			"@brainstorm-os/sdk/composer-context.css": resolve(
				__dirname,
				"packages/sdk/src/composer-context/composer-context.css",
			),
			"@brainstorm-os/sdk/composer-context": resolve(
				__dirname,
				"packages/sdk/src/composer-context/index.ts",
			),
			"@brainstorm-os/sdk/icon": resolve(__dirname, "packages/sdk/src/icon/index.ts"),
			"@brainstorm-os/sdk/typography": resolve(__dirname, "packages/sdk/src/typography/index.ts"),
			"@brainstorm-os/sdk/popover": resolve(__dirname, "packages/sdk/src/popover/index.ts"),
			// `.css` precedes the bare JS alias so the longer prefix wins.
			"@brainstorm-os/sdk/version-history.css": resolve(
				__dirname,
				"packages/sdk/src/version-history/version-history.css",
			),
			"@brainstorm-os/sdk/version-history": resolve(
				__dirname,
				"packages/sdk/src/version-history/index.ts",
			),
			"@brainstorm-os/sdk/share-dialog.css": resolve(
				__dirname,
				"packages/sdk/src/share-dialog/share-dialog.css",
			),
			"@brainstorm-os/sdk/share-dialog": resolve(__dirname, "packages/sdk/src/share-dialog/index.ts"),
			"@brainstorm-os/sdk/shortcut": resolve(__dirname, "packages/sdk/src/shortcut/index.ts"),
			"@brainstorm-os/sdk/nav-history": resolve(__dirname, "packages/sdk/src/nav-history/index.ts"),
			"@brainstorm-os/sdk/a11y": resolve(__dirname, "packages/sdk/src/a11y/index.ts"),
			"@brainstorm-os/sdk/analytics": resolve(__dirname, "packages/sdk/src/analytics/index.ts"),
			"@brainstorm-os/sdk/date-pager": resolve(__dirname, "packages/sdk/src/date-pager/index.ts"),
			"@brainstorm-os/sdk/date-grid": resolve(__dirname, "packages/sdk/src/date-grid/index.ts"),
			"@brainstorm-os/sdk/calendar": resolve(__dirname, "packages/sdk/src/calendar/index.ts"),
			"@brainstorm-os/sdk/panel-toggle": resolve(__dirname, "packages/sdk/src/panel-toggle/index.ts"),
			"@brainstorm-os/sdk/confirm-memory": resolve(__dirname, "packages/sdk/src/confirm-memory.ts"),
			"@brainstorm-os/sdk/icon-recents": resolve(
				__dirname,
				"packages/sdk/src/icon-picker/recent-icons.ts",
			),
			"@brainstorm-os/sdk/pdf-engine": resolve(__dirname, "packages/sdk/src/pdf-engine/index.ts"),
			"@brainstorm-os/sdk/checkbox": resolve(__dirname, "packages/sdk/src/checkbox/index.ts"),
			"@brainstorm-os/sdk/count-badge": resolve(__dirname, "packages/sdk/src/count-badge/index.ts"),
			"@brainstorm-os/sdk/properties-panel": resolve(
				__dirname,
				"packages/sdk/src/properties-panel/index.tsx",
			),
			"@brainstorm-os/sdk/layout-resolver": resolve(__dirname, "packages/sdk/src/layout-resolver.ts"),
			"@brainstorm-os/sdk/block-frame/inner": resolve(
				__dirname,
				"packages/sdk/src/block-frame/inner-transport.ts",
			),
			"@brainstorm-os/sdk/block-frame": resolve(__dirname, "packages/sdk/src/block-frame/index.ts"),
			"@brainstorm-os/sdk/block-registry": resolve(
				__dirname,
				"packages/sdk/src/block-registry/index.ts",
			),
			"@brainstorm-os/sdk/block-mount": resolve(__dirname, "packages/sdk/src/block-mount/index.ts"),
			"@brainstorm-os/sdk/block-runtime": resolve(
				__dirname,
				"packages/sdk/src/block-runtime/index.ts",
			),
			"@brainstorm-os/sdk/export-file": resolve(__dirname, "packages/sdk/src/export-file/index.ts"),
			"@brainstorm-os/sdk/export-popover": resolve(
				__dirname,
				"packages/sdk/src/export-popover/index.ts",
			),
			"@brainstorm-os/sdk/site-export": resolve(__dirname, "packages/sdk/src/site-export/index.ts"),
			"@brainstorm-os/sdk/formula": resolve(__dirname, "packages/sdk/src/formula/index.ts"),
			"@brainstorm-os/sdk/entity-export": resolve(
				__dirname,
				"packages/sdk/src/entity-export/index.ts",
			),
			"@brainstorm-os/sdk/virtual-list": resolve(__dirname, "packages/sdk/src/virtual-list/index.ts"),
			// CSS subpaths — apps `import "@brainstorm-os/sdk/app-theme.css"` for
			// shared chrome; vitest's resolver doesn't consult the package
			// `exports` map by default, so boot-smoke tests fail without these.
			"@brainstorm-os/sdk/app-theme.css": resolve(__dirname, "packages/sdk/src/app-theme.css"),
			"@brainstorm-os/sdk/searchbar/searchbar.css": resolve(
				__dirname,
				"packages/sdk/src/searchbar/searchbar.css",
			),
			"@brainstorm-os/sdk/checkbox/checkbox.css": resolve(
				__dirname,
				"packages/sdk/src/checkbox/checkbox.css",
			),
			"@brainstorm-os/sdk/count-badge.css": resolve(
				__dirname,
				"packages/sdk/src/count-badge/count-badge.css",
			),
			"@brainstorm-os/sdk/properties-panel/properties-panel.css": resolve(
				__dirname,
				"packages/sdk/src/properties-panel/properties-panel.css",
			),
			"@brainstorm-os/sdk/property-ui/cells.css": resolve(
				__dirname,
				"packages/sdk/src/property-ui/cells.css",
			),
			"@brainstorm-os/sdk/virtual-list.css": resolve(
				__dirname,
				"packages/sdk/src/virtual-list/virtual-list.css",
			),
			"@brainstorm-os/sdk/coming-soon/coming-soon.css": resolve(
				__dirname,
				"packages/sdk/src/coming-soon/coming-soon.css",
			),
			"@brainstorm-os/sdk/coming-soon": resolve(__dirname, "packages/sdk/src/coming-soon/index.ts"),
			"@brainstorm-os/sdk/empty-state.css": resolve(
				__dirname,
				"packages/sdk/src/empty-state/empty-state.css",
			),
			"@brainstorm-os/sdk/empty-state": resolve(__dirname, "packages/sdk/src/empty-state/index.ts"),
			"@brainstorm-os/sdk/markdown.css": resolve(__dirname, "packages/sdk/src/markdown/markdown.css"),
			"@brainstorm-os/sdk/markdown": resolve(__dirname, "packages/sdk/src/markdown/index.tsx"),
			"@brainstorm-os/sdk": resolve(__dirname, "packages/sdk/src/index.ts"),
			"@brainstorm-os/sdk-types": resolve(__dirname, "packages/sdk-types/src/index.ts"),
			"@brainstorm-os/react-yjs": resolve(__dirname, "packages/react-yjs/src/index.ts"),
			// CSS subpaths must precede the bare `@brainstorm-os/editor` alias — else
			// it swallows the `/editor.css` suffix into `index.ts/editor.css`
			// (boot-smoke evaluates an app entry that imports the stylesheet).
			"@brainstorm-os/editor/editor.css": resolve(__dirname, "packages/editor/src/editor.css"),
			"@brainstorm-os/editor/editor-theme.css": resolve(
				__dirname,
				"packages/editor/src/editor-theme.css",
			),
			"@brainstorm-os/editor": resolve(__dirname, "packages/editor/src/index.ts"),
			"@brainstorm-os/cli": resolve(__dirname, "packages/cli/src/index.ts"),
			"@renderer": resolve(__dirname, "packages/shell/src/renderer"),
		},
	},
});
