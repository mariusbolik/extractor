export const PUBLIC_API_HOST = "api.webstractor.com";
export const PUBLIC_API_ORIGIN = `https://${PUBLIC_API_HOST}`;
export const PUBLIC_API_PREFIX = "/v1";

const canonicalToInternal = new Map<string, string>([
  ["/v1/extract", "/api/extract"],
  ["/v1/search", "/api/search"],
  ["/v1/social/search", "/api/social/search"],
  ["/v1/social/trends", "/api/social/trends"],
  ["/v1/intelligence/overview", "/api/intelligence/overview"],
  ["/v1/github/trends", "/api/github/trends"],
  ["/v1/models", "/api/models"],
  ["/v1/security/advisories", "/api/security/advisories"],
  ["/v1/autocomplete", "/api/autocomplete"],
  ["/v1/x/search", "/api/x/search"],
  ["/v1/x/users", "/api/x/users"],
  ["/v1/news", "/api/news"],
  ["/v1/images", "/api/images"],
  ["/v1/videos", "/api/videos"],
  ["/v1/places", "/api/places"],
  ["/v1/flights", "/api/flights"],
  ["/v1/flights/autocomplete", "/api/flights/autocomplete"],
  ["/v1/hotels", "/api/hotels"],
  ["/v1/screenshot", "/api/screenshot"],
  // Retained only so existing Maps callers can migrate hosts without breaking.
  ["/v1/maps", "/api/maps"],
  ["/v1/finance", "/api/finance"],
  ["/v1/finance/search", "/api/finance/search"],
  ["/v1/finance/movers", "/api/finance/movers"],
]);

const internalToCanonical = new Map(
  [...canonicalToInternal.entries()].map(([canonical, internal]) => [
    internal,
    canonical,
  ]),
);
// Maps is a deprecated compatibility alias of Places and should never be
// advertised as its own canonical operation.
internalToCanonical.set("/api/maps", "/v1/places");

export const CANONICAL_PUBLIC_API_PATHS = [
  ...canonicalToInternal.keys(),
].filter((path) => path !== "/v1/maps" && path !== "/v1/x/search");

export const INTERNAL_PUBLIC_API_PATHS = [
  ...new Set(canonicalToInternal.values()),
];

export function isPublicApiHost(url: URL): boolean {
  return url.hostname.toLowerCase() === PUBLIC_API_HOST;
}

export function internalApiPathForCanonical(pathname: string): string | null {
  return canonicalToInternal.get(pathname) ?? null;
}

export function isInternalPublicApiPath(pathname: string): boolean {
  return internalToCanonical.has(pathname);
}

export function canonicalApiUrlForInternal(input: URL | string): URL | null {
  const internal = typeof input === "string" ? new URL(input) : new URL(input);
  const pathname = internalToCanonical.get(internal.pathname);
  if (!pathname) return null;
  const canonical = new URL(PUBLIC_API_ORIGIN);
  canonical.pathname = pathname;
  canonical.search = internal.search;
  return canonical;
}

/**
 * Route the public versioned hostname through the existing Astro API files.
 * Normalizing both host and path here guarantees that legacy HTTP, versioned
 * HTTP, homepage tools, and MCP all address the same Cache API entry.
 */
export function internalRequestForCanonical(
  request: Request,
  internalPath: string,
): Request {
  const internal = new URL(request.url);
  internal.protocol = "https:";
  internal.hostname = "webstractor.com";
  internal.port = "";
  internal.pathname = internalPath;
  return new Request(internal.toString(), request);
}
