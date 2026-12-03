/**
 * One valid entry per directive that holds `name: value` entries, written
 * once: the registry-keyed tables of the directive suites (resolver.test.ts's
 * samples, report.test.ts's naming, flat-scales.test.ts's probe) build their
 * entries from it, so a directive added to the registry needs one value here,
 * and every table reads it the same way.
 *
 * A value is written as a theme stores it — `theme[field]` holds it verbatim —
 * so a suite can assert the read entry equals what it wrote. The bodies that
 * are not `name: value` (`@animate`'s blocks, `@font`'s slots, the option
 * bodies) stay in the suites, each with the shape its rule needs.
 */

import type { FlatScaleDirective } from "../../src/theme/scales.js";

/** The directives whose entries are `name: value`, every key a token name. */
export type ValueScaleDirective =
	| FlatScaleDirective
	| "color"
	| "text"
	| "spacing"
	| "rounded"
	| "weight";

/**
 * A value each directive's entry accepts, as its theme record holds it. The
 * colour is one explicit colour, not a ramp, so its name alone is a class
 * (`bg-<name>`), as report.test.ts's naming needs.
 */
export const SCALE_VALUES: { readonly [D in ValueScaleDirective]: string } = {
	color: "#1a2b3c",
	text: "1rem, 1.5",
	spacing: "1px",
	breakpoint: "40rem",
	rounded: "4px",
	shadow: "0 1px 2px red",
	weight: "700",
	ease: "cubic-bezier(0, 0, 1, 1)",
	blur: "4px",
	z: "5",
	leading: "1.5",
	tracking: "0.1em",
	opacity: "50%",
	duration: "300ms",
};

/** `name`'s entry in a `@directive` body: `name: <its sample value>;`. */
export const scaleEntry = (directive: ValueScaleDirective, name: string): string =>
	`${name}: ${SCALE_VALUES[directive]};`;
