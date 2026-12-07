import type { Metadata } from "next";

// The page itself is a client component, which can't carry metadata.
export const metadata: Metadata = {
  title: "Swipe places: find where you'd live",
  description: "Swipe right on the places you'd love to live, left on the rest - Piltri learns your taste as you go.",
};

export default function SwipeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
