import type { Metadata } from "next";
import { LeaderboardView } from "@/views/LeaderboardView";

export const metadata: Metadata = { title: "Leaderboard" };

export default function Page() { return <LeaderboardView />; }
