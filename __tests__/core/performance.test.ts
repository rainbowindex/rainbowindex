import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { createCompiler } from "../../src/engine/index.js";
import { themeOf } from "../helpers/theme.js";

// No scale, palette or breakpoint ships, so the theme declares every token the
// class list reads. Without them most of the list resolves to nothing and is
// dropped before the work this guardrail times.
const theme = themeOf(`
	@text { sm: 0.875rem, 1.4; base: 1rem, 1.5; lg: 1.25rem, 1.4; xl: 1.5rem, 1.3; }
	@color { error: 0.35 32; }
	@rounded { sm: 0.25rem; md: 0.375rem; lg: 0.5rem; }
	@breakpoint { sm: 40rem; md: 48rem; }
`);

describe("performance guardrails", () => {
	it("compiles a representative large class list within a broad time budget", () => {
		const compiler = createCompiler();
		const classNames = Array.from({ length: 400 }, (_, index) => [
			`p-${(index % 12) + 1}`,
			`m-${(index % 8) + 1}`,
			`text-${["sm", "base", "lg", "xl"][index % 4]}`,
			`bg-error-${[100, 200, 300, 400, 500][index % 5]}`,
			`${["hover", "focus", "sm", "md"][index % 4]}:rounded-${["sm", "md", "lg"][index % 3]}`,
		]).flat();

		const start = performance.now();
		const result = compiler.compile(classNames, theme);
		const durationMs = performance.now() - start;

		// Representative only while every class compiles: spacing, type sizes,
		// palette colours, and state and responsive variants.
		const unresolved = [...new Set(classNames)].filter(
			(className) => compiler.compile([className], theme).rules.length === 0,
		);
		expect(unresolved).toEqual([]);
		expect(result.rules.length).toBeGreaterThan(0);
		// Broad CI-safe guardrail to catch accidental algorithmic blowups.
		expect(durationMs).toBeLessThan(2_000);
	});
});
