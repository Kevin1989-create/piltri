"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { track } from "@/lib/analytics";

/** A page_view on each page the visitor opens (lib/analytics.ts). The
 *  admin pages aren't counted. */
export function PageViews() {
  const path = usePathname();
  const id = useSearchParams().get("id");
  useEffect(() => {
    if (path.startsWith("/admin")) return;
    track("page_view");
  }, [path, id]);
  return null;
}
