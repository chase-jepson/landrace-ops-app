import type {
  Paginated,
  ProductOut,
  ProductDetailOut,
  BrandOut,
  StrainOut,
  DispensaryOut,
  DispensaryFeatureCollection,
  ReferenceGuideSummary,
  ReferenceGuideDetail,
  PacketSummary
} from "./types";
import { type QsValue, qsWithPrefix } from "./url";

import { getApiBaseUrl } from "@/lib/env";
const API_BASE = getApiBaseUrl();

export interface ListProductsParams {
  cursor?: string | null;
  offset?: number;
  limit?: number;
  search?: string;
  category?: string | string[];
  subcategory?: string | string[];
  classification?: string | string[];
  brand?: string | string[];
  strain?: string | string[];
  state?: string;
  sort_by?: "default" | "name" | "name_desc" | "newest";
}

export interface ListBrandsParams {
  cursor?: string;
  limit?: number;
  search?: string;
}

export interface ListStrainsParams {
  cursor?: string;
  limit?: number;
  search?: string;
  classification?: string;
}

export interface ListDispensariesParams {
  cursor?: string;
  offset?: number;
  limit?: number;
  state?: string | string[];
  license_type?: string | string[];
  city?: string;
  search?: string;
}

// Generic helper so callers benefit from compile-time type checking on their
// param shapes. The mapped-type constraint pins every value to a primitive
// serialiser the helper actually handles -- adding e.g. `boolean` to a
// callsite param interface will now fail at the call site instead of silently
// coercing to "true" / "false" via the old `as never` cast (review H-4).
//
// Implementation lives in `./url` so `lib/admin/client.ts` can share the same
// builder (review M-6 02-typescript). `qs` here is a thin local alias kept for
// callsite readability.
const qs = <T extends { [K in keyof T]: QsValue }>(params: T): string =>
  qsWithPrefix(params);

export async function listProducts(
  params: ListProductsParams = {}
): Promise<Paginated<ProductOut>> {
  const res = await fetch(`${API_BASE}/api/products${qs(params)}`);
  if (!res.ok) throw new Error(`listProducts: ${res.status}`);
  return res.json();
}

export async function getProductDetail(id: string): Promise<ProductDetailOut> {
  const res = await fetch(`${API_BASE}/api/products/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`getProductDetail: ${res.status}`);
  return res.json();
}

export async function listBrands(
  params: ListBrandsParams = {}
): Promise<Paginated<BrandOut>> {
  const res = await fetch(`${API_BASE}/api/brands${qs(params)}`);
  if (!res.ok) throw new Error(`listBrands: ${res.status}`);
  return res.json();
}

// Plan 29-14: top N brands by product attachment count. Feeds the catalog
// brand-filter combobox default list; client re-sorts alphabetically.
export async function listTopBrands(
  limit = 100
): Promise<Paginated<BrandOut>> {
  const res = await fetch(`${API_BASE}/api/brands/top?limit=${limit}`);
  if (!res.ok) throw new Error(`listTopBrands: ${res.status}`);
  return res.json();
}

export async function listStrains(
  params: ListStrainsParams = {}
): Promise<Paginated<StrainOut>> {
  const res = await fetch(`${API_BASE}/api/strains${qs(params)}`);
  if (!res.ok) throw new Error(`listStrains: ${res.status}`);
  return res.json();
}

// Plan 29-14: top N strains by product attachment count. Feeds the catalog
// strain-filter combobox default list; client re-sorts alphabetically.
export async function listTopStrains(
  limit = 100
): Promise<Paginated<StrainOut>> {
  const res = await fetch(`${API_BASE}/api/strains/top?limit=${limit}`);
  if (!res.ok) throw new Error(`listTopStrains: ${res.status}`);
  return res.json();
}

export async function listDispensaries(
  params: ListDispensariesParams = {}
): Promise<Paginated<DispensaryOut>> {
  const res = await fetch(`${API_BASE}/api/dispensaries${qs(params)}`);
  if (!res.ok) throw new Error(`listDispensaries: ${res.status}`);
  return res.json();
}

export function exportDispensariesCsvUrl(states: string[], includeHours = false): string {
  const u = new URLSearchParams();
  for (const s of states) u.append("state", s);
  if (includeHours) u.set("include_hours", "true");
  return `${API_BASE}/api/dispensaries/export?${u.toString()}`;
}

// Plan 28-07: bulk FeatureCollection fetcher, one request instead of 88.
// Edge-cached by Cloudflare per Cache-Control: public, max-age=300, SWR=3600.
// Plan 29-13: type filter dropped; delivery-only listings always excluded server-side.
export interface GeoJSONParams {
  state?: string | string[];
  license_type?: string | string[];
}

function appendMulti(
  u: URLSearchParams,
  key: string,
  value: string | string[] | undefined
): void {
  if (!value) return;
  if (Array.isArray(value)) {
    for (const v of value) if (v) u.append(key, v);
  } else {
    u.set(key, value);
  }
}

export async function getDispensariesGeoJSON(
  params?: GeoJSONParams | string | string[]
): Promise<DispensaryFeatureCollection> {
  const u = new URLSearchParams();
  // Back-compat: old callers passed a bare state string/array
  if (typeof params === "string" || Array.isArray(params)) {
    appendMulti(u, "state", params);
  } else if (params) {
    appendMulti(u, "state", params.state);
    appendMulti(u, "license_type", params.license_type);
  }
  const qs = u.toString();
  const res = await fetch(
    `${API_BASE}/api/dispensaries/geojson${qs ? "?" + qs : ""}`,
    { cache: "force-cache" }
  );
  if (!res.ok) throw new Error(`getDispensariesGeoJSON: ${res.status}`);
  return res.json();
}

// Taxonomy endpoints return {id, name, ...} records. The catalog filter
// accepts name strings, so we flatten here at the fetch boundary to keep
// consumers working with string[] and avoid React #31 from rendering an
// object directly.
async function fetchNameList(url: string): Promise<{ data: string[] }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetchNameList(${url}): ${res.status}`);
  const body = (await res.json()) as { data: Array<{ name: string } | string> };
  const data = body.data.map((row) => (typeof row === "string" ? row : row.name));
  return { data };
}

