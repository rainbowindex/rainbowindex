import { describe, expect, it } from "vitest";
import { createRi, ri } from "../../../src/merge/index.js";
import { serializeSnapshot } from "../../../src/merge/snapshot.js";
import { codesOf } from "../kit/diagnostics.js";
import {
	claimsFor,
	freshMerge,
	publication,
	publish,
	publishEmptyAfterEach,
	riFor,
	snapshotOf,
} from "./merge.js";

/** A theme under which `text-lg` is a size, and so kept beside a colour. */
const LG = "@text { lg: 1.125rem, 1.5; }";

describe("a theme a test states", () => {
	it("binds ri() to it, the shipped defaults for none", () => {
		expect(riFor()("text-lg text-white")).toBe("text-white");
		expect(riFor(LG)("text-lg text-white")).toBe("text-lg text-white");
		expect(claimsFor("@utility card { border-radius: 4px; }")("card")).not.toEqual([]);
	});
});

describe("publish", () => {
	publishEmptyAfterEach();

	it("publishes a theme's snapshot to the default ri(), and answers it", () => {
		const published = publish(LG);
		expect(ri("text-lg text-white")).toBe("text-lg text-white");
		expect(createRi(published)("text-lg text-white")).toBe("text-lg text-white");
	});
});

describe("publication", () => {
	publishEmptyAfterEach();

	it("is one of the test's own: what it publishes reaches its ri(), not the process's", () => {
		const own = publication();
		const published = own.publish(LG);
		expect(own.ri("text-lg text-white")).toBe("text-lg text-white");
		expect(own.createRi()("text-lg text-white")).toBe("text-lg text-white");
		expect(own.cache.size).toBe(1);
		expect(ri("text-lg text-white")).toBe("text-white");
		expect(createRi(published)("text-lg text-white")).toBe("text-lg text-white");
	});
});

describe("freshMerge", () => {
	it("is a module state nothing has published to, and the console from its load", async () => {
		const { ri: fresh, out } = await freshMerge();
		fresh("p-4", "text-lg");
		expect(codesOf(out.warns)).toEqual(["RI-2004"]);
	});

	it("publishes within its own graph, a generated module's snapshot read there", async () => {
		const merge = await freshMerge({ env: { NODE_ENV: "production" } });
		const generated = JSON.parse(JSON.stringify(serializeSnapshot(snapshotOf(LG))));
		merge.publishSnapshot(merge.hydrateSnapshot(generated));
		expect(merge.ri("text-lg text-white")).toBe("text-lg text-white");
		expect(merge.createRi(merge.hydrateSnapshot(generated))("text-lg text-white")).toBe(
			"text-lg text-white",
		);
		expect(merge.out.warns).toEqual([]);
	});
});
