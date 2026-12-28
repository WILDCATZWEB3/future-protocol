import type { SocialLink } from "./types";

export const HOSTS = { twitter: ["x.com", "twitter.com"], telegram: ["t.me", "telegram.me"] };

export function urlError(v: string, hosts?: string[]): string | null {
  const s = v.trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "Use an http or https link";
    if (u.username || u.password) return "Invalid link";
    if (hosts && !hosts.some((h) => u.hostname === h || u.hostname.endsWith("." + h))) return "Use a " + hosts[0] + " link";
    return null;
  } catch { return "Enter a full link starting with https://"; }
}

export function socialError(links: SocialLink[]): string | null {
  for (const l of links) {
    if (!l.label.trim()) return "Each social link needs a label";
    if (!l.url.trim()) return "Each social link needs a URL";
    const e = urlError(l.url);
    if (e) return e;
  }
  return null;
}

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

export function readImage(file: File): Promise<string> {
  if (!IMAGE_TYPES.includes(file.type)) return Promise.reject(new Error("Use a PNG, JPEG, GIF or WebP image"));
  if (file.size > MAX_IMAGE_BYTES) return Promise.reject(new Error("Images must be 2 MB or smaller"));
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error("Couldn't read that file"));
    r.readAsDataURL(file);
  });
}
