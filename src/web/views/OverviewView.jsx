import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, ArrowUpRight, CheckCircle2, Clock, RefreshCw, Search, ShieldAlert } from "lucide-react";
import { api } from "../api.js";
import {
  clock,
  countdownParts,
  friendlyTime,
  money,
  percent,
  relative,
  seconds as formatSeconds,
  toDate,
  windowLabel,
  windowShort,
} from "../format.js";
import { accountState, describeEvent, overallSentence, primarySnapshot, resetsWithin } from "../status.js";
import { cn } from "../lib/cn.js";
import { QuotaEstimatePanel, SubscriberListPanel } from "../components/QuotaPanels.jsx";
import { UsageChart } from "../components/UsageChart.jsx";
import {
  AccountAvatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  Drawer,
  EmptyState,
  Input,
  ProgressBar,
  Segmented,
  StatusDot,
} from "../components/ui.jsx";
import { EventRow } from "./RecordsView.jsx";

function useTicker(interval = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return now;
}

const pad = (value) => String(value).padStart(2, "0");

function CountdownText({ resetAt, muted = false }) {
  const now = useTicker(1000);
  const parts = countdownParts(resetAt, now);
  if (!parts) return <span className="tabular-nums text-[var(--ink-3)]">--</span>;
  if (parts.total === 0) return <span className="tabular-nums font-medium text-[var(--accent)]">即将重置</span>;

  return (
    <span className={cn("tabular-nums font-semibold tracking-tight", muted ? "text-[var(--ink-3)]" : "text-[var(--ink)]")}>
      {parts.days > 0 && <>{parts.days}<span className="mx-0.5 text-[11px] font-normal text-[var(--ink-3)]">天</span></>}
      {parts.days > 0 ? pad(parts.hours) : parts.hours}
      <span className="mx-0.5 text-[11px] font-normal text-[var(--ink-3)]">时</span>
      {pad(parts.minutes)}
      <span className="mx-0.5 text-[11px] font-normal text-[var(--ink-3)]">分</span>
      {!parts.days && (
        <span className="text-[var(--ink-2)]">
          {pad(parts.seconds)}<span className="ml-0.5 text-[11px] font-normal text-[var(--ink-3)]">秒</span>
        </span>
      )}
    </span>
  );
}

const STATE_BADGE_VARIANT = {
  ok: "success",
  warn: "warning",
  bad: "destructive",
  accent: "info",
  muted: "secondary",
};

function windowTone(snapshot, alertThreshold) {
  if (!snapshot) return "muted";
  const used = Number(snapshot.usedPercent) || 0;
  if (snapshot.limitReached || snapshot.allowed === false || used >= 95) return "bad";
  if (used >= (Number(alertThreshold) > 0 ? Number(alertThreshold) : 80)) return "warn";
  return "ok";
}

function shareChipText(quota) {
  if (!quota) return null;
  if (quota.mode === "proportional" && quota.proportionalMinLimitUsd !== null && quota.proportionalMaxLimitUsd !== null) {
    return quota.proportionalMinLimitUsd === quota.proportionalMaxLimitUsd
      ? `均分 ${money(quota.proportionalMinLimitUsd)}/周`
      : `配额 ${money(quota.proportionalMinLimitUsd)}~${money(quota.proportionalMaxLimitUsd)}`;
  }
  if (quota.recommendedWeeklyLimitUsd !== null && quota.recommendedWeeklyLimitUsd !== undefined) {
    return `均分 ${money(quota.recommendedWeeklyLimitUsd)}/周`;
  }
  return null;
}

