import type { ReactElement } from "react";
import { DataGrid, type DataGridColumn } from "@/components/ui/data-grid";
import { Bar, Line, Sparkline } from "@/components/ui/chart";
import { Badge } from "@/components/ui/badge";

interface StrainRow {
  id: number;
  name: string;
  thc: string;
  classification: "indica" | "sativa" | "hybrid";
}

const STRAIN_ROWS: StrainRow[] = [
  { id: 1, name: "Blue Dream", thc: "18%", classification: "hybrid" },
  { id: 2, name: "OG Kush", thc: "22%", classification: "indica" },
  { id: 3, name: "Sour Diesel", thc: "20%", classification: "sativa" },
  { id: 4, name: "Granddaddy Purple", thc: "19%", classification: "indica" },
];

const STRAIN_COLUMNS: DataGridColumn<StrainRow>[] = [
  { key: "name", header: "Name" },
  { key: "thc", header: "THC %" },
  {
    key: "classification",
    header: "Classification",
    render: (row) => (
      <Badge variant="classification" data-classification={row.classification}>
        {row.classification}
      </Badge>
    ),
  },
];

const WEEK_SALES = [3, 5, 2, 8, 6, 9, 7];

const importSample = `import { DataGrid } from "@/components/ui/data-grid";
import { Sparkline, Bar, Line } from "@/components/ui/chart";

<DataGrid columns={...} rows={...} />
<Sparkline data={[3,5,2,8,6,9,7]} />`;

export default function DataSection(): ReactElement {
  return (
    <section
      id="sg-data"
      data-testid="section-data"
      className="space-y-6 border-b border-border py-8"
    >
      <header className="space-y-1">
        <h2 className="text-xl font-semibold text-text-primary">Data</h2>
        <p className="max-w-2xl text-sm text-text-secondary">
          <code className="font-mono text-xs">DataGrid</code> composes Button
          variant=page for pagination. Charts are hand-rolled SVG (no Recharts);
          colors come from <code className="font-mono text-xs">currentColor</code>
          so each theme gets its own accent automatically.
        </p>
      </header>

      <div className="space-y-2">
        <h3 className="text-sm font-medium text-text-secondary">DataGrid</h3>
        <DataGrid<StrainRow> columns={STRAIN_COLUMNS} rows={STRAIN_ROWS} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-2 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4">
          <h3 className="text-sm font-medium text-text-secondary">Sparkline</h3>
          <div className="text-mint-muted">
            <Sparkline data={WEEK_SALES} ariaLabel="Weekly sales sparkline" />
          </div>
        </div>
        <div className="space-y-2 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4">
          <h3 className="text-sm font-medium text-text-secondary">Bar</h3>
          <div className="text-mint">
            <Bar data={WEEK_SALES} ariaLabel="Weekly sales bar chart" />
          </div>
        </div>
        <div className="space-y-2 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4">
          <h3 className="text-sm font-medium text-text-secondary">Line</h3>
          <div className="text-mint">
            <Line data={WEEK_SALES} ariaLabel="Weekly sales line chart" />
          </div>
        </div>
      </div>

      <pre className="overflow-x-auto rounded-[var(--radius-input)] border border-border bg-surface-1 p-4 font-mono text-xs">
        <code>{importSample}</code>
      </pre>
    </section>
  );
}
