import { RefreshCw } from "lucide-react";
import { friendlyTime, money, relative } from "../format.js";
import { Badge, Button, Skeleton } from "./ui.jsx";

const QUOTA_STATUS = {
  waiting: { label: "等待采样", variant: "muted" },
  ready: { label: "已估算", variant: "info" },
  preview: { label: "预览", variant: "warning" },
  applied: { label: "已同步", variant: "success" },
  unchanged: { label: "无需调整", variant: "secondary" },
  blocked: { label: "未调整", variant: "destructive" },
  error: { label: "重算失败", variant: "destructive" },
};

export function QuotaEstimatePanel({ quota, now, showError = false }) {
  const data = quota || { status: "waiting" };
  const proportional = data.mode === "proportional";
  const shares = Array.isArray(data.proportionalShares) ? data.proportionalShares : [];
  const minimum = data.proportionalMinLimitUsd ?? (shares.length ? Math.min(...shares.map((share) => share.recommendedLimitUsd)) : null);
  const maximum = data.proportionalMaxLimitUsd ?? (shares.length ? Math.max(...shares.map((share) => share.recommendedLimitUsd)) : null);
  const badge = QUOTA_STATUS[data.status] || QUOTA_STATUS.waiting;

  return (
    <section className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h4 className="text-xs font-semibold text-[var(--ink)]">周额度均分估算</h4>
          {proportional && <Badge variant="outline">按比例</Badge>}
        </div>
        <div className="flex items-center gap-2">
          {data.checkedAt && <span className="text-[11px] text-[var(--ink-3)]">{relative(data.checkedAt, now)}更新</span>}
          <Badge variant={badge.variant}>{badge.label}</Badge>
        </div>
      </div>

      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-semibold tracking-tight tabular-nums text-[var(--ink)]">
          {proportional
            ? (minimum === null ? money(null) : minimum === maximum ? money(minimum) : `${money(minimum)} ~ ${money(maximum)}`)
            : money(data.recommendedWeeklyLimitUsd)}
        </span>
        <span className="text-xs text-[var(--ink-3)]">
          {proportional ? "按比例建议每人每周" : "建议每人每周上限"}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-2.5 border-t border-[var(--border)] pt-2.5 text-xs">
        <div>
          <dt className="text-[var(--ink-3)]">当前每人上限</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">{money(data.currentWeeklyLimitUsd)}</dd>
        </div>
        <div>
          <dt className="text-[var(--ink-3)]">有效订阅用户</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">{data.subscriberCount ?? "--"} 人</dd>
        </div>
        <div>
          <dt className="text-[var(--ink-3)]">账号预估总额度</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">{money(data.estimatedTotalUsd)}</dd>
        </div>
        <div>
          <dt className="text-[var(--ink-3)]">可分配预算</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">
            {money(data.distributableTotalUsd)}
            {typeof data.reservePercent === "number" ? ` (预留 ${data.reservePercent}%)` : ""}
          </dd>
        </div>
      </dl>

      <p className="text-xs text-[var(--ink-3)]">{data.note || "按本周期使用率和费用估算，额度可能动态变化。"}</p>
      {showError && data.lastError && <p className="text-xs text-[var(--bad)] font-mono break-all">{data.lastError}</p>}

      {showError && proportional && shares.length > 0 && (
        <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3">
          {shares.map((share) => (
            <li key={share.userId} className="flex items-center justify-between gap-2 py-2 text-xs">
              <div>
                <span className="font-medium text-[var(--ink)]">用户 #{share.userId}</span>
                <span className="ml-2 text-[var(--ink-3)]">权重 {share.weight} · 已用 {money(share.usedUsd)}</span>
              </div>
              <span className="font-semibold tabular-nums text-[var(--ink)]">{money(share.recommendedLimitUsd)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function SubscriberListPanel({ data, loading = false, error = "", onRefresh, refreshDisabled = false }) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-[var(--ink)]">
          订阅用户
          {data && (
            <span className="ml-2 font-normal text-[var(--ink-3)]">
              {data.total} 位 · {data.groups?.length ?? data.groupCount ?? 0} 个分组
            </span>
          )}
        </div>
        {onRefresh && (
          <Button variant="ghost" size="iconSm" onClick={onRefresh} disabled={refreshDisabled || loading} aria-label="刷新订阅用户">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </Button>
        )}
      </div>

      {loading && !data && <Skeleton lines={3} />}
      {error && <p className="text-xs text-[var(--bad)]">{error}</p>}
      {data && !data.subscribers?.length && <p className="text-xs text-[var(--ink-3)]">暂无有效订阅用户。</p>}
      {data && data.subscribers?.length > 0 && (
        <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          {data.subscribers.map((subscriber, index) => {
            const usage = Object.entries(subscriber.usage || {});
            const identity = subscriber.identity;
            return (
              <li key={`${subscriber.groupId || "g"}-${index}`} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <div className="font-medium text-[var(--ink)] truncate" title="已脱敏">
                    {identity ? (
                      <>
                        {identity.prefix}
                        {identity.leading}
                        {identity.obscured && <span className="text-[var(--ink-3)] tracking-widest">••••</span>}
                        {identity.trailing}
                        {identity.suffix}
                      </>
                    ) : "--"}
                  </div>
                  <div className="text-[11px] text-[var(--ink-3)] truncate">
                    {subscriber.groupName || (subscriber.groupId ? `分组 #${subscriber.groupId}` : "订阅分组")}
                    {" · "}
                    {subscriber.expiresAt ? `${friendlyTime(subscriber.expiresAt)} 到期` : "长期"}
                  </div>
                </div>
                <div className="shrink-0 text-right font-medium tabular-nums text-[var(--ink-2)]">
                  {usage.length
                    ? usage.map(([win, metric]) => `${{ daily: "日", weekly: "周", monthly: "月" }[win] || win} ${Number.isFinite(metric.percentage) ? `${metric.percentage.toFixed(0)}%` : "--"}`).join(" · ")
                    : "--"}
                </div>
              </li>
            );
          })}
          {data.truncated && (
            <li className="px-3 py-2 text-[11px] text-[var(--ink-3)]">仅展示前 {data.subscribers.length} 位用户</li>
          )}
        </ul>
      )}
    </section>
  );
}
