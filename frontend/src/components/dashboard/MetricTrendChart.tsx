"use client";

import { useId, useState } from "react";
import { formatPercentage, formatTimestampUtc } from "./dashboardData";

type MetricTrendChartProps = {
  label: string;
  values: number[];
  timestamps?: string[];
  colorClass: string;
};

type Point = { x: number; y: number };

function toPoints(values: number[]): Point[] {
  if (values.length === 0) {
    return [];
  }

  return values.map((value, index) => {
    const clamped = Math.max(0, Math.min(1, value));
    const x = values.length === 1 ? 50 : (index / (values.length - 1)) * 100;
    const y = 92 - clamped * 84;
    return { x, y };
  });
}

function toPolylineAttr(points: Point[]): string {
  return points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
}

function toAreaPath(points: Point[]): string {
  if (points.length < 2) {
    return "";
  }

  const line = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
    .join(" ");
  const last = points[points.length - 1];
  const first = points[0];
  return `${line} L ${last.x.toFixed(2)} 96 L ${first.x.toFixed(2)} 96 Z`;
}

export function MetricTrendChart({
  label,
  values,
  timestamps,
  colorClass,
}: MetricTrendChartProps) {
  const gradientId = useId();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const points = toPoints(values);
  const activeIndex =
    hoveredIndex !== null && hoveredIndex < values.length
      ? hoveredIndex
      : values.length > 0
        ? values.length - 1
        : null;
  const activeValue = activeIndex !== null ? values[activeIndex] : null;
  const activeTime =
    activeIndex !== null && timestamps && timestamps[activeIndex]
      ? formatTimestampUtc(timestamps[activeIndex])
      : null;

  const firstTimeLabel =
    timestamps && timestamps.length > 0
      ? formatTimestampUtc(timestamps[0])
      : null;
  const lastTimeLabel =
    timestamps && timestamps.length > 1
      ? formatTimestampUtc(timestamps[timestamps.length - 1])
      : null;

  return (
    <article className="fm-inset p-4">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-100">{label}</p>
          {activeTime ? (
            <p className="font-mono text-[10px] tabular-nums text-slate-400">
              {hoveredIndex !== null ? `Sample at ${activeTime}` : `Latest · ${activeTime}`}
            </p>
          ) : null}
        </div>
        <p className="rounded-lg border border-indigo-300/15 bg-indigo-500/10 px-2.5 py-0.5 font-mono text-sm font-semibold tabular-nums text-white">
          {activeValue !== null ? formatPercentage(activeValue) : "—"}
        </p>
      </div>

      {points.length === 0 ? (
        <div className="flex h-36 w-full items-center justify-center rounded-xl border border-dashed border-indigo-300/20 bg-[#0a142a] px-4 text-center text-xs text-slate-400">
          No samples yet · Waiting for active session data
        </div>
      ) : (
        <>
          <div className="relative h-36 w-full rounded-xl border border-indigo-300/15 bg-[#0a142a] px-2.5 py-2.5">
            <div className="pointer-events-none absolute inset-y-2.5 left-2 flex flex-col justify-between font-mono text-[9px] text-slate-500">
              <span>100%</span>
              <span>50%</span>
              <span>0%</span>
            </div>

            <svg
              viewBox="0 0 100 100"
              className="h-full w-full overflow-visible pl-6"
              preserveAspectRatio="none"
              role="img"
              aria-label={`${label} trend chart`}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="currentColor" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              <line
                x1="0"
                y1="25"
                x2="100"
                y2="25"
                stroke="rgba(148,184,255,0.18)"
                strokeDasharray="2 3"
                strokeWidth="0.8"
              />
              <line
                x1="0"
                y1="50"
                x2="100"
                y2="50"
                stroke="rgba(148,184,255,0.18)"
                strokeDasharray="2 3"
                strokeWidth="0.8"
              />
              <line
                x1="0"
                y1="75"
                x2="100"
                y2="75"
                stroke="rgba(148,184,255,0.18)"
                strokeDasharray="2 3"
                strokeWidth="0.8"
              />

              {points.length >= 2 ? (
                <path
                  d={toAreaPath(points)}
                  fill={`url(#${gradientId})`}
                  className={`${colorClass} transition-all duration-500`}
                />
              ) : null}

              {points.length >= 2 ? (
                <polyline
                  points={toPolylineAttr(points)}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  vectorEffect="non-scaling-stroke"
                  className={`${colorClass} transition-all duration-500`}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}

              {points.map((point, index) => {
                const isActive = index === activeIndex;
                return (
                  <g key={`${point.x}-${index}`}>
                    <circle
                      cx={point.x}
                      cy={point.y}
                      r={isActive ? "3" : "1.8"}
                      fill="currentColor"
                      className={`${colorClass} cursor-pointer transition-all`}
                      onMouseEnter={() => setHoveredIndex(index)}
                    >
                      <title>
                        {formatPercentage(values[index])}
                        {timestamps?.[index]
                          ? ` at ${formatTimestampUtc(timestamps[index])}`
                          : ""}
                      </title>
                    </circle>
                  </g>
                );
              })}
            </svg>
          </div>

          {firstTimeLabel ? (
            <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-slate-500">
              <span>{firstTimeLabel}</span>
              {lastTimeLabel ? <span>{lastTimeLabel}</span> : null}
            </div>
          ) : null}
        </>
      )}
    </article>
  );
}
