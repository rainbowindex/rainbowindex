/**
 * Type-check a fixture the way a consumer's compiler would, in process.
 *
 * Some promises are made to the type checker alone — a recipe rejects an
 * option it does not declare, a shipped declaration file names only types it
 * imports — and no runtime assertion can show them. A fixture states them
 * instead: each `// @ts-expect-error` passes only if the line under it fails
 * to compile, and the compiler reports an unused one as an error of its own,
 * so a fixture that holds compiles to no problem at all.
 */

import { dirname } from "node:path";
import ts from "typescript";

export interface TypecheckOptions {
	/** Leave out what the compiler finds in a file this answers true for (a third party's declarations). */
	readonly ignore?: (fileName: string) => boolean;
}

/**
 * Every problem the compiler reports for `files` under `compilerOptions` —
 * written as a tsconfig's `compilerOptions` would be, and read relative to the
 * first file's folder — as `file:line: message`, or the message alone where it
 * belongs to no file. Empty when the program compiles.
 */
export function typecheck(
	files: readonly string[],
	compilerOptions: Readonly<Record<string, unknown>>,
	{ ignore = () => false }: TypecheckOptions = {},
): string[] {
	const { options, errors } = ts.convertCompilerOptionsFromJson(
		compilerOptions,
		dirname(files[0] ?? "."),
	);
	if (errors.length > 0) {
		const reasons = errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, "\n"));
		throw new Error(`typecheck() was handed options it cannot read: ${reasons.join("; ")}`);
	}
	const program = ts.createProgram([...files], options);
	return ts
		.getPreEmitDiagnostics(program)
		.filter((diagnostic) => diagnostic.file === undefined || !ignore(diagnostic.file.fileName))
		.map((diagnostic) => {
			const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
			if (diagnostic.file === undefined || diagnostic.start === undefined) return message;
			const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
			return `${diagnostic.file.fileName}:${line + 1}: ${message}`;
		});
}