function AccountCard({ monitor, state, events, now, onOpen, index }) {
  const { latest, windows } = primarySnapshot(monitor);
  const windowKeys = useMemo(() => {
    const keys = [...windows];
    for (const k of Object.keys(latest)) {
      if (!keys.includes(k)) keys.push(k);
    }
    return keys.length ? keys : ["7d"];
  }, [windows, latest]);

  const recentCount = resetsWithin(events, monitor.id, now);
  const runtime = monitor.runtime || {};
  const conc = monitor.concurrency;
  const concFull = conc && Number(conc.max) > 0 && Number(conc.current) >= Number(conc.max);
  const alertThreshold = Number(monitor.usageAlertPercent) > 0 ? Number(monitor.usageAlertPercent) : 80;
  const showBanner = ["error", "pending", "resetting"].includes(state.kind)
    || (state.kind === "warn" && Boolean(state.event));
  const shareText = shareChipText(monitor.quotaSharing);

  return (
    <Card
      interactive
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
      className={cn(
        "group flex flex-col justify-between cursor-pointer anim-rise focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
        state.kind === "error" && "border-[var(--bad)]/40",
        state.kind === "pending" && "border-[var(--warn)]/40",
      )}
      style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
    >
      <div>
        <CardHeader className="pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <AccountAvatar icon={monitor.icon} name={monitor.name} size="md" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate text-sm font-semibold text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors">
                  {monitor.name}
                </h3>
                {monitor.dryRun && <Badge variant="outline" className="text-[10px] px-1.5">预览</Badge>}
              </div>
              <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--ink-3)]">
                #{monitor.sourceAccountId || "--"}
              </p>
            </div>
          </div>

          <Badge variant={STATE_BADGE_VARIANT[state.tone] || "secondary"} className="shrink-0">
            <StatusDot tone={state.tone} pulse={["pending", "resetting"].includes(state.kind)} />
            {state.badge}
          </Badge>
        </CardHeader>

        <CardContent className="space-y-2.5">
          {windowKeys.map((selector) => {
            const snap = latest[selector];
            const used = snap ? Number(snap.usedPercent) : null;
            const remaining = used !== null && Number.isFinite(used) ? Math.max(0, Math.round((100 - used) * 10) / 10) : null;
            const tone = windowTone(snap, alertThreshold);
            const barTone = tone === "bad" ? "bad" : tone === "warn" ? "warn" : "ok";

            return (
              <div
                key={selector}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/45 px-3 py-2.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center rounded bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--ink-2)] border border-[var(--border)]">
                      {windowShort(selector)}
                    </span>
                    <span className="text-[var(--ink-3)]">{windowLabel(selector)}</span>
                  </div>
                  <div className="flex items-baseline gap-2 tabular-nums">
                    {snap ? (
                      <>
                        <span className={cn(
                          "text-sm font-semibold",
                          tone === "bad" ? "text-[var(--bad)]" : tone === "warn" ? "text-[var(--warn)]" : "text-[var(--ink)]",
                        )}>
                          {percent(used)}
                        </span>
                        <span className="text-[11px] text-[var(--ink-3)]">余 {percent(remaining)}</span>
                      </>
                    ) : (
                      <span className="text-xs text-[var(--ink-3)]">尚未读取</span>
                    )}
                  </div>
                </div>

                <ProgressBar value={used ?? 0} tone={barTone} className="my-2" />

                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 text-[var(--ink-3)]">
                    <Clock size={11} className="shrink-0" />
                    <CountdownText
                      resetAt={snap?.resetAt}
                      muted={["pending", "resetting", "error", "paused"].includes(state.kind)}
                    />
                  </div>
                  <span className="tabular-nums text-[var(--ink-3)]">
                    {snap?.resetAt ? friendlyTime(snap.resetAt, now) : "等待周期"}
                  </span>
                </div>
              </div>
            );
          })}

          {showBanner && (
            <div
              className={cn(
                "rounded-lg border px-2.5 py-2 text-xs",
                state.tone === "bad"
                  ? "border-[var(--bad)]/25 bg-[var(--bad-soft)] text-[var(--bad)]"
                  : "border-[var(--warn)]/25 bg-[var(--warn-soft)] text-[var(--warn)]",
              )}
            >
              <div className="font-medium">{state.title}</div>
              {state.detail && <div className="mt-0.5 truncate font-mono text-[11px] opacity-90">{state.detail}</div>}
            </div>
          )}
        </CardContent>
      </div>

      <CardFooter className="flex-wrap gap-y-1.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className={cn(
              "inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-muted)]/60 px-1.5 py-0.5 text-[11px] tabular-nums",
              concFull ? "text-[var(--warn)] font-medium" : "text-[var(--ink-2)]",
            )}
          >
            并发 {conc ? `${conc.current}/${conc.max}` : "--"}
          </span>
          <span className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-muted)]/60 px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--ink-2)]">
            7日 {recentCount}次
          </span>
          {shareText && (
            <span className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-muted)]/60 px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--ink-2)]">
              {shareText}
            </span>
          )}
        </div>

        <span className="tabular-nums text-[11px] text-[var(--ink-3)]">
          {runtime.running ? "检查中…" : runtime.lastPollAt ? `${relative(runtime.lastPollAt, now)}` : "未检查"}
        </span>
      </CardFooter>
    </Card>
  );
}

