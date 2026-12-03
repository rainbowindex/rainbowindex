/**
 * A theme edit under `vite dev`, through a real dev server and its HMR socket.
 *
 * The hook-level tests in vite-snapshot.test.ts assert that a hot update of a
 * file the theme rests on names the snapshot module beside the stylesheet.
 * Vite sends an update only for the modules a hot update names, so a plugin
 * that named none left the page publishing the theme it loaded with until a
 * full reload. What reaches the browser is the update payload, so that is what
 * this reads.
 *
 * The page imports `rainbowindex`, which the linked app resolves to the built
 * browser entry; the server has to find it to serve the page, so the suite
 * runs only where it is built.
 */

import { createServer, type ViteDevServer } from "vite";
import { afterEach, describe, expect, it, type TestOptions } from "vitest";
import { ACTIVATE, read, write } from "../helpers/test-project.js";
import { eventually } from "../helpers/eventually.js";
import rainbowindex from "../../src/integrations/vite.js";
import { describeOnBuild } from "../helpers/dist.js";
import { linkedViteApp } from "../helpers/vite-app.js";
import { SNAPSHOT_URL } from "../helpers/vite.js";

interface HotUpdate {
	type: string;
	updates?: { type: string; path: string }[];
}

let server: ViteDevServer | undefined;
let socket: WebSocket | undefined;

// Before the app's folder goes, which is when the test finishes.
afterEach(async () => {
	socket?.close();
	await server?.close();
	socket = undefined;
	server = undefined;
});

/** A Vite app whose entry imports its stylesheet and calls `ri()`. */
function app(css: string): string {
	return linkedViteApp({
		"src/styles.css": css,
		"src/main.ts":
			'import "./styles.css";\nimport { ri } from "rainbowindex";\ndocument.body.className = ri("text-hero text-white");\n',
	});
}

/** Start the server, load the page's modules as a browser would, and listen on the HMR socket. */
async function serve(root: string, ...alsoLoad: string[]): Promise<HotUpdate[]> {
	server = await createServer({
		root,
		configFile: false,
		logLevel: "silent",
		plugins: [rainbowindex()],
		server: { port: 0, strictPort: false },
		optimizeDeps: { noDiscovery: true, include: [] },
	});
	await server.listen();
	const origin = server.resolvedUrls?.local[0];
	if (origin === undefined) throw new Error("the dev server has no local URL");

	const messages: HotUpdate[] = [];
	const ws = new WebSocket(origin.replace(/^http/, "ws"), "vite-hmr");
	socket = ws;
	ws.addEventListener("message", (event) => messages.push(JSON.parse(String(event.data))));
	await new Promise((open) => ws.addEventListener("open", open, { once: true }));

	for (const path of ["/", "/src/main.ts", "/src/styles.css", SNAPSHOT_URL, ...alsoLoad]) {
		const response = await fetch(new URL(path, origin));
		await response.text();
		expect(response.ok, path).toBe(true);
	}
	return messages;
}

/**
 * The paths the hot updates in `messages` name, once one names `awaited`; a
 * wait that times out fails, saying what was awaited and what came.
 */
async function updatedPaths(messages: HotUpdate[], awaited: string): Promise<string[]> {
	const paths = () =>
		messages.flatMap((message) => (message.updates ?? []).map((update) => update.path));
	await eventually(`a hot update of ${awaited}`, () => paths().includes(awaited), {
		timeout: 5_000,
		detail: () => `updated: ${paths().join(", ") || "nothing"}`,
	});
	return paths();
}

const describeBuilt = describeOnBuild({ reads: ["dist/browser.mjs"] });

/**
 * The client end of the HMR socket is the global `WebSocket`, which Node.js has
 * from 22 on and 20 does not. CI runs the suite on 20.19 as well as 24, so on 20
 * this skips, saying why, and the Node 24 job is the one that runs it.
 */
const describeServed =
	typeof WebSocket === "function"
		? describeBuilt
		: (name: string, options: TestOptions, body: () => void) =>
				describe.skip(
					`${name} (skipped: Node.js ${process.versions.node} has no global WebSocket)`,
					options,
					body,
				);

describeServed("vite dev — a theme edit", { timeout: 30_000 }, () => {
	it("sends the snapshot module with the stylesheet's hot update", async () => {
		const root = app(`${ACTIVATE}@text { hero: 3rem; }\n`);
		const messages = await serve(root);

		write(root, "src/styles.css", `${ACTIVATE}@text { hero: 3rem; jumbo: 5rem; }\n`);
		const paths = await updatedPaths(messages, SNAPSHOT_URL);

		expect(paths).toContain("/src/styles.css");
		expect(paths).toContain(SNAPSHOT_URL);
	});

	it("sends no snapshot for an edit to a stylesheet that is not a Rainbow Index entry", async () => {
		const root = app(`${ACTIVATE}@text { hero: 3rem; }\n`);
		write(root, "src/page.css", ".page { color: red; }\n");
		write(root, "src/main.ts", `import "./page.css";\n${read(root, "src/main.ts")}`);
		const messages = await serve(root, "/src/page.css");

		write(root, "src/page.css", ".page { color: blue; }\n");
		const paths = await updatedPaths(messages, "/src/page.css");

		expect(paths).toContain("/src/page.css");
		expect(paths).not.toContain(SNAPSHOT_URL);
	});
});
