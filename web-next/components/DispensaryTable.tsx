import type { ReactElement } from "react";
import { DataGrid, type DataGridColumn } from "@/components/ui/data-grid";
import { Badge } from "@/components/ui/badge";
import type { DispensaryOut } from "@/lib/types";

function titleCase(value: string | null | undefined): string {
  if (!value) return "-";
  return value
    .split(/[\s_-]+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

// Plan 29-13: market scan table columns. Type column dropped because
// the API now filters out delivery-only listings, leaving only
// storefronts (the Type column was repetitive).
const COLUMNS: DataGridColumn<DispensaryOut>[] = [
  {
    key: "name",
    header: "Name",
    className: "text-text-primary min-w-[220px]",
    headerClassName: "min-w-[220px]"
  },
  {
    key: "license_type",
    header: "License",
    render: (d) =>
      d.license_type ? <Badge variant="default">{titleCase(d.license_type)}</Badge> : "-"
  },
  {
    key: "address",
    header: "Address",
    render: (d) => d.address ?? "-",
    className: "text-text-secondary"
  },
  {
    key: "city",
    header: "City",
    render: (d) => d.city ?? "-",
    className: "text-text-secondary"
  },
  {
    key: "state",
    header: "State",
    render: (d) => d.state ?? "-",
    className: "text-text-secondary"
  },
  {
    key: "zip_code",
    header: "ZIP",
    render: (d) => d.zip_code ?? "-",
    className: "text-text-secondary"
  },
  {
    key: "phone",
    header: "Phone",
    render: (d) => d.phone ?? "-",
    className: "text-text-secondary"
  },
  {
    key: "website",
    header: "Website",
    render: (d) =>
      d.website ? (
        <a
          href={d.website}
          target="_blank"
          rel="noreferrer"
          className="text-mint hover:underline"
        >
          Website
        </a>
      ) : (
        "-"
      ),
    className: "text-text-secondary"
  }
];

interface DispensaryTableProps {
  dispensaries: DispensaryOut[];
}

export function DispensaryTable({ dispensaries }: DispensaryTableProps): ReactElement {
  return (
    <DataGrid<DispensaryOut>
      columns={COLUMNS}
      rows={dispensaries}
      rowKey={(r) => r.id}
      emptyMessage="No dispensaries match the current filters."
      scrollable={false}
      responsive
    />
  );
}
