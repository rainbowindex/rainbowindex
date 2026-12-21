/**
 * The preset token (src/project/preset.ts): a theme packed small enough to
 * paste into a terminal, and the refusals that keep anything but a theme out
 * of a project's stylesheet.
 */

import { describe, expect, it } from "vitest";
import { decodePreset, encodePreset } from "../../src/project/preset.js";
import { entry } from "../helpers/fs/test-project.js";
import { throwsDiagnostic } from "../helpers/kit/diagnostics.js";

/** The theme a preset carries: an entry with a palette and a radius. */
const STARTER_THEME = entry("@color { brand: 0.19 265; }\n@rounded { card: 12px; }\n");

/**
 * A refusal: RI-1611 whatever went wrong — a code of the preset's own, so the
 * reference names the fix (`RI-0002`, an integration's option error, would
 * read "pass an absolute path") — saying which way it went wrong.
 */
const refused = (why: RegExp) => throwsDiagnostic("RI-1611", why);

describe("preset tokens", () => {
	it("round-trips a theme, byte for byte", async () => {
		const token = await encodePreset(STARTER_THEME);
		expect(await decodePreset(token)).toBe(STARTER_THEME);
	});

	it("is shorter than the same theme spelled out", async () => {
		// The comparison that matters is against the alternative encoding, not
		// against the source: base64 costs 33% before deflate wins anything back,
		// so on a two-line theme the token is *longer* than the CSS. On a real
		// one — the size of the playground's own starter — it is a third shorter,
		// and that is the case a person pastes into a terminal.
		const real = `${STARTER_THEME}${"@color { c1: 0.1 10; c2: 0.1 20; c3: 0.1 30; c4: 0.1 40; }\n".repeat(12)}`;
		const token = await encodePreset(real);
		const plain = btoa(real).length;
		expect(token.length).toBeLessThan(plain / 2);
		expect(await decodePreset(token)).toBe(real);
	});

	it("takes a link as readily as a token", async () => {
		// The playground hands out a URL, and a person pastes what they copied.
		const token = await encodePreset(STARTER_THEME);
		expect(await decodePreset(`https://rainbowindex.dev/remix#preset=${token}`)).toBe(
			STARTER_THEME,
		);
		expect(await decodePreset(`https://x.test/p?a=1#b=2&preset=${token}`)).toBe(STARTER_THEME);
	});

	it("uses only characters a shell and a URL both leave alone", async () => {
		// Standard base64's `+` and `/` are unsafe in a fragment, and `=` invites
		// a shell to eat the end of the argument.
		const token = await encodePreset(`${STARTER_THEME}\n/* ${"padding ".repeat(40)} */\n`);
		expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
	});

	describe("refuses with RI-1611, and says which way it went wrong", () => {
		it("on nothing, and on a link with no preset in it", async () => {
			await expect(decodePreset("")).rejects.toThrow(refused(/needs a token/));
			await expect(decodePreset("   ")).rejects.toThrow(refused(/needs a token/));
			await expect(decodePreset("https://rainbowindex.dev/remix")).rejects.toThrow(
				refused(/needs a token/),
			);
		});

		it("on a token that was line-wrapped or cut in the paste", async () => {
			const token = await encodePreset(STARTER_THEME);
			const wrapped = `${token.slice(0, 20)}\n${token.slice(20)}`;
			await expect(decodePreset(wrapped)).rejects.toThrow(refused(/cut short or line-wrapped/));
			await expect(decodePreset(token.slice(0, 12))).rejects.toThrow(refused(/didn't unpack/));
		});

		it("on something that unpacks but is not a theme", async () => {
			// The dangerous case: `init` writes what comes out of here into the
			// project's stylesheet, so "it decompressed" is not enough. The encoder
			// checks nothing but size, so it packs a token the decoder must refuse.
			const token = await encodePreset("plain words, no directives anywhere");
			await expect(decodePreset(token)).rejects.toThrow(
				refused(/holds no Rainbow Index directives/),
			);
		});

		it("on a theme that names its directives only in a comment", async () => {
			// A theme is what the compiler would build as an entry: a commented-out
			// `@color` is none, and a theme made of `@ease` alone is one.
			const commented = await encodePreset("/* @color { brand: 0.18 330; } */\n.x { color: red; }");
			await expect(decodePreset(commented)).rejects.toThrow(
				refused(/holds no Rainbow Index directives/),
			);
			const eased = "@ease { snap: cubic-bezier(0.2, 0, 0, 1); }\n";
			expect(await decodePreset(await encodePreset(eased))).toBe(eased);
		});

		it("on a token that unpacks past what a preset may hold", async () => {
			// A small token can unpack to anything, so the cap holds while it unpacks.
			const bomb = new Blob(["@color{}".padEnd(4 * 1024 * 1024, " ")])
				.stream()
				.pipeThrough(new CompressionStream("deflate-raw"));
			const packed = new Uint8Array(await new Response(bomb).arrayBuffer());
			const token = btoa(String.fromCharCode(...packed))
				.replaceAll("+", "-")
				.replaceAll("/", "_")
				.replace(/=+$/, "");
			await expect(decodePreset(token)).rejects.toThrow(refused(/unpacks to more than 64 KB/));
		});

		it("on a theme too large to be one", async () => {
			await expect(encodePreset("@color{}".padEnd(65 * 1024, " "))).rejects.toThrow(
				refused(/at most 64 KB/),
			);
		});
	});
});
