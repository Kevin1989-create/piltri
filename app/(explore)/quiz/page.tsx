"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** The quiz made way for Swipe (2026-12-07, owner) - old links land there. */
export default function QuizPage() {
  const router = useRouter();
  useEffect(() => router.replace("/swipe"), [router]);
  return null;
}