export async function listCategories(): Promise<{ data: string[] }> {
  return fetchNameList(`${API_BASE}/api/categories`);
}

export async function listSubcategories(category?: string): Promise<{ data: string[] }> {
  return fetchNameList(`${API_BASE}/api/subcategories${qs({ category })}`);
}

// Plan 29-14 v4: full subcategory list with parent category_name so the
// catalog FilterPills can narrow the subcategory popover options as the
// user picks categories (without a re-fetch).
export interface SubcategoryWithParent {
  id: string;
  name: string;
  category_id: string;
  category_name: string;
}

export async function listSubcategoriesWithParent(): Promise<{
  data: SubcategoryWithParent[];
}> {
  const res = await fetch(`${API_BASE}/api/subcategories`);
  if (!res.ok) throw new Error(`listSubcategoriesWithParent: ${res.status}`);
  return res.json();
}

export async function listClassifications(): Promise<{ data: string[] }> {
  return fetchNameList(`${API_BASE}/api/classifications`);
}

// 2026-04-29: reference guides are admin-only. Callers must pass the
// signed-in user's Supabase access token; the FastAPI router gates with
// require_admin and returns 401/403 without a valid bearer.
export async function listReferenceGuides(
  accessToken: string
): Promise<{ data: ReferenceGuideSummary[] }> {
  const res = await fetch(`${API_BASE}/api/reference-guides`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!res.ok) throw new Error(`listReferenceGuides: ${res.status}`);
  return res.json();
}

export async function getReferenceGuide(
  slug: string,
  accessToken: string
): Promise<ReferenceGuideDetail> {
  const res = await fetch(
    `${API_BASE}/api/reference-guides/${encodeURIComponent(slug)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) throw new Error(`getReferenceGuide: ${res.status}`);
  return res.json();
}

export async function listPackets(): Promise<{ data: PacketSummary[] }> {
  const res = await fetch(`${API_BASE}/api/packets`);
  if (!res.ok) throw new Error(`listPackets: ${res.status}`);
  return res.json();
}

export function packetDownloadUrl(slug: string): string {
  return `${API_BASE}/api/packets/${encodeURIComponent(slug)}/download`;
}

export interface HomepageStats {
  products: number;
  brands: number;
  dispensaries: number;
  dispensary_states: number;
}

export async function getHomepageStats(): Promise<HomepageStats> {
  // Cached on the Next.js server for an hour. The homepage renders often but
  // these counts barely move between deploys, so we're fine trading minute-
  // level freshness for near-zero DB load.
  const res = await fetch(`${API_BASE}/api/stats/homepage`, {
    next: { revalidate: 3600 }
  });
  if (!res.ok) throw new Error(`getHomepageStats: ${res.status}`);
  return res.json();
}
