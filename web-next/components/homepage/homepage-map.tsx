"use client";

import { useEffect, type ReactElement } from "react";
import { MapContainer, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useTheme } from "@/lib/theme";
import type { ScoredDot } from "@/lib/homepage/scored-dispensaries";
import { mapTiles } from "@/lib/map-tiles";

// #356: locked, display-only map for the homepage Market Scan act.
//
// Distinct from DispensaryMap (the full directory: clustering, click popups
// with NAMES, scroll zoom). Here every dot carries its score INSIDE the
// marker, there are no names anywhere, and the viewport is locked - the map is
// a vivid "here's your competitive field" visual, not an explorable directory.

interface HomepageMapProps {
  dots: ScoredDot[];
  center: [number, number];
  zoom: number;
}

// A score-bearing pill marker. The number lives inside the dot (per #356), so
// the dot scales with the score's digit count. Color is theme mint; a hover
// title shows a lightweight, name-free label (the score is already visible).
function scoreIcon(score: number): L.DivIcon {
  return L.divIcon({
    className: "",
    html: `<div class="hp-score-marker">${score}</div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });
}

function ScoreMarkers({ dots }: { dots: ScoredDot[] }): null {
  const map = useMap();
  useEffect(() => {
    if (dots.length === 0) return;
    const layer = L.layerGroup();
    for (const d of dots) {
      L.marker([d.lat, d.lon], { icon: scoreIcon(d.score) })
        // Name-free hover label (#356 privacy): just the score framed as a
        // Market Scan number. Leaflet tooltip, not a popup (hover, no click).
        .bindTooltip(`Market Scan score: ${d.score}`, {
          direction: "top",
          offset: [0, -16],
          opacity: 1,
          className: "hp-score-tooltip",
        })
        .addTo(layer);
    }
    layer.addTo(map);
    return () => {
      map.removeLayer(layer);
      layer.clearLayers();
    };
  }, [map, dots]);
  return null;
}

// Lock the viewport: no zoom (wheel/box/double-click/touch), no dragging. The
// map is a fixed visual, so all interaction handlers are disabled; hover
// tooltips still work because those are marker events, not map-pan events.
function LockViewport(): null {
  const map = useMap();
  useEffect(() => {
    map.dragging.disable();
    map.scrollWheelZoom.disable();
    map.doubleClickZoom.disable();
    map.boxZoom.disable();
    map.keyboard.disable();
    map.touchZoom.disable();
    // `tap` is a mobile-only handler absent from the Leaflet Map type; guard it.
    const tap = (map as L.Map & { tap?: { disable: () => void } }).tap;
    if (tap) tap.disable();
  }, [map]);
  return null;
}

export function HomepageMap({ dots, center, zoom }: HomepageMapProps): ReactElement {
  const { theme } = useTheme();
  const isLightTheme = theme === "forest-light" || theme === "navy-light";
  const tiles = mapTiles(isLightTheme);

  return (
    <div className="h-full w-full overflow-hidden rounded-[var(--radius-card)]">
      <MapContainer
        center={center}
        zoom={zoom}
        minZoom={zoom}
        maxZoom={zoom}
        style={{ height: "100%", width: "100%" }}
        scrollWheelZoom={false}
        zoomControl={false}
        dragging={false}
        doubleClickZoom={false}
      >
        <TileLayer key={tiles.className} {...tiles} />
        <ScoreMarkers dots={dots} />
        <LockViewport />
      </MapContainer>
    </div>
  );
}
