"use client";

import { useQueryState } from "nuqs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { memberFilterParser, memberFilters } from "../lib/member-filter";

export function MemberFilter() {
  const [show, setShow] = useQueryState(
    "show",
    memberFilterParser.withOptions({ shallow: false }),
  );
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      aria-label="Filter"
      value={show}
      onValueChange={(value) => {
        const next = memberFilters.find((option) => option === value);
        if (next) setShow(next);
      }}
    >
      {memberFilters.map((option) => (
        <ToggleGroupItem
          key={option}
          value={option}
          className="h-11 px-4 font-semibold data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
        >
          {option === "all" ? "All" : "Needs action"}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
