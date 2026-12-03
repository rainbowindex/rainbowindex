/**
 * Guards for I/O the compiler does not control: a response body it did not
 * write, and a promise that may never settle.
 */

// ---------------------------------------------------------------------------
// Capped body read — the one way this codebase reads a response it did not
// write. `Content-Length` can be missing or wrong, so the stream is counted.
// ---------------------------------------------------------------------------

/** A response body as text, or `null` once it passes `maxBytes` (reading stops there). */
export async function readTextCapped(body: ReadableStream<Uint8Array>, maxBytes: number) {
	const reader = body.getReader();
	const chunks: Uint8Array[] = [];
	let totalBytes = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		totalBytes += value.byteLength;
		if (totalBytes > maxBytes) {
			await reader.cancel();
			return null;
		}
		chunks.push(value);
	}
	return new TextDecoder().decode(
		chunks.length === 1 ? chunks[0] : await new Blob(chunks as BlobPart[]).arrayBuffer(),
	);
}

// ---------------------------------------------------------------------------
// Timeout helper — clears the timer when the primary promise settles to avoid
// leaking timer handles and spurious unhandled rejections.
// ---------------------------------------------------------------------------

export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(message)), ms);
		if (typeof timer === "object" && "unref" in timer) timer.unref();
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(err) => {
				clearTimeout(timer);
				reject(err);
			},
		);
	});
}

// ---------------------------------------------------------------------------
// Shared readings of things Node hands back, one spelling each: the message
// of a thrown value, the `code` of a Node system error, and a text without its
// leading byte-order mark.
// ---------------------------------------------------------------------------

/** The message of anything thrown: an `Error`'s, or the value as text. */
export function errorMessage(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

/** The `code` of a Node system error (`ENOENT`, `EISDIR`, …), or `undefined`. */
export function errorCode(err: unknown): string | undefined {
	return err instanceof Error && "code" in err && typeof err.code === "string"
		? err.code
		: undefined;
}

/** `text` without a leading byte-order mark. */
export function stripBOM(text: string): string {
	return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
