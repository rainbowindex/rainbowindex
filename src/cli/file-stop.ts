import { DiagnosticError, diagnostic } from "../diagnostics.js";
import { errorMessage } from "../io.js";

/**
 * RI-1627, for a file a command could not write — or read, to see what it holds
 * before it writes it: the sentence names the file, which what the system said
 * does not always do (a folder in the way is `EISDIR` with no path).
 */
export function fileStop(path: string, err: unknown, doing = "written"): DiagnosticError {
	return new DiagnosticError(
		diagnostic("RI-1627", `"${path}" couldn't be ${doing}: ${errorMessage(err)}`),
		{ cause: err },
	);
}
