"use client";

import { useId, useState } from "react";

export type BarDatum = { label: string; value: number | null; title?: string };

export function BarChart({
  data,
  height = 220,
  format,
}: {
  data: BarDatum[];
  height?: number;
  format: (value: number) => string;
}) {
  const maxAbs = Math.max(...data.map((d) => Math.abs(d.value ?? 0)), 1);
  const tickIndexes = [0, Math.floor(data.length / 4), Math.floor(data.length / 2), Math.floor((data.length * 3) / 4), data.length - 1]
    .filter((v, i, arr) => v >= 0 && v < data.length && arr.indexOf(v) === i);

  return (
    <div>
      <div className="relative" style={{ height }}>
        <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
        <div className="absolute inset-0 flex items-stretch gap-px">
          {data.map((d, i) => {
            const v = d.value;
            const h = v === null ? 0 : Math.min(100, (Math.abs(v) / maxAbs) * 100);
            return (
              <div
                key={`${d.label}-${i}`}
                className="group relative flex flex-1 flex-col"
                title={d.title ?? `${d.label}  ${v === null ? "无数据" : format(v)}`}
              >
                <div className="flex flex-1 items-end justify-center">
                  {v !== null && v >= 0 ? (
                    <div
                      className="w-full max-w-[14px] rounded-t-[2px] bg-up/70 transition-colors group-hover:bg-up"
                      style={{ height: `max(${h}%, 1px)` }}
                    />
                  ) : null}
                </div>
                <div className="flex flex-1 items-start justify-center">
                  {v !== null && v < 0 ? (
                    <div
                      className="w-full max-w-[14px] rounded-b-[2px] bg-down/70 transition-colors group-hover:bg-down"
                      style={{ height: `max(${h}%, 1px)` }}
                    />
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-muted tabular">
        {tickIndexes.map((idx) => (
          <span key={idx}>{data[idx]?.label}</span>
        ))}
      </div>
    </div>
  );
}

export type LineDatum = { label: string; value: number | null };

export type GroupBarDatum = { label: string; value: number | null; title?: string };

export type SeriesDef = { name: string; color: string; data: GroupBarDatum[] };

/** 多序列折线图：各序列数据点对齐（同长度同标签），悬停显示全部序列数值 */
export function MultiLineChart({
  series,
  height = 240,
  format,
}: {
  series: SeriesDef[];
  height?: number;
  format: (value: number) => string;
}) {
  const gradientId = useId().replace(/[:]/g, "");
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const labels = series[0]?.data.map((d) => d.label) ?? [];
  const allValues = series.flatMap((s) => s.data.map((d) => d.value ?? 0));
  if (labels.length < 2 || allValues.length === 0) {
    return <div className="py-8 text-center text-xs text-muted">数据不足以绘制走势</div>;
  }

  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const pad = (rawMax - rawMin || Math.abs(rawMax) || 1) * 0.12;
  const min = rawMin - pad;
  const max = rawMax + pad;
  const W = 600;
  const H = 160;
  const x = (i: number) => (i / (labels.length - 1)) * W;
  const y = (v: number) => H - ((v - min) / (max - min)) * H;

  const hovered = hoverIndex !== null ? hoverIndex : null;
  const hoverLeft = hoverIndex !== null ? (hoverIndex / (labels.length - 1)) * 100 : 0;
  const bubbleLeft = Math.min(85, Math.max(15, hoverLeft));

  return (
    <div>
      <div className="relative flex gap-2">
        <div className="relative flex-1" style={{ height }}>
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full" style={{ height }}>
            <defs>
              {series.map((s, i) => (
                <linearGradient key={s.name} id={`grad-${gradientId}-${i}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity="0.18" />
                  <stop offset="100%" stopColor={s.color} stopOpacity="0" />
                </linearGradient>
              ))}
            </defs>
            {series.map((s, i) => {
              const valid = s.data.filter((d) => d.value !== null);
              if (valid.length < 2) return null;
              const line = s.data
                .map((d, j) => (d.value === null ? null : `${j === 0 || s.data[j - 1]?.value === null ? "M" : "L"}${x(j).toFixed(1)},${y(d.value).toFixed(1)}`))
                .filter(Boolean)
                .join(" ");
              return (
                <g key={s.name}>
                  {i === 0 ? <path d={`${line} L${W},${H} L0,${H} Z`} fill={`url(#grad-${gradientId}-${i})`} /> : null}
                  <path d={line} fill="none" stroke={s.color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
                </g>
              );
            })}
          </svg>

          {hovered !== null ? (
            <>
              <div className="pointer-events-none absolute inset-y-0 w-px bg-accent/40" style={{ left: `${hoverLeft}%` }} />
              {series.map((s) => {
                const v = s.data[hovered]?.value;
                if (v === null || v === undefined) return null;
                return (
                  <div
                    key={s.name}
                    className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border bg-ink-800"
                    style={{ left: `${hoverLeft}%`, top: `${(y(v) / H) * 100}%`, borderColor: s.color }}
                  />
                );
              })}
              <div
                className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded border border-line bg-ink-800/95 px-2 py-1 text-[10px] tabular shadow-lg shadow-black/40"
                style={{ left: `${bubbleLeft}%`, top: "6%" }}
              >
                <span className="text-muted">{labels[hovered]}</span>
                {series.map((s) => {
                  const v = s.data[hovered]?.value;
                  if (v === null || v === undefined) return null;
                  return (
                    <span key={s.name} className="ml-1.5" style={{ color: s.color }}>
                      {s.name} {format(v)}
                    </span>
                  );
                })}
              </div>
            </>
          ) : null}

          <div
            className="absolute inset-0 cursor-crosshair"
            onMouseMove={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return;
              const ratio = (event.clientX - rect.left) / rect.width;
              setHoverIndex(Math.round(Math.min(1, Math.max(0, ratio)) * (labels.length - 1)));
            }}
            onMouseLeave={() => setHoverIndex(null)}
          />
        </div>
        <div className="flex w-16 flex-col justify-between text-right text-[10px] text-muted tabular">
          <span>{format(rawMax)}</span>
          <span>{format(rawMin)}</span>
        </div>
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted tabular">
        <span>{labels[0]}</span>
        <span>{labels.at(-1)}</span>
      </div>
    </div>
  );
}

/** 多序列分组柱状图：每期各序列并排，正负分列 0 轴上下，颜色按序列区分 */
export function GroupedBarChart({
  series,
  height = 240,
  format,
}: {
  series: SeriesDef[];
  height?: number;
  format: (value: number) => string;
}) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const labels = series[0]?.data.map((d) => d.label) ?? [];
  const maxAbs = Math.max(...series.flatMap((s) => s.data.map((d) => Math.abs(d.value ?? 0))), 1);
  const tickIndexes = [0, Math.floor(labels.length / 4), Math.floor(labels.length / 2), Math.floor((labels.length * 3) / 4), labels.length - 1]
    .filter((v, i, arr) => v >= 0 && v < labels.length && arr.indexOf(v) === i);

  return (
    <div>
      <div className="relative" style={{ height }}>
        <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
        <div className="absolute inset-0 flex items-stretch gap-px">
          {labels.map((label, i) => (
            <div
              key={`${label}-${i}`}
              className="group relative flex flex-1 flex-col"
              onMouseEnter={() => setHoverIndex(i)}
              onMouseLeave={() => setHoverIndex(null)}
            >
              {hoverIndex === i ? (
                <div className="pointer-events-none absolute inset-0 bg-accent/5" />
              ) : null}
              <div className="relative flex flex-1 items-end justify-center gap-0.5">
                {series.map((s) => {
                  const v = s.data[i]?.value;
                  if (v === null || v === undefined || v < 0) return null;
                  const h = Math.min(100, (Math.abs(v) / maxAbs) * 100);
                  return (
                    <div
                      key={s.name}
                      className="w-full max-w-[10px] rounded-t-[2px] transition-opacity"
                      style={{ height: `max(${h}%, 1px)`, backgroundColor: s.color, opacity: 0.85 }}
                    />
                  );
                })}
              </div>
              <div className="relative flex flex-1 items-start justify-center gap-0.5">
                {series.map((s) => {
                  const v = s.data[i]?.value;
                  if (v === null || v === undefined || v >= 0) return null;
                  const h = Math.min(100, (Math.abs(v) / maxAbs) * 100);
                  return (
                    <div
                      key={s.name}
                      className="w-full max-w-[10px] rounded-b-[2px] transition-opacity"
                      style={{ height: `max(${h}%, 1px)`, backgroundColor: s.color, opacity: 0.85 }}
                    />
                  );
                })}
              </div>
              {hoverIndex === i ? (
                <div className="pointer-events-none absolute left-1/2 top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded border border-line bg-ink-800/95 px-2 py-1 text-[10px] tabular shadow-lg shadow-black/40">
                  <span className="text-muted">{series[0]?.data[i]?.title ?? label}</span>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-muted tabular">
        {tickIndexes.map((idx) => (
          <span key={idx}>{labels[idx]}</span>
        ))}
      </div>
    </div>
  );
}

export function LineChart({
  data,
  height = 150,
  format,
  stroke = "var(--color-accent)",
}: {
  data: LineDatum[];
  height?: number;
  format: (value: number) => string;
  stroke?: string;
}) {
  const gradientId = useId().replace(/[:]/g, "");
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const valid = data.filter((d): d is { label: string; value: number } => d.value !== null);

  if (valid.length < 2) {
    return <div className="py-8 text-center text-xs text-muted">数据不足以绘制走势</div>;
  }

  const values = valid.map((d) => d.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const pad = (rawMax - rawMin || Math.abs(rawMax) || 1) * 0.12;
  const min = rawMin - pad;
  const max = rawMax + pad;
  const W = 600;
  const H = 160;
  const x = (i: number) => (i / (valid.length - 1)) * W;
  const y = (v: number) => H - ((v - min) / (max - min)) * H;

  const line = valid.map((d, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;
  const zeroY = min < 0 && max > 0 ? y(0) : null;

  const hovered = hoverIndex !== null ? valid[hoverIndex] : null;
  const hoverLeft = hoverIndex !== null ? (hoverIndex / (valid.length - 1)) * 100 : 0;
  const hoverTop = hovered ? (y(hovered.value) / H) * 100 : 0;
  const bubbleLeft = Math.min(88, Math.max(12, hoverLeft));

  return (
    <div>
      <div className="relative flex gap-2">
        <div className="relative flex-1" style={{ height }}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className="h-full w-full"
            style={{ height }}
          >
            <defs>
              <linearGradient id={`grad-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
                <stop offset="100%" stopColor={stroke} stopOpacity="0" />
              </linearGradient>
            </defs>
            {zeroY !== null ? (
              <line x1="0" y1={zeroY} x2={W} y2={zeroY} stroke="#2a3b52" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
            ) : null}
            <path d={area} fill={`url(#grad-${gradientId})`} />
            <path d={line} fill="none" stroke={stroke} strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>

          {/* 悬停十字线与数值提示 */}
          {hovered ? (
            <>
              <div
                className="pointer-events-none absolute inset-y-0 w-px bg-accent/40"
                style={{ left: `${hoverLeft}%` }}
              />
              <div
                className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-accent bg-ink-800"
                style={{ left: `${hoverLeft}%`, top: `${hoverTop}%` }}
              />
              <div
                className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded border border-line bg-ink-800/95 px-2 py-1 text-[10px] tabular shadow-lg shadow-black/40"
                style={{
                  left: `${bubbleLeft}%`,
                  top: hoverTop < 18 ? `calc(${hoverTop}% + 10px)` : `calc(${hoverTop}% - 30px)`,
                }}
              >
                <span className="text-muted">{hovered.label}</span>
                <span className={`ml-1.5 ${hovered.value >= 0 ? "text-up" : "text-down"}`}>
                  {format(hovered.value)}
                </span>
              </div>
            </>
          ) : null}

          <div
            className="absolute inset-0 cursor-crosshair"
            onMouseMove={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return;
              const ratio = (event.clientX - rect.left) / rect.width;
              const index = Math.round(Math.min(1, Math.max(0, ratio)) * (valid.length - 1));
              setHoverIndex(index);
            }}
            onMouseLeave={() => setHoverIndex(null)}
          />
        </div>
        <div className="flex w-16 flex-col justify-between text-right text-[10px] text-muted tabular">
          <span>{format(rawMax)}</span>
          <span>{format(rawMin)}</span>
        </div>
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted tabular">
        <span>{valid[0].label}</span>
        <span>{valid.at(-1)?.label}</span>
      </div>
    </div>
  );
}
