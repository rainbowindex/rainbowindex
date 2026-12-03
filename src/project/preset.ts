/**
 * A theme, small enough to paste into a terminal.
 *
 * The playground has no server — that is the point of it — so a theme built
 * there cannot be stored somewhere and fetched back by id. The token *is* the
 * theme: deflated, base64url'd, and decoded locally by `rainbowindex init
 * --preset`. Nothing is uploaded, nothing expires, and a token pasted into a
 * chat window still works in a year.
 *
 * `CompressionStream` rather than `node:zlib`, because this module is reached
 * from a browser as well: it is the one deflate both runtimes have, and using
 * the same one on both sides is what makes a token produced by the page
 * readable by the command. That makes the two functions async.
 *
 * In `project/` because both of its readers stand above it and neither may
 * read the other: `rainbowindex/editor` (the playground's encoder) and the
 * CLI (`init --preset`'s decoder). It is no directive: it reads a theme's
 * text whole, asking the directive layer only whether it activates.
 */

import { type DiagnosticError, stop } from "../diagnostics.js";
import { hasEntryActivation } from "../directives/activation.js";

/** RI-1611, why a preset cannot be used, to throw where `init` stops. */
function presetError(text: string): DiagnosticError {
	return stop("RI-1611", text);
}

/** What a token may hold, so a paste cannot become an arbitrary write. */
const MAX_THEME_BYTES = 64 * 1024;

/**
 * Base64url, because a token is typed into a shell and pasted into a URL.
 * Standard base64's `+` and `/` are not safe in either, and `=` invites a
 * shell to eat it.
 */
function toBase64Url(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(token: string): Uint8Array<ArrayBuffer> {
	const padded = token.replaceAll("-", "+").replaceAll("_", "/");
	const binary = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, "="));
	return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** The stream of `data` through `stream`. */
function through(
	data: Uint8Array<ArrayBuffer>,
	stream: TransformStream,
): ReadableStream<Uint8Array<ArrayBuffer>> {
	return new Blob([data]).stream().pipeThrough(stream);
}

/** The bytes a stream holds, or `null` as soon as it holds more than `limit`: it is read no further. */
async function readUpTo(
	stream: ReadableStream<Uint8Array<ArrayBuffer>>,
	limit: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
	const reader = stream.getReader();
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return new Uint8Array(await new Blob(chunks).arrayBuffer());
		size += value.byteLength;
		if (size > limit) {
			await reader.cancel();
			return null;
		}
		chunks.push(value);
	}
}

/** Pack a theme's CSS into a token. */
export async function encodePreset(css: string): Promise<string> {
	const bytes = new TextEncoder().encode(css);
	if (bytes.byteLength > MAX_THEME_BYTES) {
		throw presetError(
			`A preset holds at most ${MAX_THEME_BYTES / 1024} KB of CSS; this one is ${Math.ceil(bytes.byteLength / 1024)} KB.`,
		);
	}
	const packed = new Response(through(bytes, new CompressionStream("deflate-raw")));
	return toBase64Url(new Uint8Array(await packed.arrayBuffer()));
}

/**
 * Read a token back, or say why it is not one.
 *
 * Every failure here is someone's paste going wrong — a truncated copy, a shell
 * that ate a character, a URL that wrapped — so each one names what happened
 * rather than surfacing a decompression error from three layers down.
 *
 * Accepts a bare token or anything with one in its fragment, so the playground
 * can hand out a link and the command still takes it.
 */
export async function decodePreset(input: string): Promise<string> {
	const token = extractToken(input);
	if (token === null) {
		throw presetError("--preset needs a token from the playground, or a link holding one.");
	}
	if (!/^[A-Za-z0-9_-]+$/.test(token)) {
		throw presetError(
			"That preset has characters a token can't hold. It was probably cut short or line-wrapped on the way here. Copy it again in one piece.",
		);
	}

	let bytes: Uint8Array<ArrayBuffer> | null;
	try {
		bytes = await readUpTo(
			through(fromBase64Url(token), new DecompressionStream("deflate-raw")),
			MAX_THEME_BYTES,
		);
	} catch {
		throw presetError(
			"That preset didn't unpack. It's either not a Rainbow Index preset or it was truncated on the way here. Copy it again in one piece.",
		);
	}
	if (bytes === null) {
		throw presetError(`That preset unpacks to more than ${MAX_THEME_BYTES / 1024} KB.`);
	}
	const css = new TextDecoder().decode(bytes);

	// A token that unpacks to something that is not a theme is worse than one
	// that does not unpack: `init` would write it into the project's stylesheet.
	// A theme is what the compiler would build as an entry — the same question
	// every other surface asks of a stylesheet.
	if (!hasEntryActivation(css)) {
		throw presetError(
			"That preset unpacked, but it holds no Rainbow Index directives, so it isn't a theme.",
		);
	}
	return css;
}

/** The token itself, out of a bare token or a link's `#preset=` fragment. */
function extractToken(input: string): string | null {
	const trimmed = input.trim();
	if (trimmed === "") return null;
	const fragment = /[#&]preset=([^&]+)/.exec(trimmed);
	if (fragment !== null) return fragment[1];
	// A link with no preset in it is a mistake worth naming, not a token.
	return /^https?:\/\//i.test(trimmed) ? null : trimmed;
}
