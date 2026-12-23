import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

// Router mock — captures router.push calls so we can assert handoff to
// /market-scan/processing/{run_id}.
const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), prefetch: vi.fn() }),
}));

// Wizard now seeds itself from the user's saved profile via supabase-browser.
// Tests don't need that path; return an empty seed so the wizard renders blank.
vi.mock("@/lib/supabase-browser", () => ({
  createBrowserClient: () => ({
    auth: { getUser: async () => ({ data: { user: null } }) },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: null }) }),
      }),
    }),
  }),
}));

// Mock the API wrappers.
vi.mock("@/lib/compare/api", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/compare/api")>(
      "@/lib/compare/api",
    );
  return {
    ...actual,
    searchHomeStores: vi.fn(),
    ingestMenuByDispensary: vi.fn(),
    createRun: vi.fn(),
  };
});

import {
  ApiError,
  createRun,
  ingestMenuByDispensary,
  searchHomeStores,
} from "@/lib/compare/api";
import { CompareWizardModal } from "@/components/compare/CompareWizardModal";

function renderModal(): void {
  render(<CompareWizardModal open onOpenChange={() => {}} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  pushMock.mockClear();
});

const ACME = {
  id: "d-1",
  name: "Acme Cannabis",
  city: "Denver",
  state: "CO",
  lat: 39.74,
  lng: -104.99,
};

async function pickStoreFromTypeahead(): Promise<void> {
  vi.mocked(searchHomeStores).mockResolvedValue({ results: [ACME] });
  const input = await screen.findByLabelText("Select your dispensary");
  fireEvent.change(input, { target: { value: "Acme" } });
  // Wait past the 300ms search debounce.
  const picker = await screen.findByText("Acme Cannabis", {}, { timeout: 2000 });
  fireEvent.click(picker);
  await screen.findByText(/Reporting against:/);
}

