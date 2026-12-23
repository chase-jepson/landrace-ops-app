"use client";

import { useEffect, useState, type ReactElement } from "react";
import { MapContainer, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import L from "leaflet";
// Side-effect import: registers L.markerClusterGroup on the Leaflet namespace.
import "leaflet.markercluster";
import { getDispensariesGeoJSON, listDispensaries } from "@/lib/api";
import type { DispensaryFeature, DispensaryOut } from "@/lib/types";
import { useTheme } from "@/lib/theme";
import { mapTiles } from "@/lib/map-tiles";

// Plan 29-14: custom mint-colored divIcon matches the styleguide map
// (file:// index.html reference). Each marker is a 10px mint dot with a
// subtle outer glow, no default leaflet pin.
const MINT_ICON = L.divIcon({
  className: "",
  html: '<div class="dispensary-marker"></div>',
  iconSize: [10, 10],
  iconAnchor: [5, 5]
});
L.Marker.prototype.options.icon = MINT_ICON;

interface DispensaryMapProps {
  states?: string[];
  licenseTypes?: string[];
}

// Fallback pagination cap (matches /api/dispensaries server cap).
const PAGE_LIMIT = 200;
const US_CENTER: [number, number] = [39.5, -98.35];

// Unified marker shape consumed by the render pass. The geojson path and the
// paginated fallback both produce MarkerPoint[] so the popup code stays simple.
interface MarkerPoint {
  id: string;
  name: string;
  state: string | null;
  city: string | null;
  license_type: string | null;
  type: string | null;
  address: string | null;
  zip_code: string | null;
  website: string | null;
  lat: number;
  lon: number;
}

function featureToMarker(f: DispensaryFeature): MarkerPoint {
  const [lon, lat] = f.geometry.coordinates;
  return {
    id: f.properties.id,
    name: f.properties.name,
    state: f.properties.state,
    city: f.properties.city,
    license_type: f.properties.license_type,
    type: f.properties.type,
    // Lean geojson doesn't carry address/zip/website, popup degrades gracefully.
    address: null,
    zip_code: null,
    website: null,
    lat,
    lon
  };
}

function dispensaryToMarker(d: DispensaryOut): MarkerPoint | null {
  if (d.latitude === null || d.longitude === null) return null;
  return {
    id: d.id,
    name: d.name,
    state: d.state,
    city: d.city,
    license_type: d.license_type,
    type: d.type,
    address: d.address,
    zip_code: d.zip_code,
    website: d.website,
    lat: d.latitude,
    lon: d.longitude
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Build the popup HTML for a marker. Mirrors the prior JSX Popup render exactly:
// name (bold), optional address, city/state/zip line, optional license, optional website link.
function buildPopupHtml(m: MarkerPoint): string {
  const lines: string[] = [];
  lines.push(`<div class="space-y-1 text-xs">`);
  lines.push(`<div class="font-semibold">${escapeHtml(m.name)}</div>`);
  if (m.address) {
    lines.push(`<div>${escapeHtml(m.address)}</div>`);
  }
  const loc = [m.city, m.state, m.zip_code].filter(Boolean).join(", ");
  if (loc) {
    lines.push(`<div>${escapeHtml(loc)}</div>`);
  }
  if (m.license_type) {
    lines.push(`<div>License: ${escapeHtml(m.license_type)}</div>`);
  }
  if (m.website) {
    const href = escapeHtml(m.website);
    lines.push(
      `<div><a href="${href}" target="_blank" rel="noreferrer">${href}</a></div>`
    );
  }
  lines.push(`</div>`);
  return lines.join("");
}

// Plan 29-14: mounts the zoom control in the bottom-right (matches styleguide
// reference). react-leaflet's <MapContainer zoomControl={false}> skips the
// default, so we add one ourselves with the desired position.
function ZoomBottomRight(): null {
  const map = useMap();
  useEffect(() => {
    const ctrl = L.control.zoom({ position: "bottomright" });
    ctrl.addTo(map);
    return () => {
      ctrl.remove();
    };
  }, [map]);
  return null;
}

// Child component renders a leaflet.markercluster group containing every marker.
// Both the geojson primary path and the paginated fallback converge on `markers`
// so there is exactly one render path, the cluster group.
function ClusterLayer({ markers }: { markers: MarkerPoint[] }): null {
  const map = useMap();

  useEffect(() => {
    if (markers.length === 0) return;

    const cluster = L.markerClusterGroup({
      chunkedLoading: true,
      chunkInterval: 200,
      chunkDelay: 50,
      disableClusteringAtZoom: 12,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      maxClusterRadius: 80
    });

    const markerInstances: L.Marker[] = markers.map((m) =>
      L.marker([m.lat, m.lon]).bindPopup(buildPopupHtml(m))
    );
    cluster.addLayers(markerInstances);
    map.addLayer(cluster);

    return () => {
      map.removeLayer(cluster);
      cluster.clearLayers();
    };
  }, [map, markers]);

  return null;
}

export function DispensaryMap({
  states,
  licenseTypes
}: DispensaryMapProps): ReactElement {
  const [markers, setMarkers] = useState<MarkerPoint[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const { theme } = useTheme();
  const isLightTheme = theme === "forest-light" || theme === "navy-light";
  const tiles = mapTiles(isLightTheme);

  // Plan 29-14: join arrays for stable effect dep (dep array identity).
  const stateKey = (states ?? []).join(",");
  const ltKey = (licenseTypes ?? []).join(",");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setMarkers([]);

    async function loadAll(): Promise<void> {
      // 1. Primary path: single bulk geojson fetch (edge-cached, <2s cold).
      try {
        const fc = await getDispensariesGeoJSON({
          state: states && states.length ? states : undefined,
          license_type:
            licenseTypes && licenseTypes.length ? licenseTypes : undefined
        });
        if (cancelled) return;
        setMarkers(fc.features.map(featureToMarker));
        setLoading(false);
        return;
      } catch (bulkErr) {
        if (cancelled) return;
        // eslint-disable-next-line no-console
        console.warn(
          "DispensaryMap: geojson bulk fetch failed, falling back to paginated loader",
          bulkErr
        );
      }

      // 2. Fallback path: paginate /api/dispensaries (88 chunks, ~52s cold).
      try {
        const acc: MarkerPoint[] = [];
        let cursor: string | undefined = undefined;
        let safety = 0;
        while (safety < 200) {
          const page = await listDispensaries({
            cursor,
            limit: PAGE_LIMIT,
            state: states && states.length ? states : undefined,
            license_type:
              licenseTypes && licenseTypes.length ? licenseTypes : undefined
          });
          for (const d of page.data) {
            const m = dispensaryToMarker(d);
            if (m) acc.push(m);
          }
          if (cancelled) return;
          setMarkers([...acc]);
          if (!page.has_more || !page.next_cursor) break;
          cursor = page.next_cursor;
          safety += 1;
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load dispensaries");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadAll();
    return () => {
      cancelled = true;
    };
  }, [stateKey, ltKey]);

  // Plan 29-14 v4: drop the "N dispensaries with coordinates" counter
  // line. Error still surfaces if fetch fails so the
  // user sees something.

  return (
    <div className="flex-1 space-y-2">
      {loading ? (
        <p className="text-xs text-text-muted">Loading map…</p>
      ) : error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : null}
      <div className="h-[60vh] w-full md:h-[calc(100vh-14rem)] overflow-hidden rounded-[var(--radius-card)] border border-border bg-bg-elevated">
        <MapContainer
          center={US_CENTER}
          zoom={4}
          minZoom={3}
          style={{ height: "100%", width: "100%" }}
          scrollWheelZoom
          zoomControl={false}
        >
          <TileLayer key={tiles.className} {...tiles} />
          <ClusterLayer markers={markers} />
          <ZoomBottomRight />
        </MapContainer>
      </div>
    </div>
  );
}
