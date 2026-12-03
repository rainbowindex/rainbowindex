// @ts-check

/**
 * Where a rebuild spends its time, on either tier.
 *
 * The rebuild-watched column says how long saving a file costs; this says what
 * it is doing. `--tier=library` asks the same of the rebuild-incremental column.
 *
 *   node src/profile.mjs                       # 10k, 60 watched rebuilds
 *   node src/profile.mjs --size=1k --iters=30
 *   node src/profile.mjs --tier=library        # the in-memory tier instead
 *   node src/profile.mjs --out=prof.cpuprofile # keep the last rebuild's raw profile
 *
 * Sampling runs only across each rebuild, as the timed scenario's clock does:
 * not across the cold build, whose full-tree scan every engine pays once, and
 * not across the edit, which is the editor's cost. Self time, not inclusive: the
 * question is which function is burning the CPU, and an inclusive column would
 * put the plugin's own entry point at the top every time and say nothing.
 */

import { writeFile } from "node:fs/promises";
import { Session } from "node:inspector/promises";
import { isMain } from "../../scripts/lib/repo.mjs";
import { choiceOption, positiveOption, readOptions } from "./cli.mjs";
import { ENGINE_IDS, ENGINES } from "./engines/index.mjs";
import { ensureFixtures } from "./fixtures.mjs";
import { loadEngine, openSession, TIER_IDS } from "./harness.mjs";
import { ms } from "./table.mjs";
import { DEFAULT_SIZES, SIZE_IDS } from "./tree.mjs";

/** @typedef {import("node:inspector").Profiler.Profile} Profile */
/** @typedef {import("./harness.mjs").Session} BenchSession */

/**
 * Self time per function over `profiles`, per rebuild, slowest first.
 *
 * @param {readonly Profile[]} profiles
 * @param {number} rebuilds
 */
export function selfTimes(profiles, rebuilds) {
	/** @type {Map<string, {us: number, samples: number}>} */
	const self = new Map();
	for (const profile of profiles) {
		const byId = new Map(profile.nodes.map((n) => [n.id, n]));
		const { samples = [], timeDeltas = [] } = profile;
		// `timeDeltas[i]` is the gap before `samples[i]`, so it is that sample's own
		// share of the wall clock.
		for (let i = 0; i < samples.length; i++) {
			const node = byId.get(samples[i]);
			if (node === undefined) continue;
			const { functionName, url, lineNumber } = node.callFrame;
			// Starting and stopping the profiler is sampled too, and is not the rebuild.
			if (url === "node:inspector") continue;
			// Anonymous frames are unreadable on their own; the file and line are
			// what make a row actionable.
			const where = url
				? `${url.replace(/^file:\/\/.*\/(node_modules|src|dist)\//, "$1/")}:${lineNumber + 1}`
				: "";
			const key = `${functionName || "(anonymous)"}  ${where}`;
			const entry = self.get(key) ?? { us: 0, samples: 0 };
			entry.us += timeDeltas[i] ?? 0;
			entry.samples += 1;
			self.set(key, entry);
		}
	}
	return [...self.entries()]
		.map(([name, v]) => ({ name, ms: v.us / 1000 / rebuilds, samples: v.samples }))
		.sort((a, b) => b.ms - a.ms);
}

/**
 * `iters` rebuilds of an open session, each after an edit, with the profiler
 * sampling the rebuild alone.
 *
 * @param {BenchSession} session
 * @param {number} iters
 * @returns {Promise<{ profiles: Profile[]; rebuildingMs: number }>} A profile per
 *   rebuild, and the wall-clock time they took together.
 */
async function profileRebuilds(session, iters) {
	const profiler = new Session();
	profiler.connect();
	await profiler.post("Profiler.enable");
	// 100 µs. The default 1 ms puts ~150 samples in a 150 ms rebuild, which is
	// too few to separate a 6 ms row from a 16 ms one.
	await profiler.post("Profiler.setSamplingInterval", { interval: 100 });

	/** @type {Profile[]} */
	const profiles = [];
	let rebuildingMs = 0;
	try {
		for (let i = 0; i < iters; i++) {
			await session.edit();
			await profiler.post("Profiler.start");
			const started = performance.now();
			await session.build();
			rebuildingMs += performance.now() - started;
			const { profile } = await profiler.post("Profiler.stop");
			profiles.push(profile);
		}
	} finally {
		profiler.disconnect();
	}
	return { profiles, rebuildingMs };
}

async function main() {
	const { values } = readOptions({
		// The registry's first engine, rainbowindex: the one this repository develops.
		engine: { type: "string", default: ENGINE_IDS[0] },
		// The largest tree a run measures by default: a smaller one's rebuild is
		// over before it has been sampled enough to rank its functions.
		size: { type: "string", default: DEFAULT_SIZES[DEFAULT_SIZES.length - 1] },
		tier: { type: "string", default: "watched" },
		iters: { type: "string", default: "60" },
		top: { type: "string", default: "20" },
		out: { type: "string" },
	});
	const engineId = choiceOption(values.engine, "engine", ENGINE_IDS);
	const size = choiceOption(values.size, "size", SIZE_IDS);
	const tier = choiceOption(values.tier, "tier", TIER_IDS);
	const iters = positiveOption(values.iters, "iters");
	const top = positiveOption(values.top, "top");

	const engine = await loadEngine(engineId);

	const { dir } = await ensureFixtures(size);
	// Cold build, unprofiled: this is the state a dev server is in when someone
	// starts editing, and folding its full-tree scan in would answer a different
	// question than the one this script asks. The session also proves the cache
	// fresh first: one serving yesterday's CSS profiles beautifully, and the shares
	// below would describe nothing.
	const session = await openSession(engine, dir, tier);
	const { profiles, rebuildingMs } = await profileRebuilds(session, iters).finally(() =>
		session.close(),
	);

	if (values.out !== undefined) {
		await writeFile(values.out, JSON.stringify(profiles[profiles.length - 1]));
		console.log(`last rebuild's raw profile → ${values.out}`);
	}

	const rows = selfTimes(profiles, iters);
	const totalMs = rows.reduce((n, r) => n + r.ms, 0);

	console.log(
		`\n${engineId} — ${size}, ${iters} ${tier} rebuilds, ${ms(rebuildingMs / iters)} each ` +
			`(${ms(totalMs)} sampled)\n`,
	);
	console.log("   per rebuild   share  function");
	console.log("   -----------  ------  --------");
	for (const row of rows.slice(0, top)) {
		console.log(
			`   ${ms(row.ms).padStart(11)}  ${((row.ms / totalMs) * 100).toFixed(1).padStart(5)}%  ${row.name}`,
		);
	}

	// The engine's known hot spots, called out by name so a re-measure does not
	// depend on reading twenty lines carefully. They are its watch path's, and say
	// nothing about a library rebuild.
	const hotSpots = tier === "watched" ? (ENGINES[engineId].hotSpots ?? []) : [];
	if (hotSpots.length > 0) console.log("");
	for (const needle of hotSpots) {
		const at = rows.findIndex((r) => r.name.toLowerCase().startsWith(needle.toLowerCase()));
		console.log(
			at === -1
				? `   ${needle.padEnd(12)} absent from the profile`
				: `   ${needle.padEnd(12)} #${at + 1}, ${ms(rows[at].ms)} per rebuild`,
		);
	}
}

if (isMain(import.meta.url)) await main();
