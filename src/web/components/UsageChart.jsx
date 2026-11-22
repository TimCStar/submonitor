import { useMemo, useState } from "react";
import { clock, dateTime, percent, windowLabel } from "../format.js";
import { cn } from "../lib/cn.js";

export function UsageChart({ snapshots = [], windows = [], alertThreshold = 0 }) {
  const selectors = useMemo(() => {
    const present = [...new Set(snapshots.map((item) => item.selector))];
    const ordered = windows.filter((w) => present.includes(w));
    for (const w of present) {
      if (!ordered.includes(w)) ordered.push(w);
    }
    return ordered;
  }, [snapshots, windows]);

  const [selected, setSelected] = useState(null);
  const activeSelector = selected && selectors.includes(selected) ? selected : selectors[0];
  const [hoverIndex, setHoverIndex] = useState(null);

  const series = useMemo(() => {
    if (!activeSelector) return [];
    return snapshots
      .filter((item) => item.selector === activeSelector)
      .slice(0, 72)
      .reverse();
  }, [snapshots, activeSelector]);

  if (!selectors.length || !series.length) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-muted)]/40 px-4 py-6 text-center text-xs text-[var(--ink-3)]">
        暂无足够的历史快照绘制趋势图
      </div>
    );
  }

  const width = 460;
  const height = 148;
  const padX = 28;
  const padY = 14;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = series.map((item, idx) => {
    const x = series.length === 1 ? padX + innerW / 2 : padX + (idx / (series.length - 1)) * innerW;
    const clamped = Math.max(0, Math.min(100, Number(item.usedPercent) || 0));
    const y = padY + innerH - (clamped / 100) * innerH;
    return { x, y, value: clamped, observedAt: item.observedAt, fetchedAt: item.fetchedAt };
  });

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(" ");
  const areaPath = points.length > 1
    ? `${linePath} L${points.at(-1).x.toFixed(1)},${(padY + innerH).toFixed(1)} L${points[0].x.toFixed(1)},${(padY + innerH).toFixed(1)} Z`
    : "";

  const activePoint = hoverIndex !== null && points[hoverIndex] ? points[hoverIndex] : points.at(-1);
  const thresholdValue = Number(alertThreshold) > 0 && Number(alertThreshold) <= 100 ? Number(alertThreshold) : null;
  const thresholdY = thresholdValue !== null ? padY + innerH - (thresholdValue / 100) * innerH : null;

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-[var(--ink-2)]">使用率趋势</span>
          {activePoint && (
            <span className="text-xs font-semibold tabular-nums text-[var(--ink)]">
              {percent(activePoint.value)}
              <span className="ml-1.5 font-normal text-[var(--ink-3)]">
                {dateTime(activePoint.observedAt || activePoint.fetchedAt)}
              </span>
            </span>
          )}
        </div>
        {selectors.length > 1 && (
          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface)] p-0.5">
            {selectors.map((sel) => (
              <button
                key={sel}
                type="button"
                onClick={() => { setSelected(sel); setHoverIndex(null); }}
                className={cn(
                  "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                  sel === activeSelector
                    ? "bg-[var(--primary)] text-[var(--primary-fg)]"
                    : "text-[var(--ink-3)] hover:text-[var(--ink)]",
                )}
              >
                {windowLabel(sel)}
              </button>
            ))}
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-36 overflow-visible select-none"
        role="img"
        aria-label={`${windowLabel(activeSelector)}使用率趋势图`}
        onMouseLeave={() => setHoverIndex(null)}
      >
        <defs>
          <linearGradient id="submonitor-usage-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 50, 100].map((tick) => {
          const y = padY + innerH - (tick / 100) * innerH;
          return (
            <g key={tick}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="var(--border)"
                strokeDasharray={tick === 0 ? undefined : "3 3"}
              />
              <text
                x={padX - 6}
                y={y + 3}
                textAnchor="end"
                fill="var(--ink-3)"
                fontSize="10"
              >
                {tick}%
              </text>
            </g>
          );
        })}

        {thresholdY !== null && (
          <line
            x1={padX}
            y1={thresholdY}
            x2={width - padX}
            y2={thresholdY}
            stroke="var(--warn)"
            strokeWidth="1"
            strokeDasharray="4 3"
            opacity="0.75"
          />
        )}

        {areaPath && <path d={areaPath} fill="url(#submonitor-usage-fill)" />}
        {points.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {activePoint && (
          <>
            <line
              x1={activePoint.x}
              y1={padY}
              x2={activePoint.x}
              y2={padY + innerH}
              stroke="var(--border-strong)"
              strokeDasharray="2 2"
            />
            <circle
              cx={activePoint.x}
              cy={activePoint.y}
              r="3.5"
              fill="var(--surface)"
              stroke="var(--accent)"
              strokeWidth="2"
            />
          </>
        )}

        {points.map((pt, idx) => (
          <rect
            key={idx}
            x={pt.x - Math.max(4, innerW / Math.max(points.length, 2) / 2)}
            y={padY}
            width={Math.max(8, innerW / Math.max(points.length, 2))}
            height={innerH}
            fill="transparent"
            onMouseEnter={() => setHoverIndex(idx)}
          />
        ))}
      </svg>

      <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums text-[var(--ink-3)]">
        <span>{clock(series[0].observedAt || series[0].fetchedAt)}</span>
        <span>共 {series.length} 个采样点</span>
        <span>{clock(series.at(-1).observedAt || series.at(-1).fetchedAt)}</span>
      </div>
    </div>
  );
}
