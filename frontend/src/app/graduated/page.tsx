import type { Metadata } from "next";
import { GraduatedView } from "@/views/GraduatedView";

export const metadata: Metadata = { title: "Graduated" };

export default function Page() { return <GraduatedView />; }
