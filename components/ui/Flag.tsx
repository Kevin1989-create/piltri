"use client";

import { cn } from "@/lib/cn";

/**
 * A country's flag, small, beside its name (2026-12-05, owner: "a cute logo
 * of the country flag"). The flags are flag-icons' (MIT, public/flags/
 * LICENSE.txt), served with the site - no outside call. Decoration only:
 * the name beside it says the country; a code without a flag shows nothing.
 */
export function Flag({ code, className }: { code: string | null | undefined; className?: string }) {
  if (!code || !/^[a-z]{2}$/i.test(code)) return null;
  return (
    <img
      src={`/flags/${code.toLowerCase()}.svg`}
      alt=""
      aria-hidden
      width={16}
      height={12}
      loading="lazy"
      decoding="async"
      onError={(e) => (e.currentTarget.style.display = "none")}
      className={cn("inline-block h-3 w-4 flex-shrink-0 rounded-[2px] object-cover shadow-[0_0_0_1px_rgba(30,26,22,0.12)]", className)}
    />
  );
}
