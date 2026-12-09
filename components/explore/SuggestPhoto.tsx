"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import type { PlacePhoto } from "@/lib/placePhoto";
import { sendSuggestion } from "@/lib/suggestions";

/**
 * "Suggest a better photo" (2026-12-09, owner): pick one of the place's
 * other photos, or paste a link to any photo on Wikimedia Commons (free
 * licences only - no uploads), with a name to be credited if wanted. It
 * goes to the back office; once approved it's the place's photo, with
 * "suggested by" under it.
 */
export function SuggestPhoto({
  place,
  placeName,
  photos,
  current,
  onClose,
}: {
  place: string;
  placeName?: string;
  photos: PlacePhoto[];
  current: PlacePhoto;
  onClose: () => void;
}) {
  const others = photos.filter((p) => p.page !== current.page).slice(0, 8);
  const [picked, setPicked] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const chosen = link.trim() || picked;
  const search = `https://commons.wikimedia.org/w/index.php?search=${encodeURIComponent(placeName ?? "")}&title=Special:MediaSearch&type=image`;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!chosen) return;
    setSending(true);
    setError(null);
    const err = await sendSuggestion({ kind: "photo", place, placeName, photo: chosen, name, email, website });
    setSending(false);
    if (err) setError(err);
    else setSent(true);
  }

  return createPortal(
    <div className="pointer-events-auto fixed inset-0 z-[1000] flex items-end justify-center bg-black/40 p-3 backdrop-blur-[2px] sm:items-center" onClick={onClose}>
      <form
        onSubmit={send}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl bg-surface p-4 text-ink-900 shadow-2xl [animation:swipe-rise_.3s_ease-out]"
      >
        {sent ? (
          <div className="py-4 text-center">
            <p className="font-serif text-xl">Thank you!</p>
            <p className="mt-1.5 text-sm text-ink-500">We&apos;ll look at it - if it&apos;s a better photo of {placeName ?? "the place"}, it&apos;ll take its place{name.trim() ? `, credited to ${name.trim()}` : ""}.</p>
            <button type="button" onClick={onClose} className="mt-4 rounded-full bg-ink-900 px-5 py-2 text-sm font-medium text-white">
              Close
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-serif text-lg leading-tight">Suggest a better photo</p>
                <p className="mt-0.5 text-xs text-ink-500">The best photo of {placeName ?? "this place"} - we check each one before it goes up.</p>
              </div>
              <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 -mt-1 rounded-full p-1.5 text-ink-500 hover:bg-ink-900/5 hover:text-ink-900">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            {others.length > 0 && (
              <>
                <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-ink-500">One of these</p>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                  {others.map((p) => (
                    <button
                      key={p.page}
                      type="button"
                      onClick={() => {
                        setPicked(picked === p.page ? null : p.page);
                        setLink("");
                      }}
                      className={cn("relative aspect-square overflow-hidden rounded-lg ring-2 transition-all", picked === p.page && !link ? "ring-piltri-amber" : "ring-transparent hover:ring-ink-900/20")}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- Wikimedia's own thumbnails */}
                      <img src={p.src(330)} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              </>
            )}

            <label className="mt-4 block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">{others.length ? "Or a link to another" : "A link to the photo"}</span>
              <input
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="https://commons.wikimedia.org/wiki/File:…"
                className="mt-1.5 w-full rounded-xl border border-surface-border bg-surface px-3 py-2 text-sm focus:border-piltri-amber focus:outline-none"
              />
              <span className="mt-1 block text-[11px] text-ink-500">
                Photos on Wikimedia Commons only (free to use).{" "}
                <a href={search} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink-900">
                  Search Commons for {placeName ?? "it"} ↗
                </a>
              </span>
            </label>

            <label className="mt-3 block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">Your name (optional)</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                placeholder="To credit you under the photo"
                className="mt-1.5 w-full rounded-xl border border-surface-border bg-surface px-3 py-2 text-sm focus:border-piltri-amber focus:outline-none"
              />
            </label>
            <label className="mt-3 block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">Your email (optional)</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={120}
                placeholder="To hear whether we used it"
                className="mt-1.5 w-full rounded-xl border border-surface-border bg-surface px-3 py-2 text-sm focus:border-piltri-amber focus:outline-none"
              />
              <span className="mt-1 block text-[11px] text-ink-500">Only used to tell you our decision.</span>
            </label>
            {/* People never see this; bots fill it in. */}
            <input value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] h-0 w-0 opacity-0" />

            {error && <p className="mt-3 text-xs text-score-weak">{error}</p>}
            <button
              type="submit"
              disabled={!chosen || sending}
              className="mt-4 w-full rounded-full bg-ink-900 py-2.5 text-sm font-medium text-white transition-opacity disabled:opacity-40"
            >
              {sending ? "Sending…" : "Send suggestion"}
            </button>
          </>
        )}
      </form>
    </div>,
    document.body
  );
}
