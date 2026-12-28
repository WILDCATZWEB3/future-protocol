import { createHash, createHmac } from "node:crypto";
import type { Db, Env } from "@future/core";
import { badRequest, HttpError } from "./http";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const hmac = (k: Buffer | string, d: string) => createHmac("sha256", k).update(d).digest();

export const IMAGE_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

export function sniffImage(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 6).toString("latin1") === "GIF87a" || b.subarray(0, 6).toString("latin1") === "GIF89a") return "image/gif";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export class Storage {
  readonly base: string;
  constructor(readonly db: Db, readonly env: Env) {
    this.base = (env.PUBLIC_ASSET_URL || env.BACKEND_URL).replace(/\/$/, "");
    if (env.STORAGE_PROVIDER === "pinata" && !env.PINATA_JWT) throw new Error("PINATA_JWT is required for STORAGE_PROVIDER=pinata");
    if (env.STORAGE_PROVIDER === "s3") {
      for (const k of ["S3_BUCKET", "S3_REGION", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_PUBLIC_URL"] as const) if (!env[k]) throw new Error(`${k} is required for STORAGE_PROVIDER=s3`);
    }
  }

  localUrl(id: string, type: string) { return `${this.base}/api/assets/${id}.${IMAGE_EXT[type] ?? "json"}`; }

  async put(data: Buffer, contentType: string) {
    const id = sha(data);
    const existing = await this.db.asset.findUnique({ where: { id } });
    if (existing && (existing.externalUrl || this.env.STORAGE_PROVIDER === "database")) return { id, url: existing.externalUrl ?? this.localUrl(id, existing.contentType) };
    const name = `${id}.${IMAGE_EXT[contentType] ?? "json"}`;
    let externalUrl: string | null = null;
    try {
      if (this.env.STORAGE_PROVIDER === "pinata") externalUrl = await this.pinata(data, contentType, name);
      if (this.env.STORAGE_PROVIDER === "s3") externalUrl = await this.s3(data, contentType, name);
    } catch (e) {
      throw new HttpError(502, "storage_failed", "Could not store the upload");
    }
    await this.db.asset.upsert({ where: { id }, create: { id, contentType, size: data.length, data: new Uint8Array(data), externalUrl }, update: { externalUrl } });
    return { id, url: externalUrl ?? this.localUrl(id, contentType) };
  }

  async image(base64: string) {
    const raw = base64.replace(/^data:image\/[a-z]+;base64,/, "");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) throw badRequest("invalid_image", "Image must be base64 encoded");
    const buf = Buffer.from(raw, "base64");
    if (buf.length > this.env.MAX_LOGO_BYTES) throw new HttpError(413, "image_too_large", `Image exceeds ${this.env.MAX_LOGO_BYTES} bytes`);
    const type = sniffImage(buf);
    if (!type) throw badRequest("invalid_image", "Image must be PNG, JPEG, GIF or WebP");
    return { ...(await this.put(buf, type)), contentType: type, size: buf.length };
  }

  async json(doc: unknown) { return this.put(Buffer.from(JSON.stringify(doc)), "application/json"); }

  private async pinata(data: Buffer, type: string, name: string) {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(data)], { type }), name);
    const res = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", { method: "POST", headers: { authorization: `Bearer ${this.env.PINATA_JWT}` }, body: form, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`pinata ${res.status}`);
    const { IpfsHash } = (await res.json()) as { IpfsHash: string };
    return `${this.env.IPFS_GATEWAY_URL.replace(/\/$/, "")}/${IpfsHash}`;
  }

  private async s3(data: Buffer, type: string, name: string) {
    const e = this.env;
    const endpoint = e.S3_ENDPOINT ? new URL(e.S3_ENDPOINT) : new URL(`https://${e.S3_BUCKET}.s3.${e.S3_REGION}.amazonaws.com`);
    const path = e.S3_ENDPOINT ? `/${e.S3_BUCKET}/${name}` : `/${name}`;
    const amz = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const day = amz.slice(0, 8);
    const payload = sha(data);
    const headers: Record<string, string> = { "content-type": type, host: endpoint.host, "x-amz-content-sha256": payload, "x-amz-date": amz };
    const signed = Object.keys(headers).sort();
    const canonical = ["PUT", path, "", signed.map((k) => `${k}:${headers[k]}\n`).join(""), signed.join(";"), payload].join("\n");
    const scope = `${day}/${e.S3_REGION}/s3/aws4_request`;
    const toSign = ["AWS4-HMAC-SHA256", amz, scope, sha(canonical)].join("\n");
    const key = hmac(hmac(hmac(hmac("AWS4" + e.S3_SECRET_ACCESS_KEY, day), e.S3_REGION!), "s3"), "aws4_request");
    const auth = `AWS4-HMAC-SHA256 Credential=${e.S3_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signed.join(";")}, Signature=${hmac(key, toSign).toString("hex")}`;
    const res = await fetch(new URL(path, endpoint), { method: "PUT", headers: { ...headers, authorization: auth }, body: new Uint8Array(data), signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`s3 ${res.status}`);
    return `${e.S3_PUBLIC_URL!.replace(/\/$/, "")}/${name}`;
  }
}
