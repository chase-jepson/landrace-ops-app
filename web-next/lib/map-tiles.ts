/** Map background. The default is the OpenStreetMap tile server, which needs no
 *  key. Its policy asks for this exact URL, a visible credit, and a Referer
 *  header: https://operations.osmfoundation.org/policies/tiles/
 *  Set NEXT_PUBLIC_MAP_TILE_URL to use another provider, and
 *  NEXT_PUBLIC_MAP_TILE_CREDIT to show the credit that it requires. */
const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_CREDIT =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

const customUrl = process.env.NEXT_PUBLIC_MAP_TILE_URL;

/** Props for react-leaflet's TileLayer. Set `key` from `className` so that the
 *  map draws the tiles again when the theme changes. */
export function mapTiles(isLightTheme: boolean) {
  return {
    url: customUrl || OSM_TILE_URL,
    attribution: process.env.NEXT_PUBLIC_MAP_TILE_CREDIT || OSM_CREDIT,
    // OpenStreetMap has light tiles only, so CSS darkens them.
    className: customUrl || isLightTheme ? "map-tiles" : "map-tiles map-tiles-dark",
    referrerPolicy: "strict-origin-when-cross-origin" as const,
    maxZoom: 19,
  };
}
