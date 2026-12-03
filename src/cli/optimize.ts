import { transform } from "lightningcss";
import { stop } from "../diagnostics.js";
import { errorMessage } from "../io.js";

/**
 * `css` minified by Lightning CSS for `--minify`, or a stop, with RI-1626,
 * when it cannot parse it: the output carries the project's own rules as
 * written. The paths in what it says are left out.
 */
export function optimizeCSS(css: string): string {
	try {
		const result = transform({
			filename: "output.css",
			code: Buffer.from(css),
			minify: true,
			targets: {
				chrome: 96 << 16,
				firefox: 91 << 16,
				safari: (15 << 16) | (4 << 8),
			},
		});
		return result.code.toString();
	} catch (err: unknown) {
		const sanitized = errorMessage(err)
			.replace(/\/[a-zA-Z][\w.-]*(?:\/[\w.-]+)+/g, "<path>")
			.replace(/[A-Z]:\\[\w.-]+(?:\\[\w.-]+)+/gi, "<path>");
		throw stop("RI-1626", `CSS optimization failed: ${sanitized}`);
	}
}
