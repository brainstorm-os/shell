import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { appBuildConfig } from "../vite.config.base";

// bookmarks — per-app Vite build. Shared shape lives in apps/vite.config.base.ts;
// only the React plugin is per-app (it resolves from this app's node_modules).
// `worker.format: "es"`: the grid's board layout shares a chunk with its
// lazily imported graph view, whose module worker the default IIFE worker
// format cannot code-split. Bookmarks never renders the graph view.
export default defineConfig({
	...appBuildConfig(__dirname),
	worker: { format: "es" },
	plugins: [react()],
});
