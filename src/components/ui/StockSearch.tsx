"use client";

import { useEffect, useRef, useState } from "react";
import type { ApiResult, TickerItem } from "@/lib/types";

export function StockSearch({
  value,
  onSelect,
  assetType,
  placeholder = "输入代码或名称，如 600519 / 沪深300",
}: {
  value: string;
  onSelect: (item: TickerItem) => void;
  assetType?: "a-share" | "fund-etf";
  placeholder?: string;
}) {
  const [text, setText] = useState(value);
  const [items, setItems] = useState<TickerItem[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const skipRef = useRef(false);

  useEffect(() => {
    if (skipRef.current) {
      skipRef.current = false;
      return;
    }
    setText(value);
  }, [value]);

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    const q = text.trim();
    if (!q || !open) {
      setItems([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const url = `/api/tickers/search?q=${encodeURIComponent(q)}&limit=8${assetType ? `&type=${assetType}` : ""}`;
        const res = await fetch(url, { signal: controller.signal });
        const json = (await res.json()) as ApiResult<{ items: TickerItem[] }>;
        if (json.ok) setItems(json.data.items);
        else setItems([]);
      } catch {
        /* 搜索失败不阻塞输入 */
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [text, open, assetType]);

  function pick(item: TickerItem) {
    skipRef.current = true;
    setText(`${item.name} ${item.ticker}`);
    setOpen(false);
    onSelect(item);
  }

  async function onEnter() {
    const q = text.trim();
    if (!q) return;
    if (/^\d{6}\.(SH|SZ|BJ)$/i.test(q)) {
      pick({ thscode: q.toUpperCase(), ticker: q.slice(0, 6), name: q.toUpperCase(), assetType: assetType ?? "a-share" });
      return;
    }
    if (items.length > 0) {
      pick(items[0]);
      return;
    }
    try {
      const res = await fetch(`/api/tickers/search?q=${encodeURIComponent(q)}&limit=1${assetType ? `&type=${assetType}` : ""}`);
      const json = (await res.json()) as ApiResult<{ items: TickerItem[] }>;
      if (json.ok && json.data.items[0]) pick(json.data.items[0]);
    } catch {
      /* ignore */
    }
  }

  return (
    <div ref={boxRef} className="relative w-full">
      <div className="flex items-center gap-2 rounded-lg border border-line bg-ink-900 px-3 py-2 focus-within:border-accent/60">
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void onEnter();
            }
          }}
          placeholder={placeholder}
          className="w-full bg-transparent text-sm text-white outline-none placeholder:text-muted/70"
        />
        {loading ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" /> : null}
        {text ? (
          <button
            type="button"
            onClick={() => {
              setText("");
              setItems([]);
              onSelect({ thscode: "", ticker: "", name: "", assetType: "" });
            }}
            className="text-muted hover:text-white"
            aria-label="清空"
          >
            ×
          </button>
        ) : null}
      </div>

      {open && items.length > 0 ? (
        <div className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-line bg-ink-800 shadow-xl shadow-black/40">
          {items.map((item) => (
            <button
              key={item.thscode}
              type="button"
              onClick={() => pick(item)}
              className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-ink-700"
            >
              <span className="truncate text-slate-100">{item.name}</span>
              <span className="shrink-0 text-xs text-muted tabular">{item.thscode}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
