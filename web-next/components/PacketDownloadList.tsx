import type { ReactElement } from "react";
import { Download } from "lucide-react";
import { listPackets, packetDownloadUrl } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export async function PacketDownloadList(): Promise<ReactElement> {
  const { data } = await listPackets();

  if (data.length === 0) {
    return (
      <Card className="p-6 text-center">
        <p className="text-sm text-text-muted">No packets available.</p>
      </Card>
    );
  }

  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {data.map((p) => (
        <li key={p.slug}>
          <Card className="flex h-full flex-col gap-3">
            <div className="space-y-1">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-base font-semibold text-text-primary">{p.title}</h3>
                <Badge variant="default">
                  {p.file_count} {p.file_count === 1 ? "file" : "files"}
                </Badge>
              </div>
              <p className="text-sm text-text-secondary">{p.description}</p>
            </div>
            <div className="mt-auto pt-2">
              <Button asChild variant="ghost" size="sm" className="gap-2">
                <a
                  href={packetDownloadUrl(p.slug)}
                  aria-label={`Download ${p.title} packet`}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download ZIP
                </a>
              </Button>
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}
