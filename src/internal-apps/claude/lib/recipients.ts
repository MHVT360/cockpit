import { evaluateAuth, type UserAuthority } from "@/lib/permissions";

/**
 * Who is told about seats to change: the Claude Admins. While there is none,
 * everyone else who may do it, so a paid seat is never forgotten.
 */
export function taskRecipients(authorities: readonly UserAuthority[]) {
  const allowed = authorities.filter((user) =>
    evaluateAuth(user, "apps.claude.manage"),
  );
  const admins = allowed.filter((user) =>
    user.grants.some(({ grant }) => grant === "claude_admin"),
  );
  return (admins.length > 0 ? admins : allowed).map((user) => user.userId);
}
