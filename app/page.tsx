"use client";

import { type FormEvent, useState } from "react";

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

type FetchResult = {
  ok: boolean;
  status: number;
  finalUrl: string;
  contentType: string;
  redirected: boolean;
  htmlLength: number;
  listing: BikeListing | null;
  savedListing?: unknown;
  checks: {
    isHtml: boolean;
    isIkmanUrl: boolean;
    isAdvertisementPath: boolean;
    looksLikeBlockPage: boolean;
    hasReasonableLength: boolean;
  };
  error?: string;
  message?: string;
};

export default function Home() {
  const [url, setUrl] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<FetchResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleFetch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setIsLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await fetch("/api/fetch-ikman", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ url }),
      });

      const payload = (await response.json()) as FetchResult;
      setResult(payload);

      if (!response.ok || !payload.ok) {
        setError(payload.message ?? "Failed to fetch the advertisement page.");
      }
    } catch {
      setError("Network error while contacting the local API route.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-zinc-100 px-4 py-6 text-zinc-950 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-normal text-zinc-950">
            Bike Scraper
          </h1>
          <p className="text-sm text-zinc-600">
            Review scraped bike advertisements and save new listings.
          </p>
        </header>

        <ScraperCard
          isLoading={isLoading}
          onSubmit={handleFetch}
          url={url}
          onUrlChange={setUrl}
        />

        <div className="grid gap-3 md:grid-cols-2">
          <Alert
            title={result?.ok ? "Listing saved" : "Fetch ready"}
            message={
              result?.ok
                ? result.message ?? "Bike listing saved successfully."
                : "Paste an ikman advertisement URL to fetch, parse, and save it."
            }
            tone="success"
          />
          <Alert
            title={error ? "Save failed" : "Duplicate protection enabled"}
            message={
              error ??
              "Existing advertisements are rejected with a clear duplicate message."
            }
            tone="error"
          />
        </div>

        <JsonViewer result={result} />
      </div>
    </main>
  );
}

function ScraperCard({
  isLoading,
  onSubmit,
  url,
  onUrlChange,
}: {
  isLoading: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  url: string;
  onUrlChange: (value: string) => void;
}) {
  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm sm:p-5">
      <form className="flex flex-col gap-3 sm:flex-row" onSubmit={onSubmit}>
        <label className="sr-only" htmlFor="advertisement-url">
          Advertisement URL
        </label>
        <input
          id="advertisement-url"
          type="url"
          value={url}
          onChange={(event) => onUrlChange(event.target.value)}
          placeholder="Paste ikman bike advertisement URL..."
          className="h-11 min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-3 text-sm text-zinc-950 outline-none transition focus:border-zinc-950 focus:ring-2 focus:ring-zinc-950/10"
        />
        <button
          type="submit"
          disabled={isLoading}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-zinc-950 px-5 text-sm font-medium text-white shadow-sm transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-500 sm:w-auto"
        >
          {isLoading ? (
            <span className="h-4 w-4 rounded-full border-2 border-white/40 border-t-white motion-safe:animate-spin" />
          ) : null}
          {isLoading ? "Saving..." : "Fetch & Save"}
        </button>
      </form>
    </section>
  );
}

function JsonViewer({ result }: { result: FetchResult | null }) {
  const metadata = result
    ? [
        ["Status", String(result.status)],
        ["Final URL", result.finalUrl || "N/A"],
        ["Content Type", result.contentType || "N/A"],
        ["Redirected", result.redirected ? "Yes" : "No"],
        ["HTML Length", String(result.htmlLength)],
      ]
    : [];

  return (
    <section className="overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm">
      <div className="border-b border-zinc-200 px-4 py-4 sm:px-5">
        <h2 className="text-lg font-semibold text-zinc-950">
          Extracted Listing JSON
        </h2>
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        {result ? (
          <div className="grid gap-3 md:grid-cols-5">
            {metadata.map(([label, value]) => (
              <div
                className="rounded-md border border-zinc-200 bg-zinc-50 p-3"
                key={label}
              >
                <p className="text-xs font-medium uppercase text-zinc-500">
                  {label}
                </p>
                <p className="mt-1 truncate text-sm text-zinc-900" title={value}>
                  {value}
                </p>
              </div>
            ))}
          </div>
        ) : null}

        <textarea
          readOnly
          value={
            result?.listing
              ? JSON.stringify(result.listing, null, 2)
              : "No extracted JSON yet. Fetch an ikman advertisement URL to inspect the generated BikeListing object."
          }
          className="h-96 w-full resize-y rounded-md border border-zinc-300 bg-zinc-950 p-4 font-mono text-xs leading-5 text-zinc-100 outline-none"
        />
      </div>
    </section>
  );
}

function Alert({
  title,
  message,
  tone,
}: {
  title: string;
  message: string;
  tone: "success" | "error";
}) {
  const styles =
    tone === "success"
      ? "border-emerald-200 bg-emerald-50 text-emerald-950"
      : "border-rose-200 bg-rose-50 text-rose-950";

  return (
    <div className={`rounded-lg border px-4 py-3 shadow-sm ${styles}`}>
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 text-sm opacity-80">{message}</p>
    </div>
  );
}
