/**
 * Font preload (src/fonts/preload.ts): the `<link rel="preload">` of each file
 * face a local slot marks `preload`, its `type` the MIME type its URL's
 * extension names.
 */

import { describe, expect, it } from "vitest";
import { getFontPreloadLinks } from "../../src/fonts/preload.js";
import {
	fileFace,
	googleFace,
	googleSlot,
	localSlot,
	stackSlot,
	systemSlot,
} from "../helpers/engine/fonts.js";

/** A local slot of `family` whose one face, at `src`, asks to be preloaded. */
const preloaded = (family: string, src: string) =>
	localSlot({ family, faces: [fileFace(src, { preload: true })] });

describe("getFontPreloadLinks", () => {
	it.each([
		["a Google face that asks for none", googleSlot()],
		// The CDN answers with CSS, not a font file.
		["a Google face that asks for one", googleSlot({ face: googleFace({ preload: true }) })],
		["a system slot", systemSlot()],
		["a manual stack", stackSlot()],
	])("links nothing for %s", (_what, slot) => {
		expect(getFontPreloadLinks([slot])).toEqual([]);
	});

	it("links a local file as a crossorigin font", () => {
		expect(getFontPreloadLinks([preloaded("Inter", "/fonts/my.woff2")])).toEqual([
			{ href: "/fonts/my.woff2", as: "font", type: "font/woff2", crossorigin: true },
		]);
	});

	it.each([
		["/a.woff2?v=2", "font/woff2"],
		["/a.woff#x", "font/woff"],
		["/a.ttf?v=2", "font/ttf"],
		["/A.TTF", "font/ttf"],
		["/a.OTF", "font/otf"],
		// An extension it does not know, or none, is read as woff2.
		["/a.font", "font/woff2"],
		["https://cdn.example.com/d", "font/woff2"],
	])("types %s by its extension, in any case, past a query or a fragment", (url, type) => {
		const [link] = getFontPreloadLinks([preloaded("A", url)]);
		expect(link.type).toBe(type);
	});

	it("links only the local files among several slots", () => {
		const links = getFontPreloadLinks([
			googleSlot({ face: googleFace({ preload: true }) }),
			preloaded("Custom", "/fonts/custom.woff2"),
		]);
		expect(links.map(({ href }) => href)).toEqual(["/fonts/custom.woff2"]);
	});

	it("links only the faces that opt in", () => {
		const links = getFontPreloadLinks([
			localSlot({
				family: "Satoshi",
				faces: [
					fileFace("/fonts/Satoshi.woff2", { preload: true }),
					fileFace("/fonts/Satoshi-Italic.woff2"),
				],
			}),
		]);
		expect(links.map(({ href }) => href)).toEqual(["/fonts/Satoshi.woff2"]);
	});
});
