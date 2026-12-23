import "server-only";

import { createHash, createHmac } from "node:crypto";

/** Long enough to watch one section, short enough that a copied link dies. */
export const MEDIA_LINK_SECONDS = 60 * 60;

export interface MediaStore {
  host: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
const hmac = (key: string | Buffer, text: string): Buffer =>
  createHmac("sha256", key).update(text).digest();

/** A GET link for one private object that stops working after `seconds`.
 *  AWS Signature Version 4 in the query string, which Cloudflare R2 accepts. */
export function signObjectUrl(
  store: MediaStore,
  path: string,
  seconds: number,
  now: Date = new Date()
): string {
  const time = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = time.slice(0, 8);
  const scope = `${day}/${store.region}/s3/aws4_request`;
  const uri = `/${path.split("/").map(encodeURIComponent).join("/")}`;
  const query = new URLSearchParams({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${store.accessKeyId}/${scope}`,
    "X-Amz-Date": time,
    "X-Amz-Expires": String(seconds),
    "X-Amz-SignedHeaders": "host"
  }).toString();
  const request = ["GET", uri, query, `host:${store.host}`, "", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", time, scope, sha256(request)].join("\n");
  const key = [day, store.region, "s3", "aws4_request"].reduce<string | Buffer>(
    hmac,
    `AWS4${store.secretAccessKey}`
  );
  return `https://${store.host}${uri}?${query}&X-Amz-Signature=${hmac(key, toSign).toString("hex")}`;
}

/** Link for a lesson file in the private training bucket, or null when the
 *  bucket is not set up. `key` is `<course>/<lesson>/<file>`. */
export function signTrainingMedia(key: string): string | null {
  const {
    R2_ACCOUNT_ID: account,
    TRAINING_R2_BUCKET: bucket,
    TRAINING_R2_ACCESS_KEY_ID: accessKeyId,
    TRAINING_R2_SECRET_ACCESS_KEY: secretAccessKey
  } = process.env;
  if (!account || !bucket || !accessKeyId || !secretAccessKey) return null;
  const store = {
    host: `${account}.r2.cloudflarestorage.com`,
    region: "auto",
    accessKeyId,
    secretAccessKey
  };
  return signObjectUrl(store, `${bucket}/${key}`, MEDIA_LINK_SECONDS);
}
