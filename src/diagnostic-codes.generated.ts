/**
 * Every code the compiler can emit: the rows of docs/diagnostics.md, less the
 * ones it marks Reserved or Retired. `diagnostic()` (diagnostics.ts) takes one,
 * so a code without a row — and so without the page its link leads to — does
 * not compile.
 *
 * GENERATED FILE — `pnpm gen diagnostic-codes` writes it, and
 * `__tests__/core/generated.test.ts` fails when it is not what the script
 * produces. Do not edit: a code is added to the table, and this follows.
 */
export type RiCode =
	| "RI-0001"
	| "RI-0002"
	| "RI-1002"
	| "RI-1004"
	| "RI-1005"
	| "RI-1006"
	| "RI-1009"
	| "RI-1011"
	| "RI-1012"
	| "RI-1013"
	| "RI-1014"
	| "RI-1015"
	| "RI-1016"
	| "RI-1017"
	| "RI-1018"
	| "RI-1019"
	| "RI-1020"
	| "RI-1021"
	| "RI-1022"
	| "RI-1023"
	| "RI-1024"
	| "RI-1025"
	| "RI-1026"
	| "RI-1027"
	| "RI-1028"
	| "RI-1029"
	| "RI-1030"
	| "RI-1031"
	| "RI-1032"
	| "RI-1034"
	| "RI-1035"
	| "RI-1036"
	| "RI-1037"
	| "RI-1038"
	| "RI-1039"
	| "RI-1040"
	| "RI-1041"
	| "RI-1042"
	| "RI-1043"
	| "RI-1044"
	| "RI-1046"
	| "RI-1047"
	| "RI-1048"
	| "RI-1049"
	| "RI-1050"
	| "RI-1051"
	| "RI-1052"
	| "RI-1053"
	| "RI-1054"
	| "RI-1055"
	| "RI-1056"
	| "RI-1101"
	| "RI-1102"
	| "RI-1103"
	| "RI-1104"
	| "RI-1105"
	| "RI-1106"
	| "RI-1107"
	| "RI-1108"
	| "RI-1109"
	| "RI-1111"
	| "RI-1120"
	| "RI-1121"
	| "RI-1122"
	| "RI-1123"
	| "RI-1124"
	| "RI-1125"
	| "RI-1126"
	| "RI-1127"
	| "RI-1201"
	| "RI-1203"
	| "RI-1204"
	| "RI-1205"
	| "RI-1206"
	| "RI-1207"
	| "RI-1208"
	| "RI-1209"
	| "RI-1210"
	| "RI-1211"
	| "RI-1214"
	| "RI-1215"
	| "RI-1216"
	| "RI-1217"
	| "RI-1219"
	| "RI-1220"
	| "RI-1221"
	| "RI-1222"
	| "RI-1301"
	| "RI-1302"
	| "RI-1401"
	| "RI-1402"
	| "RI-1403"
	| "RI-1404"
	| "RI-1405"
	| "RI-1406"
	| "RI-1407"
	| "RI-1408"
	| "RI-1409"
	| "RI-1410"
	| "RI-1411"
	| "RI-1412"
	| "RI-1413"
	| "RI-1501"
	| "RI-1502"
	| "RI-1503"
	| "RI-1504"
	| "RI-1601"
	| "RI-1602"
	| "RI-1603"
	| "RI-1604"
	| "RI-1605"
	| "RI-1606"
	| "RI-1611"
	| "RI-1613"
	| "RI-1615"
	| "RI-1616"
	| "RI-1617"
	| "RI-1618"
	| "RI-1619"
	| "RI-1620"
	| "RI-1621"
	| "RI-1622"
	| "RI-1623"
	| "RI-1624"
	| "RI-1625"
	| "RI-1626"
	| "RI-1627"
	| "RI-2001"
	| "RI-2002"
	| "RI-2003"
	| "RI-2004"
	| "RI-2005"
	| "RI-2006"
	| "RI-2007"
	| "RI-2008"
	| "RI-2009"
	| "RI-2010"
	| "RI-2011"
	| "RI-2012"
	| "RI-2013"
	| "RI-2014"
	| "RI-2015";

/**
 * The codes said on the console and nowhere else, as the reference's
 * "Dev-only messages" bullet lists them: what the console channel takes
 * (report.ts, `DEV_CONSOLE`), so a code reported there that the reference
 * does not call dev-only does not compile.
 */
export type DevOnlyCode = "RI-1301" | "RI-1302" | "RI-1601" | "RI-2013" | "RI-2014" | "RI-2015";

/**
 * The codes no `ri-disable` comment reaches, as the reference's "Comments
 * don't reach these either" list names them: the ones that throw, the
 * console's, what the entry lookup finds and what a command or a plugin says
 * outside the compile. None enters the warning stream a comment filters, so
 * an editor offers no comment for one. A code the list names for one case
 * only is not here.
 */
export const UNSILENCEABLE_CODES: readonly RiCode[] = [
	"RI-0001",
	"RI-0002",
	"RI-1605",
	"RI-1606",
	"RI-1611",
	"RI-1613",
	"RI-1621",
	"RI-1622",
	"RI-1623",
	"RI-1624",
	"RI-1625",
	"RI-1626",
	"RI-1627",
	"RI-2003",
	"RI-2007",
	"RI-2008",
	"RI-1301",
	"RI-1302",
	"RI-1601",
	"RI-1619",
	"RI-1620",
	"RI-1009",
	"RI-1602",
	"RI-1603",
	"RI-1604",
];
