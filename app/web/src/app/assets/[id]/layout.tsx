import type { Metadata } from "next";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "https://future-protocol-api.onrender.com/api/v1";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;

  try {
    const res = await fetch(`${API_URL}/series/${encodeURIComponent(id)}`, {
      next: { revalidate: 60 },
    });
    if (res.ok) {
      const json = (await res.json()) as { data?: any };
      const s = json.data;
      if (s?.name) {
        const title = `${s.name} (${s.symbol})`;
        const assetKind = s.assetType === "BACKED" ? "Vault-backed FSA-1 claim" : "Conditional FSA-1 claim";
        const description =
          s.description ??
          `${assetKind} on Solana (${s.status}). View settlement conditions, collateral vault, and on-chain activity on FUTURE Protocol.`;
        const url = `https://futurelaunch.live/assets/${id}`;
        return {
          title,
          description,
          openGraph: {
            type: "website",
            url,
            title: `${title} | FUTURE Protocol`,
            description,
            images: [
              {
                url: "/og-image.png",
                width: 1200,
                height: 630,
                alt: `${title} — FUTURE Protocol`,
              },
            ],
          },
          twitter: {
            card: "summary_large_image",
            title: `${title} | FUTURE Protocol`,
            description,
            images: ["/og-image.png"],
          },
        };
      }
    }
  } catch {
    // Fall back to default metadata if API is temporarily unreachable
  }

  return {
    title: "Claim Series",
    description: "Inspect FSA-1 claim settlement conditions, collateral vaults, and activity on FUTURE Protocol.",
  };
}

export default function AssetDetailLayout({ children }: { children: React.ReactNode }) {
  return children;
}
