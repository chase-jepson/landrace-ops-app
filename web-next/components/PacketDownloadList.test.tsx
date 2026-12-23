import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";

const listPacketsMock = vi.fn();
vi.mock("@/lib/api", () => ({
  listPackets: () => listPacketsMock(),
  packetDownloadUrl: (slug: string) => `https://api.example/packets/${slug}.zip`
}));

import { PacketDownloadList } from "./PacketDownloadList";

async function renderAsync(node: Promise<React.ReactElement>) {
  const jsx = await node;
  return render(jsx);
}

describe("PacketDownloadList", () => {
  beforeEach(() => {
    listPacketsMock.mockReset();
  });

  it("renders one Card per packet with title, description, and download link", async () => {
    listPacketsMock.mockResolvedValue({
      data: [
        { slug: "retail-playbook", title: "Retail Playbook", description: "Overview for shop owners.", file_count: 4 },
        { slug: "compliance", title: "Compliance Guide", description: "State-by-state rules.", file_count: 1 }
      ]
    });
    await renderAsync(PacketDownloadList());
    expect(screen.getByText("Retail Playbook")).toBeDefined();
    expect(screen.getByText("Compliance Guide")).toBeDefined();
    expect(screen.getByText("Overview for shop owners.")).toBeDefined();
  });

  it("renders a file-count Badge per packet (plural vs singular)", async () => {
    listPacketsMock.mockResolvedValue({
      data: [
        { slug: "multi", title: "Multi", description: "d", file_count: 4 },
        { slug: "solo", title: "Solo", description: "d", file_count: 1 }
      ]
    });
    await renderAsync(PacketDownloadList());
    expect(screen.getByText("4 files")).toBeDefined();
    expect(screen.getByText("1 file")).toBeDefined();
  });

  it("download anchor points at packetDownloadUrl(slug) + has aria-label", async () => {
    listPacketsMock.mockResolvedValue({
      data: [{ slug: "brand-ops", title: "Brand Ops", description: "d", file_count: 2 }]
    });
    await renderAsync(PacketDownloadList());
    const link = screen.getByRole("link", { name: /Download Brand Ops packet/i }) as HTMLAnchorElement;
    expect(link.href).toBe("https://api.example/packets/brand-ops.zip");
  });

  it("renders an empty-state Card when no packets", async () => {
    listPacketsMock.mockResolvedValue({ data: [] });
    await renderAsync(PacketDownloadList());
    expect(screen.getByText(/No packets available/i)).toBeDefined();
  });

  it("source file contains no raw hex values", () => {
    const src = readFileSync(
      path.resolve(__dirname, "./PacketDownloadList.tsx"),
      "utf8"
    );
    expect(src.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });
});
