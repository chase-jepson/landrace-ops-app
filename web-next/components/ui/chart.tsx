import type { ReactElement } from "react";
import { cn } from "@/lib/cn";

interface BaseChartProps {
  data: number[];
  width?: number;
  height?: number;
  className?: string;
  ariaLabel?: string;
}

function computePoints(data: number[], width: number, height: number): string {
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const stepX = data.length > 1 ? width / (data.length - 1) : 0;
  return data
    .map((v, i) => `${i * stepX},${height - ((v - min) / range) * height}`)
    .join(" ");
}

export function Sparkline({
  data,
  width = 120,
  height = 32,
  className,
  ariaLabel
}: BaseChartProps): ReactElement | null {
  if (data.length < 2) return null;
  const points = computePoints(data, width, height);
  const fillPath = `M 0,${height} L ${points} L ${width},${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={cn("w-full text-mint-muted", className)}
      aria-hidden={ariaLabel ? undefined : true}
      aria-label={ariaLabel}
      role={ariaLabel ? "img" : undefined}
    >
      <path d={fillPath} fill="currentColor" fillOpacity={0.3} />
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Line({
  data,
  width = 240,
  height = 80,
  className,
  ariaLabel
}: BaseChartProps): ReactElement | null {
  if (data.length < 2) return null;
  const points = computePoints(data, width, height);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={cn("w-full text-mint", className)}
      aria-hidden={ariaLabel ? undefined : true}
      aria-label={ariaLabel}
      role={ariaLabel ? "img" : undefined}
    >
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Bar({
  data,
  width = 240,
  height = 80,
  className,
  ariaLabel
}: BaseChartProps): ReactElement | null {
  if (data.length < 1) return null;
  const max = Math.max(...data, 0);
  const barGap = 2;
  const barWidth = Math.max(1, (width - barGap * (data.length - 1)) / data.length);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={cn("w-full text-mint", className)}
      aria-hidden={ariaLabel ? undefined : true}
      aria-label={ariaLabel}
      role={ariaLabel ? "img" : undefined}
    >
      {data.map((v, i) => {
        const h = max === 0 ? 0 : (v / max) * height;
        return (
          <rect
            key={i}
            x={i * (barWidth + barGap)}
            y={height - h}
            width={barWidth}
            height={h}
            fill="currentColor"
          />
        );
      })}
    </svg>
  );
}
