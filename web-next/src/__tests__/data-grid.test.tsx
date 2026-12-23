import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DataGrid } from "../../components/ui/data-grid";

interface Row { name: string; count: number; }

describe("DataGrid primitive", () => {
  it("renders headers + rows from columns + rows props", () => {
    render(
      <DataGrid<Row>
        columns={[
          { key: "name", header: "Name" },
          { key: "count", header: "Count" }
        ]}
        rows={[{ name: "A", count: 1 }, { name: "B", count: 2 }]}
      />
    );
    expect(screen.getByText("Name")).toBeDefined();
    expect(screen.getByText("A")).toBeDefined();
    expect(screen.getByText("B")).toBeDefined();
  });

  it("render prop wraps cell content", () => {
    render(
      <DataGrid<Row>
        columns={[
          { key: "name", header: "Name", render: (r) => <em data-testid="cell">{r.name}</em> }
        ]}
        rows={[{ name: "A", count: 1 }]}
      />
    );
    const cell = screen.getByTestId("cell");
    expect(cell.tagName).toBe("EM");
    expect(cell.textContent).toBe("A");
  });

  it("empty rows renders emptyMessage", () => {
    render(
      <DataGrid<Row>
        columns={[{ key: "name", header: "Name" }]}
        rows={[]}
        emptyMessage="Nothing yet"
      />
    );
    expect(screen.getByText("Nothing yet")).toBeDefined();
  });

  it("pagination renders N page buttons with active state on current page", () => {
    const onPageChange = vi.fn();
    render(
      <DataGrid<Row>
        columns={[{ key: "name", header: "Name" }]}
        rows={[{ name: "A", count: 1 }]}
        page={2}
        pageCount={5}
        onPageChange={onPageChange}
      />
    );
    const page2 = screen.getByRole("button", { name: "Page 2" });
    expect(page2.getAttribute("data-active")).toBe("true");
    expect(page2.getAttribute("aria-current")).toBe("page");

    const page3 = screen.getByRole("button", { name: "Page 3" });
    expect(page3.getAttribute("data-active")).toBeNull();

    fireEvent.click(page3);
    expect(onPageChange).toHaveBeenCalledWith(3);
  });

  it("sticky header + zebra row utilities applied", () => {
    const { container } = render(
      <DataGrid<Row>
        columns={[{ key: "name", header: "Name" }]}
        rows={[{ name: "A", count: 1 }, { name: "B", count: 2 }]}
      />
    );
    const thead = container.querySelector("thead");
    expect(thead?.className).toContain("sticky");
    expect(thead?.className).toContain("top-0");
    const rows = container.querySelectorAll("tbody tr");
    expect(rows[0].className).toContain("odd:bg-bg-elevated");
    expect(rows[1].className).toContain("even:bg-surface-1/40");
  });

  it("no pagination rendered when pageCount <= 1", () => {
    render(
      <DataGrid<Row>
        columns={[{ key: "name", header: "Name" }]}
        rows={[{ name: "A", count: 1 }]}
        page={1}
        pageCount={1}
      />
    );
    expect(screen.queryByRole("button", { name: /Page \d+/ })).toBeNull();
  });
});

type ResponsiveRow = { id: string; name: string; city: string };
const RESPONSIVE_COLUMNS = [
  { key: "name" as const, header: "Name" },
  { key: "city" as const, header: "City" }
];
const RESPONSIVE_ROWS: ResponsiveRow[] = [
  { id: "1", name: "Alpha", city: "LA" },
  { id: "2", name: "Beta", city: "NY" }
];

