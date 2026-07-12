import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import { NextRequest, NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";

const REQUEST_TIMEOUT_MS = 15000;
const MIN_HTML_LENGTH = 5000;

type BikeListing = {
  id: string | null;
  listingId: string | null;
  listingUrl: string;
  title: string;
  description: string | null;
  price: number | null;
  currency: string;
  brand: string | null;
  model: string | null;
  year: number | null;
  condition: string | null;
  mileageKm: number | null;
  engineCapacity: number | null;
  bikeType: string | null;
  fuelType: string | null;
  transmission: string | null;
  color: string | null;
  sellerName: string | null;
  sellerType: string | null;
  phoneNumber: string | null;
  province: string | null;
  district: string | null;
  city: string | null;
  postedAt: string | null;
  imageUrls: string[];
  imageCount: number;
  scrapedAt: string;
  isActive: boolean;
  rawData: Record<string, unknown>;
  createdAt: string | null;
  updatedAt: string | null;
};

type BikeListingInsert = Omit<BikeListing, "id" | "createdAt" | "updatedAt">;

const requestHeaders = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "Cache-Control": "no-cache",
  Pragma: "no-cache",
  Referer: "https://ikman.lk/",
};

export async function POST(request: NextRequest) {
  let url: string;

  try {
    const body = (await request.json()) as { url?: unknown };
    url = typeof body.url === "string" ? body.url.trim() : "";
  } catch {
    return errorResponse(400, "invalid_request", "Request body must be JSON.");
  }

  const validation = validateIkmanUrl(url);

  if (!validation.ok) {
    return errorResponse(400, "invalid_url", validation.message);
  }

  try {
    const response = await fetch(validation.url.href, {
      headers: requestHeaders,
      redirect: "follow",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const html = await response.text();
    const contentType = response.headers.get("content-type") ?? "";
    const finalUrl = response.url;
    const checks = getResponseChecks({
      contentType,
      finalUrl,
      html,
    });
    const isVerifiedAdvertisementHtml =
      response.ok &&
      checks.isHtml &&
      checks.isIkmanUrl &&
      checks.isAdvertisementPath &&
      !checks.looksLikeBlockPage &&
      checks.hasReasonableLength;

    const listing = isVerifiedAdvertisementHtml
      ? parseBikeListing(html, finalUrl, validation.url.href)
      : null;
    const payload = {
      ok: isVerifiedAdvertisementHtml,
      status: response.status,
      finalUrl,
      contentType,
      redirected: response.redirected,
      htmlLength: html.length,
      checks,
      listing,
    };

    if (response.status === 403) {
      return NextResponse.json(
        {
          ...payload,
          ok: false,
          error: "forbidden",
          message: "Ikman rejected the request with 403 Forbidden.",
        },
        { status: 403 }
      );
    }

    if (!response.ok) {
      return NextResponse.json(
        {
          ...payload,
          ok: false,
          error: "upstream_error",
          message: `Ikman returned HTTP ${response.status}.`,
        },
        { status: 502 }
      );
    }

    if (!checks.isIkmanUrl) {
      return NextResponse.json(
        {
          ...payload,
          ok: false,
          error: "redirected_to_unexpected_page",
          message: "Ikman redirected to an unexpected page.",
        },
        { status: 502 }
      );
    }

    if (!checks.isAdvertisementPath) {
      return NextResponse.json(
        {
          ...payload,
          ok: false,
          error: "not_advertisement_page",
          message: "The final URL does not look like an ikman advertisement page.",
        },
        { status: 502 }
      );
    }

    if (!checks.isHtml) {
      return NextResponse.json(
        {
          ...payload,
          ok: false,
          error: "non_html_response",
          message: "Expected an HTML document but received another content type.",
        },
        { status: 502 }
      );
    }

    if (checks.looksLikeBlockPage) {
      return NextResponse.json(
        {
          ...payload,
          ok: false,
          error: "block_page",
          message: "Received a block page instead of the advertisement HTML.",
        },
        { status: 502 }
      );
    }

    if (!checks.hasReasonableLength) {
      return NextResponse.json(
        {
          ...payload,
          ok: false,
          error: "short_html_response",
          message: "The HTML response was shorter than expected.",
        },
        { status: 502 }
      );
    }

    if (!listing) {
      return NextResponse.json(
        {
          ...payload,
          ok: false,
          error: "parse_failed",
          message: "Could not parse a bike listing from the advertisement HTML.",
        },
        { status: 422 }
      );
    }

    const validationError = validateListingForInsert(listing);

    if (validationError) {
      return NextResponse.json(
        {
          ...payload,
          ok: false,
          error: "invalid_listing",
          message: validationError,
        },
        { status: 422 }
      );
    }

    const insertPayload = buildInsertPayload(listing);
    const insertResult = await insertBikeListing(insertPayload);

    if (!insertResult.ok) {
      const status = insertResult.error === "duplicate_listing" ? 409 : 500;

      return NextResponse.json(
        {
          ...payload,
          ok: false,
          error: insertResult.error,
          message: insertResult.message,
        },
        { status }
      );
    }

    return NextResponse.json({
      ...payload,
      ok: true,
      message: "Bike listing saved successfully.",
      savedListing: insertResult.data,
    });
  } catch (error) {
    const isTimeout =
      error instanceof DOMException && error.name === "TimeoutError";

    return errorResponse(
      isTimeout ? 504 : 502,
      isTimeout ? "timeout" : "network_error",
      isTimeout
        ? "Timed out while fetching the ikman page."
        : "Network error while fetching the ikman page."
    );
  }
}

function validateListingForInsert(listing: BikeListing) {
  if (!listing.listingUrl) {
    return "Parsed listing is missing listingUrl.";
  }

  if (!listing.title) {
    return "Parsed listing is missing title.";
  }

  if (!listing.currency) {
    return "Parsed listing is missing currency.";
  }

  if (!Array.isArray(listing.imageUrls)) {
    return "Parsed listing imageUrls must be an array.";
  }

  if (!listing.scrapedAt) {
    return "Parsed listing is missing scrapedAt.";
  }

  return null;
}

function buildInsertPayload(listing: BikeListing): BikeListingInsert {
  return {
    listingId: listing.listingId,
    listingUrl: listing.listingUrl,
    title: listing.title,
    description: listing.description,
    price: listing.price,
    currency: listing.currency,
    brand: listing.brand,
    model: listing.model,
    year: listing.year,
    condition: listing.condition,
    mileageKm: listing.mileageKm,
    engineCapacity: listing.engineCapacity,
    bikeType: listing.bikeType,
    fuelType: listing.fuelType,
    transmission: listing.transmission,
    color: listing.color,
    sellerName: listing.sellerName,
    sellerType: listing.sellerType,
    phoneNumber: listing.phoneNumber,
    province: listing.province,
    district: listing.district,
    city: listing.city,
    postedAt: toDatabaseDateTime(listing.postedAt),
    imageUrls: listing.imageUrls,
    imageCount: listing.imageCount,
    scrapedAt: listing.scrapedAt,
    isActive: listing.isActive,
    rawData: listing.rawData,
  };
}

async function insertBikeListing(payload: BikeListingInsert) {
  let data: unknown;
  let error:
    | {
        code?: string;
        message?: string;
      }
    | null = null;

  try {
    const supabase = createAdminClient();
    const result = await supabase
      .from("BikeListing")
      .insert(payload)
      .select()
      .single();

    data = result.data;
    error = result.error;
  } catch (error) {
    return {
      ok: false as const,
      error: "database_not_configured",
      message:
        error instanceof Error
          ? error.message
          : "Database client is not configured correctly.",
    };
  }

  if (!error) {
    return { ok: true as const, data };
  }

  if (error.code === "23505") {
    return {
      ok: false as const,
      error: "duplicate_listing",
      message: "This bike advertisement has already been saved.",
    };
  }

  return {
    ok: false as const,
    error: "database_insert_failed",
    message: "Failed to save listing to database.",
  };
}

function toDatabaseDateTime(value: string | null) {
  if (!value) {
    return null;
  }

  const timestamp = Date.parse(value);

  if (Number.isNaN(timestamp)) {
    return null;
  }

  return new Date(timestamp).toISOString();
}

function validateIkmanUrl(url: string):
  | { ok: true; url: URL }
  | { ok: false; message: string } {
  if (!url) {
    return { ok: false, message: "Advertisement URL is required." };
  }

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(url);
  } catch {
    return { ok: false, message: "Enter a valid URL." };
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  const isIkmanHost = hostname === "ikman.lk" || hostname.endsWith(".ikman.lk");

  if (!isIkmanHost) {
    return { ok: false, message: "Only ikman.lk URLs are allowed." };
  }

  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    return { ok: false, message: "Only HTTP and HTTPS URLs are allowed." };
  }

  if (!isAdvertisementPath(parsedUrl.pathname)) {
    return {
      ok: false,
      message: "Enter an ikman advertisement URL that contains /ad/.",
    };
  }

  return { ok: true, url: parsedUrl };
}

function getResponseChecks({
  contentType,
  finalUrl,
  html,
}: {
  contentType: string;
  finalUrl: string;
  html: string;
}) {
  return {
    isHtml: contentType.toLowerCase().includes("text/html"),
    isIkmanUrl: isIkmanFinalUrl(finalUrl),
    isAdvertisementPath: isAdvertisementFinalUrl(finalUrl),
    looksLikeBlockPage: looksLikeBlockPage(html),
    hasReasonableLength: html.length >= MIN_HTML_LENGTH,
  };
}

function isAdvertisementFinalUrl(url: string) {
  try {
    return isAdvertisementPath(new URL(url).pathname);
  } catch {
    return false;
  }
}

function isAdvertisementPath(pathname: string) {
  return pathname.toLowerCase().split("/").includes("ad");
}

function isIkmanFinalUrl(url: string) {
  try {
    const parsedUrl = new URL(url);
    const hostname = parsedUrl.hostname.toLowerCase();

    return hostname === "ikman.lk" || hostname.endsWith(".ikman.lk");
  } catch {
    return false;
  }
}

function looksLikeBlockPage(html: string) {
  const normalized = html.toLowerCase();

  return (
    normalized.includes("generated by cloudfront") ||
    normalized.includes("the request could not be satisfied") ||
    normalized.includes("access denied") ||
    normalized.includes("request blocked")
  );
}

function parseBikeListing(
  html: string,
  finalUrl: string,
  requestedUrl: string
): BikeListing {
  const $ = cheerio.load(html);
  const scrapedAt = new Date().toISOString();
  const metadata = extractMetadata($);
  const jsonLd = extractJsonLd($);
  const attributes = extractAttributes($);
  const bodyText = normalizeWhitespace($("body").text());
  const title = firstText(
    metadata["og:title"],
    metadata["twitter:title"],
    findJsonValue(jsonLd, ["name", "headline"]),
    $("h1").first().text(),
    $("title").first().text()
  );
  const description = firstNullableText(
    metadata["og:description"],
    metadata.description,
    metadata["twitter:description"],
    findJsonValue(jsonLd, ["description"])
  );
  const imageUrls = extractImageUrls($, finalUrl, metadata, jsonLd);
  const priceText = firstText(
    metadata["product:price:amount"],
    metadata["og:price:amount"],
    findJsonValue(jsonLd, ["price"]),
    findAttribute(attributes, ["price"]),
    findByRegex(bodyText, /(?:rs\.?|lkr)\s*[\d,]+(?:\.\d+)?/i)
  );
  const locationText = firstText(
    findAttribute(attributes, ["location", "address"]),
    metadata["og:locality"],
    ""
  );
  const { province, district, city } = splitLocation(locationText);

  return {
    id: null,
    listingId: extractListingId(finalUrl, bodyText),
    listingUrl: finalUrl,
    title: cleanTitle(title),
    description,
    price: parsePrice(priceText),
    currency:
      findJsonValue(jsonLd, ["priceCurrency"]) ??
      detectCurrency(priceText) ??
      "LKR",
    brand:
      findAttribute(attributes, ["brand", "make"]) ??
      findJsonValue(jsonLd, ["brand"]),
    model:
      findAttribute(attributes, ["model"]) ?? findJsonValue(jsonLd, ["model"]),
    year: parseInteger(
      findAttribute(attributes, [
        "year",
        "manufacture year",
        "year of manufacture",
      ]) ??
        findJsonValue(jsonLd, ["vehicleModelDate", "releaseDate"])
    ),
    condition: findAttribute(attributes, ["condition"]),
    mileageKm: parseInteger(
      findAttribute(attributes, ["mileage", "mileage km", "kilometers"])
    ),
    engineCapacity: parseInteger(
      findAttribute(attributes, [
        "engine capacity",
        "engine",
        "capacity",
        "cc",
      ])
    ),
    bikeType: findAttribute(attributes, ["bike type", "type"]),
    fuelType: findAttribute(attributes, ["fuel type", "fuel"]),
    transmission: findAttribute(attributes, ["transmission"]),
    color: findAttribute(attributes, ["colour", "color"]),
    sellerName: findAttribute(attributes, ["seller", "seller name", "name"]),
    sellerType: findAttribute(attributes, ["seller type", "posted by"]),
    phoneNumber: findPhoneNumber(bodyText),
    province,
    district,
    city,
    postedAt: findPostedAt($, attributes, bodyText),
    imageUrls,
    imageCount: imageUrls.length,
    scrapedAt,
    isActive: true,
    rawData: {
      requestedUrl,
      finalUrl,
      metadata,
      attributes,
      jsonLd,
    },
    createdAt: null,
    updatedAt: null,
  };
}

function extractMetadata($: CheerioAPI) {
  const metadata: Record<string, string> = {};

  $("meta").each((_, element) => {
    const key =
      $(element).attr("property") ??
      $(element).attr("name") ??
      $(element).attr("itemprop");
    const content = $(element).attr("content");

    if (key && content) {
      metadata[key.trim().toLowerCase()] = normalizeWhitespace(content);
    }
  });

  return metadata;
}

function extractJsonLd($: CheerioAPI) {
  const jsonLd: unknown[] = [];

  $('script[type="application/ld+json"]').each((_, element) => {
    const content = $(element).contents().text();

    try {
      jsonLd.push(JSON.parse(content));
    } catch {
      jsonLd.push({ parseError: true, raw: content.slice(0, 500) });
    }
  });

  return jsonLd;
}

function extractAttributes($: CheerioAPI) {
  const attributes: Record<string, string> = {};

  $("dt").each((_, element) => {
    const key = normalizeLabel($(element).text());
    const value = normalizeWhitespace($(element).next("dd").text());

    if (key && value) {
      attributes[key] = value;
    }
  });

  $("li, div, span, p").each((_, element) => {
    const text = normalizeWhitespace($(element).text());
    const match = text.match(/^([^:]{2,40}):\s*(.{1,120})$/);

    if (!match) {
      return;
    }

    const key = normalizeLabel(match[1]);
    const value = normalizeWhitespace(match[2]);

    if (key && value && !attributes[key]) {
      attributes[key] = value;
    }
  });

  return attributes;
}

function extractImageUrls(
  $: CheerioAPI,
  finalUrl: string,
  metadata: Record<string, string>,
  jsonLd: unknown[]
) {
  const urls = new Set<string>();
  const addUrl = (value?: string | null) => {
    if (!value) {
      return;
    }

    try {
      urls.add(new URL(value, finalUrl).href);
    } catch {
      return;
    }
  };

  addUrl(metadata["og:image"]);
  addUrl(metadata["twitter:image"]);
  addUrl(findJsonValue(jsonLd, ["image", "thumbnailUrl"]));

  $("img").each((_, element) => {
    addUrl($(element).attr("src"));
    addUrl($(element).attr("data-src"));
  });

  return Array.from(urls).filter((url) => !url.startsWith("data:"));
}

function firstText(...values: Array<string | null | undefined>) {
  return firstNullableText(...values) ?? "";
}

function firstNullableText(...values: Array<string | null | undefined>) {
  for (const value of values) {
    const cleaned = normalizeWhitespace(value ?? "");

    if (cleaned) {
      return cleaned;
    }
  }

  return null;
}

function findAttribute(attributes: Record<string, string>, labels: string[]) {
  for (const label of labels) {
    const normalized = normalizeLabel(label);

    if (attributes[normalized]) {
      return attributes[normalized];
    }
  }

  return null;
}

function findByRegex(text: string, pattern: RegExp) {
  return text.match(pattern)?.[0] ?? null;
}

function findJsonValue(json: unknown, keys: string[]): string | null {
  if (Array.isArray(json)) {
    for (const item of json) {
      const value = findJsonValue(item, keys);

      if (value) {
        return value;
      }
    }

    return null;
  }

  if (!json || typeof json !== "object") {
    return null;
  }

  for (const [key, value] of Object.entries(json)) {
    if (keys.includes(key) && typeof value === "string") {
      return normalizeWhitespace(value);
    }

    if (keys.includes(key) && typeof value === "number") {
      return String(value);
    }

    if (keys.includes(key) && Array.isArray(value)) {
      const firstString = value.find((item) => typeof item === "string");

      if (firstString) {
        return normalizeWhitespace(firstString);
      }
    }

    if (keys.includes(key) && value && typeof value === "object") {
      const nestedName = findJsonValue(value, ["name"]);

      if (nestedName) {
        return nestedName;
      }
    }

    const nestedValue = findJsonValue(value, keys);

    if (nestedValue) {
      return nestedValue;
    }
  }

  return null;
}

function cleanTitle(title: string) {
  return title
    .replace(/\s*\|\s*ikman.*$/i, "")
    .replace(/\s*-\s*ikman.*$/i, "")
    .trim();
}

function parsePrice(value: string | null) {
  if (!value) {
    return null;
  }

  const normalized = value.replace(/[^\d.]/g, "");
  const parsed = Number(normalized);

  return Number.isFinite(parsed) ? parsed : null;
}

function detectCurrency(value: string | null) {
  if (!value) {
    return null;
  }

  return /lkr|rs\.?/i.test(value) ? "LKR" : null;
}

function parseInteger(value: string | null) {
  if (!value) {
    return null;
  }

  const parsed = Number.parseInt(value.replace(/[^\d]/g, ""), 10);

  return Number.isFinite(parsed) ? parsed : null;
}

function splitLocation(location: string | null) {
  const parts = (location ?? "")
    .split(",")
    .map((part) => normalizeWhitespace(part))
    .filter(Boolean);

  return {
    province: parts.length >= 3 ? parts[parts.length - 1] : null,
    district: parts.length >= 2 ? parts[parts.length - 2] : parts[0] ?? null,
    city: parts.length >= 2 ? parts[0] : null,
  };
}

function extractListingId(finalUrl: string, bodyText: string) {
  const fromUrl = finalUrl.match(/\/ad\/([^/?#]+)/i)?.[1];
  const fromBody = bodyText.match(/(?:ad|listing)\s*id\s*:?\s*([a-z0-9-]+)/i)?.[1];

  return fromUrl ?? fromBody ?? null;
}

function findPhoneNumber(text: string) {
  return (
    text.match(/(?:\+94|0)\s?\d{2}\s?\d{3}\s?\d{4}/)?.[0] ?? null
  );
}

function findPostedAt(
  $: CheerioAPI,
  attributes: Record<string, string>,
  bodyText: string
) {
  const datetime = $("time").first().attr("datetime");
  const postedAttribute = findAttribute(attributes, [
    "posted on",
    "posted",
    "date posted",
  ]);
  const textMatch = bodyText.match(
    /(?:posted|published)\s*(?:on)?\s*:?\s*([a-z]{3,9}\s+\d{1,2},?\s+\d{4}[^.]*)/i
  )?.[1];

  return firstNullableText(datetime, postedAttribute, textMatch);
}

function normalizeLabel(value: string) {
  return normalizeWhitespace(value).replace(/\s+/g, " ").toLowerCase();
}

function normalizeWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function errorResponse(status: number, error: string, message: string) {
  return NextResponse.json(
    {
      ok: false,
      status,
      finalUrl: "",
      contentType: "",
      redirected: false,
      htmlLength: 0,
      listing: null,
      checks: {
        isHtml: false,
        isIkmanUrl: false,
        isAdvertisementPath: false,
        looksLikeBlockPage: false,
        hasReasonableLength: false,
      },
      error,
      message,
    },
    { status }
  );
}
