import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { visibleApps } from "@/lib/apps/registry";
import { evaluateAuth, type UserAuthority } from "@/lib/permissions";

const authority = (overrides: Partial<UserAuthority> = {}): UserAuthority => ({
  userId: "usr_test",
  status: "member",
  department: "operations",
  positions: [],
  grants: [],
  ...overrides,
});
const lead = (
  position: "department_head" | "department_co_lead",
  department: "operations" | "events",
) => authority({ positions: [{ position, scope: "department", department }] });

const cases: [string, UserAuthority, manage: boolean, prices: boolean][] = [
  ["ordinary member", authority(), false, false],
  ["admin", authority({ grants: [{ grant: "admin" }] }), false, false],
  [
    "Claude Admin",
    authority({ grants: [{ grant: "claude_admin" }] }),
    true,
    false,
  ],
  [
    "Super Admin",
    authority({ grants: [{ grant: "super_admin" }] }),
    true,
    true,
  ],
  ["Head of Operations", lead("department_head", "operations"), true, true],
  [
    "Operations co-lead",
    lead("department_co_lead", "operations"),
    false,
    false,
  ],
  ["other department head", lead("department_head", "events"), false, false],
  [
    "former Claude Admin",
    authority({ status: "alumni", grants: [{ grant: "claude_admin" }] }),
    false,
    false,
  ],
];

describe("Claude permissions", () => {
  for (const [name, user, manage, prices] of cases)
    it(name, () => {
      assert.equal(evaluateAuth(user, "apps.claude.manage"), manage);
      assert.equal(evaluateAuth(user, "apps.claude.prices.manage"), prices);
      assert.equal(
        visibleApps(user).some((app) => app.id === "claude"),
        // Members see it too, once the switch in the settings is on.
        user.status === "member",
      );
    });
});
