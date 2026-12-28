import { Suspense } from "react";
import type { Metadata } from "next";
import { ExploreView } from "@/views/ExploreView";

export const metadata: Metadata = { title: "Explore" };

export default function Page() { return <Suspense fallback={<div className="container-x py-10 text-sm text-muted">Loading…</div>}><ExploreView /></Suspense>; }
