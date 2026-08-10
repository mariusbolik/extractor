type IdentityValue = string | number | boolean | null | undefined;

function canonicalIdentityParameters(parameters: Record<string, IdentityValue>): string {
  return JSON.stringify(
    Object.entries(parameters)
      .filter((entry): entry is [string, Exclude<IdentityValue, undefined>] => entry[1] !== undefined)
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0),
  );
}

/** Build an opaque, deterministic ID from every parameter that shapes a result set. */
export async function stableSearchId(
  namespace: string,
  parameters: Record<string, IdentityValue>,
): Promise<string> {
  const input = `${namespace}\n${canonicalIdentityParameters(parameters)}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${namespace}:sha256:${hash}`;
}