function PublicSubscribersBlock({ monitorId }) {
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  useEffect(() => {
    let active = true;
    setState({ loading: true, data: null, error: "" });
    api.publicSubscribers(monitorId)
      .then((data) => active && setState({ loading: false, data, error: "" }))
      .catch((error) => active && setState({ loading: false, data: null, error: error.message }));
    return () => { active = false; };
  }, [monitorId]);

  return <SubscriberListPanel data={state.data} loading={state.loading} error={state.error} />;
}

function AccountDrawer({ monitor, adminMonitor, events, now, onClose, onOpenEvent }) {
  const close = useCallback(() => onClose(), [onClose]);
  if (!monitor) return null;

  const state = accountState(monitor, events, now, adminMonitor);
  const { latest, windows } = primarySnapshot(monitor);
  const runtime = monitor.runtime || {};
  const pending = Object.entries(monitor.candidates || {}).filter(([, value]) => value);
  const accountEvents = (events || [])
    .filter((event) => event.monitorId === monitor.id && !describeEvent(event).noise)
    .slice(0, 5);

  return (
    <Drawer
      open
      onClose={close}
      title={monitor.name}
      subtitle={`源账号 #${monitor.sourceAccountId || "--"}${monitor.dryRun ? " · 预览模式（不执行写操作）" : ""}`}
      headerExtra={
        <Badge variant={STATE_BADGE_VARIANT[state.tone] || "secondary"}>
          <StatusDot tone={state.tone} pulse={["pending", "resetting"].includes(state.kind)} />
          {state.badge}
        </Badge>
      }
      width="md"
    >
      <div className="space-y-5">
        {(state.hint || state.detail) && (
          <div
            className={cn(
              "rounded-xl border px-3.5 py-3 text-xs",
              state.tone === "bad"
                ? "border-[var(--bad)]/30 bg-[var(--bad-soft)] text-[var(--bad)]"
                : state.tone === "warn"
                  ? "border-[var(--warn)]/30 bg-[var(--warn-soft)] text-[var(--warn)]"
                  : "border-[var(--border)] bg-[var(--surface-muted)]/50 text-[var(--ink-2)]",
            )}
          >
            <div className="font-semibold">{state.title}</div>
            {state.hint && <p className="mt-1 opacity-90">{state.hint}</p>}
            {state.detail && <p className="mt-1.5 font-mono text-[11px] break-all">{state.detail}</p>}
          </div>
        )}

        <UsageChart
          snapshots={monitor.snapshots || []}
          windows={windows}
          alertThreshold={monitor.usageAlertPercent}
        />

        <section className="space-y-2">
          <h4 className="text-xs font-semibold text-[var(--ink)]">窗口额度详情</h4>
          <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            {windows.map((selector) => {
              const snap = latest[selector];
              const tone = windowTone(snap, monitor.usageAlertPercent);
              return (
                <div key={selector} className="space-y-1.5 px-3.5 py-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[var(--ink)]">
                      {windowLabel(selector)}窗口
                      {snap?.allowed === false && <Badge variant="destructive" className="ml-2">上游受限</Badge>}
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--ink)]">
                      {snap ? `已用 ${percent(snap.usedPercent)}` : "尚未读取"}
                    </span>
                  </div>
                  {snap && <ProgressBar value={snap.usedPercent} tone={tone === "muted" ? "muted" : tone} />}
                  <div className="flex items-center justify-between text-[11px] text-[var(--ink-3)]">
                    <CountdownText resetAt={snap?.resetAt} />
                    <span>{snap?.resetAt ? `${friendlyTime(snap.resetAt, now)} 重置` : "--"}</span>
                  </div>
                </div>
              );
            })}
            {pending.map(([selector, candidate]) => (
              <div key={`pending-${selector}`} className="flex items-center justify-between px-3.5 py-2.5 text-xs text-[var(--warn)]">
                <span>正在确认 {windowLabel(selector)} 重置</span>
                <span className="tabular-nums">
                  {candidate.confirmations} 次 · {relative(candidate.firstConfirmedAt, now)}发现
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <h4 className="text-xs font-semibold text-[var(--ink)]">运行与调度</h4>
          <dl className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border)] p-3.5 text-xs">
            <div>
              <dt className="text-[var(--ink-3)]">上次检查</dt>
              <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">
                {runtime.running ? "正在检查…" : runtime.lastPollAt ? `${friendlyTime(runtime.lastPollAt, now)} (${relative(runtime.lastPollAt, now)})` : "--"}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--ink-3)]">下次检查</dt>
              <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">
                {runtime.nextPollAt
                  ? toDate(runtime.nextPollAt).getTime() <= now ? "马上" : `${clock(runtime.nextPollAt)} (${relative(runtime.nextPollAt, now)})`
                  : "--"}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--ink-3)]">当前并发</dt>
              <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">
                {monitor.concurrency ? `${monitor.concurrency.current} / ${monitor.concurrency.max}` : "--"}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--ink-3)]">轮询周期</dt>
              <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">
                {formatSeconds(monitor.pollIntervalSeconds)} · 近 7 天重置 {resetsWithin(events, monitor.id, now)} 次
              </dd>
            </div>
          </dl>
        </section>

        {monitor.quotaSharing && <QuotaEstimatePanel quota={monitor.quotaSharing} now={now} />}
        {monitor.publicSubscriberPreviewEnabled !== false && monitor.subscriptionGroupMode !== "none" && (
          <PublicSubscribersBlock monitorId={monitor.id} />
        )}

        {accountEvents.length > 0 && (
          <section className="space-y-2">
            <h4 className="text-xs font-semibold text-[var(--ink)]">该账号近期重置</h4>
            <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              {accountEvents.map((event) => (
                <EventRow key={event.id} event={event} onOpen={onOpenEvent} now={now} showDay />
              ))}
            </ul>
          </section>
        )}
      </div>
    </Drawer>
  );
}

