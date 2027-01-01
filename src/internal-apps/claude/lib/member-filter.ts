import { createSearchParamsCache, parseAsStringLiteral } from "nuqs/server";

export const memberFilters = ["all", "action"] as const;
export const memberFilterParser =
  parseAsStringLiteral(memberFilters).withDefault("all");
export const memberFilterCache = createSearchParamsCache({
  show: memberFilterParser,
});
