import { describe, expect, it } from "vitest";
import {
  CANONICAL_PUBLIC_API_PATHS,
  canonicalApiUrlForInternal,
  internalApiPathForCanonical,
  internalRequestForCanonical,
  isInternalPublicApiPath,
  isPublicApiHost,
} from "./public-api-route";

describe("public API hostname routing", () => {
  it("maps every canonical v1 endpoint onto the existing internal route", () => {
    expect(CANONICAL_PUBLIC_API_PATHS).toEqual([
      "/v1/extract",
      "/v1/search",
      "/v1/social/search",
      "/v1/social/trends",
      "/v1/intelligence/overview",
      "/v1/github/trends",
      "/v1/models",
      "/v1/security/advisories",
      "/v1/autocomplete",
      "/v1/x/users",
      "/v1/news",
      "/v1/images",
      "/v1/videos",
      "/v1/places",
      "/v1/flights",
      "/v1/flights/autocomplete",
      "/v1/hotels",
      "/v1/screenshot",
      "/v1/finance",
      "/v1/finance/search",
      "/v1/finance/movers",
    ]);
    expect(internalApiPathForCanonical("/v1/search")).toBe("/api/search");
    expect(internalApiPathForCanonical("/v1/social/search")).toBe("/api/social/search");
    expect(internalApiPathForCanonical("/v1/social/trends")).toBe("/api/social/trends");
    expect(internalApiPathForCanonical("/v1/intelligence/overview")).toBe("/api/intelligence/overview");
    expect(internalApiPathForCanonical("/v1/models")).toBe("/api/models");
    expect(internalApiPathForCanonical("/v1/security/advisories")).toBe("/api/security/advisories");
    expect(internalApiPathForCanonical("/v1/autocomplete")).toBe("/api/autocomplete");
    expect(internalApiPathForCanonical("/v1/x/search")).toBe("/api/x/search");
    expect(internalApiPathForCanonical("/v1/x/users")).toBe("/api/x/users");
    expect(internalApiPathForCanonical("/v1/screenshot")).toBe("/api/screenshot");
    expect(internalApiPathForCanonical("/v1/flights")).toBe("/api/flights");
    expect(internalApiPathForCanonical("/v1/flights/autocomplete")).toBe("/api/flights/autocomplete");
    expect(internalApiPathForCanonical("/v1/hotels")).toBe("/api/hotels");
    expect(internalApiPathForCanonical("/v1/unknown")).toBeNull();
    expect(isInternalPublicApiPath("/api/finance/movers")).toBe(true);
    expect(isInternalPublicApiPath("/api/account/keys")).toBe(false);
  });

  it("recognizes only the exact API custom domain", () => {
    expect(
      isPublicApiHost(new URL("https://api.webstractor.com/v1/search")),
    ).toBe(true);
    expect(isPublicApiHost(new URL("https://webstractor.com/api/search"))).toBe(
      false,
    );
    expect(
      isPublicApiHost(new URL("https://fake-api.webstractor.com/v1/search")),
    ).toBe(false);
  });

  it("preserves request method, body, headers, and query while normalizing the cache host and path", async () => {
    const publicRequest = new Request(
      "https://api.webstractor.com/v1/extract?format=markdown",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer test",
          "Content-Type": "application/pdf",
        },
        body: "pdf bytes",
      },
    );
    const internal = internalRequestForCanonical(publicRequest, "/api/extract");

    expect(internal.url).toBe(
      "https://webstractor.com/api/extract?format=markdown",
    );
    expect(internal.method).toBe("POST");
    expect(internal.headers.get("Authorization")).toBe("Bearer test");
    expect(internal.headers.get("Content-Type")).toBe("application/pdf");
    await expect(internal.text()).resolves.toBe("pdf bytes");
  });

  it("builds canonical successor URLs and canonicalizes the deprecated maps alias", () => {
    expect(
      canonicalApiUrlForInternal(
        "https://webstractor.com/api/search?q=workers",
      )?.toString(),
    ).toBe("https://api.webstractor.com/v1/search?q=workers");
    expect(
      canonicalApiUrlForInternal(
        "https://webstractor.com/api/maps?q=Berlin",
      )?.toString(),
    ).toBe("https://api.webstractor.com/v1/places?q=Berlin");
    expect(
      canonicalApiUrlForInternal("https://webstractor.com/api/contact"),
    ).toBeNull();
  });
});
