/**
 * The class names the parser reads whole, generated from the families' static
 * tables and the registration rows (`pnpm gen roots`), so the class cut every
 * surface shares loads no generator to learn them.
 *
 * A name here is cut as one utility with no value: the statics, and every row's
 * whole names of both kinds — the ones a resolver answers and the merge gives a
 * row of its own (`whole`), and the keywords the root claims, a ladder's above
 * all (`wholeByRoot`). Kept whole so no custom functional root can swallow
 * them: `@utility w-*` cannot take `w-full`, as `@utility flex-*` cannot take
 * `flex-row`.
 */

import { wordList } from "../text.js";
import { WHOLE_CLASS_NAMES } from "./whole-names.generated.js";

/** Every name the parser reads whole, in the order the generated list gives. */
export const WHOLE_NAMES: ReadonlySet<string> = new Set(wordList(WHOLE_CLASS_NAMES));