export function OverviewView({ data, adminData, now, onOpenEvent, onShowRecords, onAdmin }) {
  const [openId, setOpenId] = useState(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");

  const adminById = useMemo(
    () => Object.fromEntries((adminData?.monitors || []).map((monitor) => [monitor.id, monitor])),
    [adminData],
  );

  const enriched = useMemo(() => (data.monitors || []).map((monitor) => ({
    monitor,
    state: accountState(monitor, data.events, now, adminById[monitor.id]),
  })), [data.monitors, data.events, now, adminById]);

  const overall = overallSentence(enriched.map((item) => item.state));
  const okCount = enriched.filter((item) => item.state.kind === "normal" || item.state.kind === "reset").length;
  const issueCount = enriched.filter((item) => ["error", "warn"].includes(item.state.kind)).length;
  const totalResets7d = useMemo(
    () => (data.monitors || []).reduce((sum, m) => sum + resetsWithin(data.events, m.id, now), 0),
    [data.monitors, data.events, now],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched.filter(({ monitor, state }) => {
      if (filter === "ok" && !["normal", "reset"].includes(state.kind)) return false;
      if (filter === "attention" && !["error", "warn", "pending", "resetting"].includes(state.kind)) return false;
      if (!q) return true;
      return String(monitor.name || "").toLowerCase().includes(q)
        || String(monitor.sourceAccountId || "").toLowerCase().includes(q);
    });
  }, [enriched, filter, query]);

  const recentEvents = useMemo(
    () => (data.events || []).filter((event) => !describeEvent(event).noise).slice(0, 5),
    [data.events],
  );

  const opened = useMemo(
    () => (data.monitors || []).find((monitor) => monitor.id === openId) || null,
    [data.monitors, openId],
  );

  return (
    <div className="space-y-6 anim-rise">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs text-[var(--ink-3)]">
            <StatusDot tone={overall.tone} />
            <span>
              {new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "long", day: "numeric", weekday: "short" }).format(now)}
              {" · "}北京时间 {clock(now)}
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--ink)]">{overall.text}</h1>
        </div>

        {(data.monitors || []).length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {(data.monitors || []).length > 1 && (
              <>
                <div className="relative w-44 sm:w-52">
                  <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-3)]" />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜索账号或 ID…"
                    className="h-8 pl-8 text-xs"
                  />
                </div>
                <Segmented
                  size="sm"
                  label="状态筛选"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: "all", label: `全部 (${enriched.length})` },
                    { value: "ok", label: `正常 (${okCount})` },
                    { value: "attention", label: `需关注 (${enriched.length - okCount})` },
                  ]}
                />
              </>
            )}
          </div>
        )}
      </header>

      {(data.monitors || []).length > 0 && (
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card className="p-3.5">
            <div className="flex items-center justify-between text-xs text-[var(--ink-3)]">
              <span>监控账号</span>
              <Activity size={14} />
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--ink)]">{enriched.length}</div>
          </Card>
          <Card className="p-3.5">
            <div className="flex items-center justify-between text-xs text-[var(--ink-3)]">
              <span>状态正常</span>
              <CheckCircle2 size={14} className="text-[var(--ok)]" />
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--ink)]">{okCount}</div>
          </Card>
          <Card className="p-3.5">
            <div className="flex items-center justify-between text-xs text-[var(--ink-3)]">
              <span>预警或异常</span>
              <AlertTriangle size={14} className={issueCount > 0 ? "text-[var(--warn)]" : "text-[var(--ink-3)]"} />
            </div>
            <div className={cn("mt-1.5 text-2xl font-semibold tabular-nums", issueCount > 0 ? "text-[var(--warn)]" : "text-[var(--ink)]")}>
              {issueCount}
            </div>
          </Card>
          <Card className="p-3.5">
            <div className="flex items-center justify-between text-xs text-[var(--ink-3)]">
              <span>近 7 天重置</span>
              <RefreshCw size={14} className="text-[var(--accent)]" />
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--ink)]">{totalResets7d}</div>
          </Card>
        </section>
      )}

      {!data.monitors?.length ? (
        <EmptyState
          icon={ShieldAlert}
          title="还没有正在监控的账号"
          hint="登录后先在站点管理中添加后端站点，再创建一个 Codex OAuth 监控任务。"
          action={
            <Button variant="primary" onClick={onAdmin}>
              前往管理后台
            </Button>
          }
        />
      ) : !filtered.length ? (
        <EmptyState
          icon={Search}
          title="没有匹配的监控账号"
          hint="尝试清空搜索关键词或切换筛选条件。"
          action={<Button variant="outline" onClick={() => { setQuery(""); setFilter("all"); }}>重置筛选</Button>}
        />
      ) : (
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map(({ monitor, state }, index) => (
            <AccountCard
              key={monitor.id}
              index={index}
              monitor={monitor}
              state={state}
              events={data.events}
              now={now}
              onOpen={() => setOpenId(monitor.id)}
            />
          ))}
        </section>
      )}

      {recentEvents.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold tracking-wide text-[var(--ink-3)]">最近重置记录</h2>
            <button
              type="button"
              onClick={onShowRecords}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
            >
              全部记录
              <ArrowUpRight size={13} />
            </button>
          </div>
          <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
            {recentEvents.map((event) => (
              <EventRow key={event.id} event={event} onOpen={onOpenEvent} now={now} showDay />
            ))}
          </ul>
        </section>
      )}

      <AccountDrawer
        monitor={opened}
        adminMonitor={opened && adminById[opened.id]}
        events={data.events}
        now={now}
        onClose={() => setOpenId(null)}
        onOpenEvent={onOpenEvent}
      />
    </div>
  );
}
