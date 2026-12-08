/**
 * Following a chain of names to where it ends — a colour alias to the colour it
 * names (color/colors.ts), a `@shadow` alias to its shadow (directives/scales.ts) —
 * safely on the cycles a theme keeps and reports.
 */

/**
 * Where a chain of names ends: the first one `next` has nothing after, or null
 * for a chain that comes back on itself. Safe on the cycles a theme keeps.
 */
export function chainEnd(start: string, next: (name: string) => string | undefined): string | null {
	const visited = new Set<string>();
	let current = start;
	while (!visited.has(current)) {
		visited.add(current);
		const after = next(current);
		if (after === undefined) return current;
		current = after;
	}
	return null;
}
