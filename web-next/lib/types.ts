export interface AttributeOut {
  name: string;
  category: string;
}

export interface TerpeneOut {
  name: string;
  percentage: number | null;
}

export interface DayHours {
  open: string | null;
  close: string | null;
}

// D-24: FLAT contract. Brand/strain/category/subcategory/classification are
// scalar id + name pairs, NOT nested objects.
export interface ProductOut {
  id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  amount: string | null;
  uom: string | null;
  brand_id: string | null;
  brand_name: string | null;
  strain_id: string | null;
  strain_name: string | null;
  category_id: string | null;
  category_name: string | null;
  subcategory_id: string | null;
  subcategory_name: string | null;
  classification_id: string | null;
  classification_name: string | null;
  attributes: AttributeOut[];
  cannabinoids: string[];
  concentrate_types: string[];
}

export interface ProductDetailOut extends ProductOut {
  strain_description: string | null;
  breeder_name: string | null;
  terpenes: string[];
}

export interface BrandOut {
  id: string;
  name: string;
  description: string | null;
  website: string | null;
  is_mso: boolean;
  parent_brand_id: string | null;
  parent_name: string | null;
  logo_url: string | null;
}

export interface StrainOut {
  id: string;
  name: string;
  description: string | null;
  classification_name: string | null;
  breeder_name: string | null;
  terpenes: TerpeneOut[];
  attributes: AttributeOut[];
}

export interface DispensaryOut {
  id: string;
  name: string;
  type: string | null;
  license_type: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip_code: string | null;
  phone: string | null;
  website: string | null;
  latitude: number | null;
  longitude: number | null;
  services: string[];
  hours: Record<string, DayHours>;
}

export interface Paginated<T> {
  data: T[];
  next_cursor: string | null;
  has_more: boolean;
  total: number | null;
}

export interface ReferenceGuideSummary {
  slug: string;
  title: string;
  description: string | null;
  section: string | null;
}

export interface ReferenceGuideDetail {
  slug: string;
  title: string;
  markdown: string;
}

export interface PacketSummary {
  slug: string;
  title: string;
  description: string;
  file_count: number;
}

// Plan 28-07: RFC 7946 FeatureCollection for /api/dispensaries/geojson.
// Intentionally separate from DispensaryOut, this is the lean bulk payload
// (no hours/services) used by the map view to collapse the
// 88-chunk cold load into a single request.
export interface DispensaryFeatureProperties {
  id: string;
  name: string;
  state: string | null;
  city: string | null;
  license_type: string | null;
  type: string | null;
}

export interface DispensaryFeature {
  type: "Feature";
  // RFC 7946 §3.1.1: coordinates are [longitude, latitude], NOT [lat, lon]
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: DispensaryFeatureProperties;
}

export interface DispensaryFeatureCollection {
  type: "FeatureCollection";
  features: DispensaryFeature[];
}
