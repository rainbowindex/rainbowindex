/**
 * How Tailwind 4.3.3 reads an unhinted arbitrary value on a family whose value
 * is either its own or its colour, recorded cell by cell from Tailwind's own
 * compiler: one table for the width-or-colour families, one for the rest by
 * the rule each family reads under. A value Tailwind was asked about is a row
 * of one table or both, and a row holds every column of its table.
 */

/** `v` when a class writes its family's own value, `c` when it writes the colour. */
export type Reading = "v" | "c";

/** The width-or-colour families, which Tailwind gives a column each. */
export type WidthTypes = "border" | "outline" | "stroke" | "decoration";

/**
 * Tailwind 4.3.3, per value and width-or-colour family: `v` when the class sets
 * the width, `c` the colour. Every border side reads its value as `border` does.
 */
// biome-ignore format: a table reads as a table.
export const TAILWIND_WIDTH: Readonly<Record<string, Readonly<Record<WidthTypes, Reading>>>> = {
	"[2]":                       { border: "v", outline: "v", stroke: "v", decoration: "c" },
	"[1.5]":                     { border: "v", outline: "v", stroke: "v", decoration: "c" },
	"[0]":                       { border: "v", outline: "v", stroke: "v", decoration: "c" },
	"[2px]":                     { border: "v", outline: "v", stroke: "v", decoration: "v" },
	"[.5px]":                    { border: "v", outline: "v", stroke: "v", decoration: "v" },
	"[1px_2px]":                 { border: "v", outline: "c", stroke: "c", decoration: "c" },
	"[2px_thin]":                { border: "v", outline: "c", stroke: "c", decoration: "c" },
	"[thin]":                    { border: "v", outline: "c", stroke: "c", decoration: "c" },
	"[50%]":                     { border: "c", outline: "v", stroke: "v", decoration: "v" },
	"[calc(1px*2)]":             { border: "v", outline: "v", stroke: "v", decoration: "v" },
	"[min(1px,2px)]":            { border: "v", outline: "v", stroke: "v", decoration: "v" },
	"[10deg]":                   { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[url(/a.png)]":             { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[red]":                     { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[currentcolor]":            { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[#fff]":                    { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[rgb(calc(255*1)_0_0)]":    { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[light-dark(white,black)]": { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[var(--x)]":                { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"(--x)":                     { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[1px_solid_red]":           { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[0_0_2px_#fff]":            { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"[length:var(--x)]":         { border: "v", outline: "v", stroke: "v", decoration: "v" },
	"(length:--x)":              { border: "v", outline: "v", stroke: "v", decoration: "v" },
	"[color:var(--x)]":          { border: "c", outline: "c", stroke: "c", decoration: "c" },
	"(color:--x)":               { border: "c", outline: "c", stroke: "c", decoration: "c" },
};

/**
 * How Tailwind 4.3.3 reads an unhinted arbitrary value on the other families
 * with a value of their own beside their colour — one of three rules:
 *
 * - `size`: text and the gradient stops take a length or a percentage;
 * - `width`: the ring families take a length only, so `[50%]` and `[0]` are
 *   the color;
 * - `shadow`: the shadow families have no type to infer — their value is a
 *   whole shadow — so only a value that reads as a color is the color.
 */
export type ValueRule = "size" | "width" | "shadow";

/**
 * Tailwind 4.3.3, per value and rule. Recorded cell by cell from Tailwind's own
 * compiler, for every family under each rule. `[canvas]` is here because a
 * system color is a bare name too, the kind a color list is easy to leave out.
 */
// biome-ignore format: a table reads as a table.
export const TAILWIND_READS: Readonly<Record<string, Readonly<Record<ValueRule, Reading>>>> = {
	"[2]":                       { size: "c", width: "c", shadow: "v" },
	"[0]":                       { size: "c", width: "c", shadow: "v" },
	"[2px]":                     { size: "v", width: "v", shadow: "v" },
	"[50%]":                     { size: "v", width: "c", shadow: "v" },
	"[calc(1px*2)]":             { size: "v", width: "v", shadow: "v" },
	"[10deg]":                   { size: "c", width: "c", shadow: "v" },
	"[1px_2px]":                 { size: "c", width: "c", shadow: "v" },
	"[thin]":                    { size: "c", width: "c", shadow: "v" },
	"[url(/a.png)]":             { size: "c", width: "c", shadow: "v" },
	"[red]":                     { size: "c", width: "c", shadow: "c" },
	"[currentcolor]":            { size: "c", width: "c", shadow: "c" },
	"[transparent]":             { size: "c", width: "c", shadow: "c" },
	"[tomato]":                  { size: "c", width: "c", shadow: "c" },
	"[canvas]":                  { size: "c", width: "c", shadow: "c" },
	"[#fff]":                    { size: "c", width: "c", shadow: "c" },
	"[rgb(0_0_0)]":              { size: "c", width: "c", shadow: "c" },
	"[light-dark(white,black)]": { size: "c", width: "c", shadow: "c" },
	"[var(--x)]":                { size: "c", width: "c", shadow: "v" },
	"(--x)":                     { size: "c", width: "c", shadow: "v" },
	"[1px_solid_red]":           { size: "c", width: "c", shadow: "v" },
	"[0_0_2px_#fff]":            { size: "c", width: "c", shadow: "v" },
	"[0_0_2px_red]":             { size: "c", width: "c", shadow: "v" },
};
