import type { Metadata } from "next";
import { TokenView } from "@/views/TokenView";
export const metadata: Metadata = { title: "Token" };
export default async function Page({ params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  return <TokenView key={mint} mint={mint} />;
}
