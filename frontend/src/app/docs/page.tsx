import type { Metadata } from "next";
import { DocsView } from "@/views/DocsView";

export const metadata: Metadata = { title: "Documentation" };

export default function Page() { return <DocsView />; }