describe("DataGrid responsive prop", () => {
  it("default (no responsive), no sticky, no mask, no overflow-x-auto", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
      />
    );
    const html = container.innerHTML;
    expect(html).not.toMatch(/mask-image/);
    expect(html).not.toMatch(/overflow-x-auto/);
    expect(html).not.toMatch(/sticky left-0/);
  });

  it("responsive=true, outer wrapper has mask-image fade with md:mask-image:none", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive
      />
    );
    const outer = container.firstElementChild as HTMLElement;
    expect(outer.className).toMatch(
      /\[mask-image:linear-gradient\(to_right,black_calc\(100%-32px\),transparent\)\]/
    );
    expect(outer.className).toMatch(/md:\[mask-image:none\]/);
  });

  it("responsive=true, inner wrapper has overflow-x-auto md:overflow-x-visible", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive
      />
    );
    const inner = container.querySelector("table")?.parentElement as HTMLElement;
    expect(inner.className).toMatch(/overflow-x-auto/);
    expect(inner.className).toMatch(/md:overflow-x-visible/);
  });

  it("responsive=true, first <th> is sticky left-0 with shadow, cleared at md", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive
      />
    );
    const firstTh = container.querySelector("thead th") as HTMLElement;
    expect(firstTh.className).toMatch(/sticky/);
    expect(firstTh.className).toMatch(/left-0/);
    // Plan 29.1-07 (Gate 1 issue 3b): z-index bumped 10 → 20 so the sticky
    // header sits above hover/zebra overlays on neighboring cells.
    expect(firstTh.className).toMatch(/z-20/);
    expect(firstTh.className).toMatch(/bg-sidebar-bg/);
    expect(firstTh.className).toMatch(/shadow-\[2px_0_4px_-2px_rgba\(0,0,0,0\.4\)\]/);
    expect(firstTh.className).toMatch(/md:static/);
    expect(firstTh.className).toMatch(/md:shadow-none/);
    expect(firstTh.className).toMatch(/md:z-auto/);
  });

  it("responsive=true, first <td> in a row is sticky with data-sticky-first attribute", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive
      />
    );
    const firstRow = container.querySelector("tbody tr") as HTMLElement;
    const firstTd = firstRow.querySelector("td") as HTMLElement;
    expect(firstTd.className).toMatch(/sticky/);
    expect(firstTd.className).toMatch(/left-0/);
    // Plan 29.1-07 (Gate 1 issue 3b): z-index bumped 10 → 20 so the sticky
    // body cell sits above hover/zebra overlays on neighboring cells.
    expect(firstTd.className).toMatch(/z-20/);
    // Plan 29.1-08 (Gate 1 re-walk issue 4): bg-bg-elevated was REMOVED
    // from the inline className; zebra is now driven by
    // `.data-grid-responsive tbody tr:nth-child(odd|even) > td[data-sticky-first]`
    // rules in globals.css so even-index rows keep their bg-surface-1/40.
    expect(firstTd.getAttribute("data-sticky-first")).not.toBeNull();
    expect(firstTd.className).not.toMatch(/bg-bg-elevated/);
    expect(firstTd.className).toMatch(/shadow-\[2px_0_4px_-2px_rgba\(0,0,0,0\.4\)\]/);
    expect(firstTd.className).toMatch(/md:static/);
  });

  // Plan 29.1-08 (Gate 1 re-walk issue 4): outer wrapper carries the
  // `data-grid-responsive` class that scopes the globals.css zebra rules.
  it("responsive=true, outer wrapper carries data-grid-responsive class", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive
      />
    );
    const outer = container.firstElementChild as HTMLElement;
    expect(outer.className).toMatch(/data-grid-responsive/);
  });

  it("responsive=true, first <th> carries data-sticky-first attribute", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive
      />
    );
    const firstTh = container.querySelector("thead th") as HTMLElement;
    expect(firstTh.getAttribute("data-sticky-first")).not.toBeNull();
  });

  it("responsive='scroll-only', outer wrapper still carries data-grid-responsive (overflow + mask)", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive="scroll-only"
      />
    );
    const outer = container.firstElementChild as HTMLElement;
    expect(outer.className).toMatch(/data-grid-responsive/);
  });

  it("responsive=true, second <td> (colIdx=1) has no sticky class", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive
      />
    );
    const firstRow = container.querySelector("tbody tr") as HTMLElement;
    const tds = firstRow.querySelectorAll("td");
    expect(tds[1].className).not.toMatch(/sticky/);
  });

  it("responsive=true + scrollable=false, inner wrapper still carries overflow-x-auto", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive
        scrollable={false}
      />
    );
    const inner = container.querySelector("table")?.parentElement as HTMLElement;
    expect(inner.className).toMatch(/overflow-x-auto/);
  });

  // Plan 29.1-08 (Gate 1 re-walk issue 3): new `scroll-only` variant -
  // overflow + mask fade wrapper, no sticky first column.
  it("responsive='scroll-only', outer wrapper has mask-image fade with md:mask-image:none", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive="scroll-only"
      />
    );
    const outer = container.firstElementChild as HTMLElement;
    expect(outer.className).toMatch(
      /\[mask-image:linear-gradient\(to_right,black_calc\(100%-32px\),transparent\)\]/
    );
    expect(outer.className).toMatch(/md:\[mask-image:none\]/);
  });

  it("responsive='scroll-only', inner wrapper has overflow-x-auto md:overflow-x-visible", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive="scroll-only"
      />
    );
    const inner = container.querySelector("table")?.parentElement as HTMLElement;
    expect(inner.className).toMatch(/overflow-x-auto/);
    expect(inner.className).toMatch(/md:overflow-x-visible/);
  });

  it("responsive='scroll-only', first <th> has NO sticky class", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive="scroll-only"
      />
    );
    const firstTh = container.querySelector("thead th") as HTMLElement;
    expect(firstTh.className).not.toMatch(/sticky left-0/);
  });

  it("responsive='scroll-only', first <td> has NO sticky class", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive="scroll-only"
      />
    );
    const firstRow = container.querySelector("tbody tr") as HTMLElement;
    const firstTd = firstRow.querySelector("td") as HTMLElement;
    expect(firstTd.className).not.toMatch(/sticky left-0/);
  });

  it("responsive='sticky-col', string form equals boolean `true` (sticky on first <td>)", () => {
    const { container } = render(
      <DataGrid<ResponsiveRow>
        columns={RESPONSIVE_COLUMNS}
        rows={RESPONSIVE_ROWS}
        rowKey={(r) => r.id}
        responsive="sticky-col"
      />
    );
    const firstRow = container.querySelector("tbody tr") as HTMLElement;
    const firstTd = firstRow.querySelector("td") as HTMLElement;
    expect(firstTd.className).toMatch(/sticky/);
    expect(firstTd.className).toMatch(/left-0/);
    // Plan 29.1-08 (Gate 1 re-walk issue 4): sticky cell no longer has
    // inline bg-bg-elevated; zebra is driven by globals.css rules keyed
    // off the data-sticky-first attribute.
    expect(firstTd.getAttribute("data-sticky-first")).not.toBeNull();
  });
});
