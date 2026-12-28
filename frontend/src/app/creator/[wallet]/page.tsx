import type { Metadata } from "next";
import { CreatorView } from "@/views/CreatorView";
export const metadata: Metadata = { title: "Creator" };
export default async function Page({ params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  return <CreatorView key={wallet} wallet={wallet} />;
}
