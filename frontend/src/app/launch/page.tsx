import type { Metadata } from "next";
import { LaunchView } from "@/views/LaunchView";

export const metadata: Metadata = { title: "Launch a token" };

export default function Page() { return <LaunchView />; }
