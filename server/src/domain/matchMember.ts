/**
 * Match a printed name ("AINA BINTI RAHMAN", "Danish bin Hakim") to a family member.
 * Names are normalised: uppercase, punctuation removed, and the patronymic words
 * BIN, BINTI, BTE, A/L, A/P and @ dropped.
 */
export interface NamedMember {
  id: number;
  name: string;
  aliases: string[];
}

const DROP = new Set(["BIN", "BINTI", "BTE", "BT", "AL", "AP", "B", "BINTE"]);

export function normalizeName(name: string): string {
  return name
    .toUpperCase()
    .replace(/\bA\s*\/\s*[LP]\b/g, " ")
    .replace(/@/g, " ")
    .replace(/[^A-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t && !DROP.has(t))
    .join(" ");
}

/**
 * Exact normalised match on the name or an alias wins. Otherwise a member matches when the
 * first given name is equal and at least one more token is shared, and only one member does.
 */
export function matchMember<T extends NamedMember>(printed: string | null | undefined, members: T[]): T | null {
  if (!printed || !printed.trim()) return null;
  const target = normalizeName(printed);
  if (!target) return null;
  const namesOf = (m: T) => [m.name, ...m.aliases].map(normalizeName).filter(Boolean);

  const exact = members.filter((m) => namesOf(m).includes(target));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;

  const tokens = target.split(" ");
  const partial = members.filter((m) =>
    namesOf(m).some((n) => {
      const other = n.split(" ");
      if (other[0] !== tokens[0]) return false;
      const shared = tokens.slice(1).filter((t) => other.slice(1).includes(t));
      return shared.length >= 1;
    })
  );
  return partial.length === 1 ? partial[0] : null;
}