describe("CompareWizardModal", () => {
  it("renders the menu step with the store typeahead on first render", async () => {
    renderModal();
    expect(screen.getByText("Run a competitive comparison")).toBeDefined();
    const dot = await screen.findByTestId("step-dot-1");
    expect(dot.getAttribute("data-state")).toBe("current");
    expect(
      await screen.findByLabelText("Select your dispensary"),
    ).toBeDefined();
  });

  it("typeahead pick binds the home store on the wizard", async () => {
    renderModal();
    await pickStoreFromTypeahead();
    expect(vi.mocked(searchHomeStores)).toHaveBeenCalled();
    expect(screen.getByText(/Acme Cannabis/)).toBeDefined();
  });

  it("Next ingests by dispensary id and advances to the review step", async () => {
    vi.mocked(ingestMenuByDispensary).mockResolvedValue({
      parse_id: "p-disp",
      product_count: 50,
    });
    renderModal();
    await pickStoreFromTypeahead();
    fireEvent.change(screen.getByLabelText("Email for your report"), {
      target: { value: "a@b.co" },
    });
    fireEvent.click(screen.getByText("Next"));
    await waitFor(() => {
      expect(
        screen.getByTestId("step-dot-2").getAttribute("data-state"),
      ).toBe("current");
    });
    expect(vi.mocked(ingestMenuByDispensary)).toHaveBeenCalledWith("d-1");
  });

  it("says how to add a menu when no store matches the search", async () => {
    vi.mocked(searchHomeStores).mockResolvedValue({ results: [] });
    renderModal();
    const input = await screen.findByLabelText("Select your dispensary");
    expect(screen.queryByText(/No store with a menu matches/)).toBeNull();
    fireEvent.change(input, { target: { value: "Nowhere" } });
    const hint = await screen.findByText(
      /No store with a menu matches/,
      {},
      { timeout: 2000 },
    );
    expect(hint.textContent).toMatch(/Put a CSV file in the menus folder/);
  });

  it("tells the user how to add a menu when the store has none", async () => {
    vi.mocked(ingestMenuByDispensary).mockRejectedValue(
      new ApiError(422, "no_menu_url", "no_menu_url_on_file"),
    );
    renderModal();
    await pickStoreFromTypeahead();
    fireEvent.change(screen.getByLabelText("Email for your report"), {
      target: { value: "a@b.co" },
    });
    fireEvent.click(screen.getByText("Next"));
    expect(
      await screen.findByText(/Put a CSV file in the menus folder/),
    ).toBeDefined();
  });

  it("Back on the review step returns to the menu step", async () => {
    vi.mocked(ingestMenuByDispensary).mockResolvedValue({
      parse_id: "p-disp",
      product_count: 50,
    });
    renderModal();
    await pickStoreFromTypeahead();
    fireEvent.change(screen.getByLabelText("Email for your report"), {
      target: { value: "a@b.co" },
    });
    fireEvent.click(screen.getByText("Next"));
    fireEvent.click(await screen.findByText("Back"));
    expect(await screen.findByText("Next")).toBeDefined();
    expect(screen.getByTestId("step-dot-1").getAttribute("data-state")).toBe(
      "current",
    );
  });

  it("shows the Reading view while ingest is in flight", async () => {
    let resolveIngest: (v: {
      parse_id: string;
      product_count: number;
    }) => void = () => {};
    vi.mocked(ingestMenuByDispensary).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveIngest = resolve;
        }),
    );
    renderModal();
    await pickStoreFromTypeahead();
    fireEvent.change(screen.getByLabelText("Email for your report"), {
      target: { value: "a@b.co" },
    });
    fireEvent.click(screen.getByText("Next"));
    expect(await screen.findByText("Reading menu")).toBeDefined();
    await act(async () => {
      resolveIngest({
        parse_id: "p-disp",
        product_count: 50,
        });
    });
  });

  it("on createRun 429 free_tier_exhausted: renders mapped copy, stays on review step", async () => {
    vi.mocked(ingestMenuByDispensary).mockResolvedValue({
      parse_id: "p-disp",
      product_count: 50,
    });
    vi.mocked(createRun).mockRejectedValue(
      new ApiError(429, "free_tier_exhausted", "limit"),
    );

    renderModal();
    await pickStoreFromTypeahead();
    fireEvent.change(screen.getByLabelText("Email for your report"), {
      target: { value: "a@b.co" },
    });
    fireEvent.click(screen.getByText("Next"));
    const cta = await screen.findByTestId("queue-cta");
    expect((cta as HTMLButtonElement).disabled).toBe(false);
    await act(async () => {
      fireEvent.click(cta);
    });

    await waitFor(() => {
      expect(screen.getByTestId("wizard-error").textContent).toMatch(
        /free comparison/,
      );
    });
    expect(screen.getByTestId("step-dot-2").getAttribute("data-state")).toBe(
      "current",
    );
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("on createRun success: router.push /market-scan/processing/<id> and modal closes", async () => {
    vi.mocked(ingestMenuByDispensary).mockResolvedValue({
      parse_id: "p-disp",
      product_count: 50,
    });
    vi.mocked(createRun).mockResolvedValue({
      run_id: "run-42",
      status: "pending",
      checkout_url: null,
    });

    renderModal();
    await pickStoreFromTypeahead();
    fireEvent.change(screen.getByLabelText("Email for your report"), {
      target: { value: "a@b.co" },
    });
    fireEvent.click(screen.getByText("Next"));
    const cta = await screen.findByTestId("queue-cta");
    await act(async () => {
      fireEvent.click(cta);
    });
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(
        "/market-scan/processing/run-42",
      );
    });
    const [body] = vi.mocked(createRun).mock.calls[0];
    expect(body.home_dispensary_id).toBe("d-1");
    expect(body.parse_id).toBe("p-disp");
    expect(body.email).toBe("a@b.co");
  });
});
