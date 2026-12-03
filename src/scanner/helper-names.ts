// ---------------------------------------------------------------------------
// Helper names — the functions whose arguments hold classes
// ---------------------------------------------------------------------------

/** Helper-call names whose string arguments are walked for class literals.
 *  Exported for editor tooling so completion-context detection can match the
 *  scanner's own behavior. */
export const CLASS_HELPER_NAMES: readonly string[] = Object.freeze([
	"clsx",
	"cn",
	"classnames",
	"classNames",
	"cx",
	"ri",
	"twJoin",
	"twMerge",
]);

/**
 * Variant-config helper names whose config objects are walked. `recipe` is this
 * package's own, and `cva` and `tv` are the two third-party ones whose configs
 * have the same shape. All three take the config object as an argument whose text
 * starts with `{`, which tells a config from leading base classes.
 */
export const VARIANT_HELPER_NAMES: readonly string[] = Object.freeze(["cva", "tv", "recipe"]);

/** Helpers whose argument is an object whose keys are the classes. */
export const CLASS_MAP_HELPER_NAMES: readonly string[] = Object.freeze(["classMap"]);
