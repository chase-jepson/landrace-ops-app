import { render, waitFor } from "@testing-library/react";
import { HomepageMap } from "@/components/homepage/homepage-map";
import { DispensaryMap } from "@/components/DispensaryMap";

vi.mock("@/lib/api", () => ({
  getDispensariesGeoJSON: vi.fn().mockResolvedValue({ features: [] }),
  listDispensaries: vi.fn()
}));
vi.mock("@/lib/theme", () => ({ useTheme: () => ({ theme: "mint-dark" }) }));

async function expectCredits(container: HTMLElement): Promise<void> {
  await waitFor(() => {
    const credits = container.querySelector(".leaflet-control-attribution");
    expect(credits?.textContent).toContain("© OpenStreetMap contributors");
    expect(
      credits?.querySelector('a[href="https://www.openstreetmap.org/copyright"]')
    ).not.toBeNull();
  });
}

describe("map tiles", () => {
  it("shows them on the homepage map", async () => {
    const { container } = render(
      <HomepageMap dots={[]} center={[30, -140]} zoom={13} />
    );
    await expectCredits(container);
  });

  it("shows them on the dispensary map", async () => {
    const { container } = render(<DispensaryMap />);
    await expectCredits(container);
  });

  it("uses the exact URL and referrer policy that OpenStreetMap asks for", async () => {
    const { container } = render(
      <HomepageMap dots={[]} center={[30, -140]} zoom={13} />
    );
    await waitFor(() => {
      const tile = container.querySelector<HTMLImageElement>("img.leaflet-tile");
      expect(tile?.src).toMatch(
        /^https:\/\/tile\.openstreetmap\.org\/13\/\d+\/\d+\.png$/
      );
      expect(tile?.referrerPolicy).toBe("strict-origin-when-cross-origin");
    });
  });

  it("uses another provider and its credit when they are set", async () => {
    vi.stubEnv("NEXT_PUBLIC_MAP_TILE_URL", "https://tiles.example.com/{z}/{x}/{y}.png");
    vi.stubEnv("NEXT_PUBLIC_MAP_TILE_CREDIT", "© Example Maps");
    vi.resetModules();
    const { mapTiles } = await import("@/lib/map-tiles");
    expect(mapTiles(false)).toMatchObject({
      url: "https://tiles.example.com/{z}/{x}/{y}.png",
      attribution: "© Example Maps",
      className: "map-tiles"
    });
    vi.unstubAllEnvs();
  });
});
