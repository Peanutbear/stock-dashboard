import type { ReactNode } from "react";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-line bg-ink-800/70 backdrop-blur-sm ${className}`}>{children}</div>
  );
}

export function SectionTitle({
  title,
  desc,
  right,
}: {
  title: string;
  desc?: string;
  right?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <h2 className="text-[15px] font-semibold text-white">{title}</h2>
        {desc ? <p className="mt-1 text-xs text-muted">{desc}</p> : null}
      </div>
      {right}
    </div>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "default" | "up" | "down" | "accent";
}) {
  const toneClass =
    tone === "up" ? "text-up" : tone === "down" ? "text-down" : tone === "accent" ? "text-accent" : "text-white";
  return (
    <div className="rounded-lg border border-line/70 bg-ink-900/60 px-3 py-2.5">
      <div className="text-[11px] text-muted">{label}</div>
      <div className={`mt-1 text-lg font-semibold tabular ${toneClass}`}>{value}</div>
      {sub ? <div className="mt-0.5 text-[11px] text-muted tabular">{sub}</div> : null}
    </div>
  );
}

export function Loading({ label = "加载中…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-sm text-muted">
      <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      {label}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-lg border border-up/30 bg-up/5 px-4 py-3 text-sm text-up/90">
      <div className="font-medium">数据获取失败</div>
      <div className="mt-1 text-xs leading-relaxed text-up/80">{message}</div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-2 rounded border border-up/40 px-2.5 py-1 text-xs text-up hover:bg-up/10"
        >
          重试
        </button>
      ) : null}
    </div>
  );
}

export function Empty({ message }: { message: string }) {
  return <div className="py-10 text-center text-sm text-muted">{message}</div>;
}

export function Badge({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "accent" | "up" | "down";
}) {
  const map = {
    default: "border-line bg-ink-900 text-muted",
    accent: "border-accent/40 bg-accent/10 text-accent",
    up: "border-up/40 bg-up/10 text-up",
    down: "border-down/40 bg-down/10 text-down",
  } as const;
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] ${map[tone]}`}>
      {children}
    </span>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-ink-900/80 p-0.5">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
            value === opt.value ? "bg-accent/20 text-accent" : "text-muted hover:text-slate-200"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
