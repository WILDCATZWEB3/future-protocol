// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;

/** Strips control characters and markup from user text. */
export function cleanText(v: string, max = 1000): string {
  return v.normalize("NFC").replace(CONTROL, "").replace(/<[^>]*>/g, "").replace(/[<>]/g, "").trim().slice(0, max);
}

export function cleanUrl(v: unknown, hosts?: string[]): string | null {
  if (typeof v !== "string" || !v.trim() || v.length > 300) return null;
  try {
    const u = new URL(v.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.username || u.password) return null;
    if (hosts && !hosts.some((h) => u.hostname === h || u.hostname.endsWith("." + h))) return null;
    return u.toString();
  } catch { return null; }
}

export const SOCIAL_HOSTS = { twitter: ["x.com", "twitter.com"], telegram: ["t.me", "telegram.me"] };

export interface SocialLink { label: string; url: string }
export interface MetadataFields { description: string | null; imageUrl: string | null; website: string | null; twitter: string | null; telegram: string | null; socialLinks: SocialLink[] }

export function parseMetadata(raw: any): MetadataFields {
  const o = raw && typeof raw === "object" ? raw : {};
  const ext = o.extensions && typeof o.extensions === "object" ? o.extensions : {};
  const pick = (k: string) => o[k] ?? ext[k];
  const links = Array.isArray(o.socialLinks) ? o.socialLinks : [];
  return {
    description: typeof o.description === "string" ? cleanText(o.description, 1000) || null : null,
    imageUrl: cleanUrl(o.image),
    website: cleanUrl(pick("website") ?? o.external_url),
    twitter: cleanUrl(pick("twitter"), SOCIAL_HOSTS.twitter),
    telegram: cleanUrl(pick("telegram"), SOCIAL_HOSTS.telegram),
    socialLinks: links.slice(0, 5).flatMap((l: any) => {
      const url = cleanUrl(l?.url);
      const label = typeof l?.label === "string" ? cleanText(l.label, 30) : "";
      return url && label ? [{ label, url }] : [];
    }),
  };
}
