/**
 * The token layer — the variables `:root` declares for what a stylesheet reads
 * — kept as declarations until it is printed, and the demand it is written for,
 * closed over what the written stylesheet reads in turn.
 *
 * Two writers take it from here: the entry's base (compile/assembly.ts) and the
 * tokens a stylesheet that only applies classes reads
 * (compile/reference-tokens.ts).
 * Each compares declarations by name and value — what the entry writes anyway,
 * what another theme gives a token — so neither takes a printed line apart again.
 */

import { recordTokenReferences, type TokenUsage } from "../theme/tokens/token-refs.js";
import type { TokenDeclaration } from "../css/print.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { THEME_VARIABLES } from "../theme/tokens/variables.js";

/**
 * Render with `demand` until what was rendered reads nothing the demand does
 * not already hold, and return that last render — the least fixed point of
 * demand over what the token layer writes.
 *
 * A token reaches `:root` because something reads its variable, and what the
 * layer writes reads variables too: a token's value can name another token of
 * any family, a color alias writes a `var()` at its source, a `[data-theme]`
 * block reads a palette stop, a keyframes body or an `@register` initial value
 * can name any token, and preflight reads the sans and mono fonts. Reading
 * only adds, and the theme bounds what can be written, so this terminates —
 * after one render when the render reads nothing new, and one more per hop of
 * a chain. `text` is what of a render is read.
 */
export function closeDemand<Rendered>(
	demand: TokenUsage,
	render: (demand: TokenUsage) => Rendered,
	text: (rendered: Rendered) => string,
): Rendered {
	for (;;) {
		const rendered = render(demand);
		if (!recordTokenReferences(text(rendered), demand)) return rendered;
	}
}

/**
 * The declarations `:root` holds for one demand, in the order it writes them:
 * the theme's families of variables ({@link THEME_VARIABLES}), each written for
 * the tokens a stylesheet reads, as its row says.
 */
export function tokenDeclarations(theme: ResolvedTheme, demand: TokenUsage): TokenDeclaration[] {
	return THEME_VARIABLES.flatMap((family) => family.declarations(theme, demand));
}
