import { useMemo, useState } from "react";
import { ArrowRight, ChevronRight, History } from "lucide-react";
import { clock, dateTime, dayKey, dayLabel, friendlyTime, percent, relative, shortDay, windowLabel, windowShort } from "../format.js";
import { accountSlot, describeEvent, eventSummary } from "../status.js";
import { cn } from "../lib/cn.js";
import { Badge, Button, Drawer, EmptyState, Segmented, StatusDot, ToggleRow } from "../components/ui.jsx";

function groupByDay(items, getTime, now) {
  const groups = [];
  for (const item of items) {
    const key = dayKey(getTime(item));
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item);
    else groups.push({ key, label: dayLabel(getTime(item), now), items: [item] });
  }
  return groups;
}

const EVENT_BADGE = {
  ok: "success",
  warn: "warning",
  bad: "destructive",
  busy: "info",
  muted: "secondary",
};

export function EventRow({ event, onOpen, now, showDay = false }) {
  const description = describeEvent(event);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(event)}
        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-hover)]"
      >
        <time
          dateTime={event.confirmedAt}
          className="w-20 shrink-0 text-xs tabular-nums text-[var(--ink-3)]"
        >
          {showDay ? `${shortDay(event.confirmedAt, now)} ` : ""}
          {clock(event.confirmedAt)}
        </time>

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className={cn("account-dot size-2 rounded-xs shrink-0", `slot-${accountSlot(event.monitorId ?? event.monitorName)}`)} />
          <span className="truncate text-sm font-medium text-[var(--ink)]">{event.monitorName || "监控任务"}</span>
          <Badge variant="outline" className="hidden sm:inline-flex font-mono text-[10px] px-1.5">
            {windowShort(event.window)}
          </Badge>
          <span className="hidden md:inline text-xs tabular-nums text-[var(--ink-3)]">
            {percent(event.baseline?.usedPercent)} → {percent(event.resetSnapshot?.usedPercent)}
          </span>
        </div>

        <Badge variant={EVENT_BADGE[description.tone] || "secondary"} className="shrink-0">
          {description.tone !== "ok" && description.tone !== "muted" && <StatusDot tone={description.tone} />}
          {description.text}
        </Badge>
        <ChevronRight size={14} className="shrink-0 text-[var(--ink-3)]" />
      </button>
    </li>
  );
}

const ACTION_TEXT = {
  success: "完成",
  preview: "预览",
  skipped: "已跳过",
  failed: "失败",
  pending: "等待",
  in_progress: "进行中",
};

const ACTION_VARIANT = {
  success: "success",
  preview: "secondary",
  skipped: "secondary",
  failed: "destructive",
  pending: "warning",
  in_progress: "info",
};

function ActionList({ event }) {
  const rows = [];
  if (event.actions?.sourceRecovery) rows.push(["恢复源账号", event.actions.sourceRecovery]);
  for (const [id, action] of Object.entries(event.actions?.targetAccounts || {})) {
    rows.push([`重置目标账号 #${id}`, action]);
  }
  for (const [key, action] of Object.entries(event.actions?.subscriptions || {})) {
    rows.push([`重置订阅 #${key}${action.groupId ? ` · 分组 ${action.groupId}` : ""}`, action]);
  }
  for (const [id, action] of Object.entries(event.actions?.clientKeys || {})) {
    rows.push([`清零 Client Key #${id}`, action]);
  }
  if (!rows.length) return null;

  return (
    <section className="space-y-2.5">
      <h4 className="text-xs font-semibold text-[var(--ink)]">执行动作明细</h4>
      <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        {rows.map(([label, action]) => (
          <li key={label} className="px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[var(--ink)]">{label}</span>
              <Badge variant={ACTION_VARIANT[action.status] || "secondary"}>
                {ACTION_TEXT[action.status] || action.status}
              </Badge>
            </div>
            {(action.error || action.skipReason) && (
              <p className="mt-1 font-mono text-[11px] text-[var(--ink-3)] break-all">
                {action.error || action.skipReason}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EventDrawer({ event, onClose, now }) {
  if (!event) return null;
  const description = describeEvent(event);
  const summary = eventSummary(event);

  return (
    <Drawer
      open
      onClose={onClose}
      title={event.monitorName || "监控任务"}
      subtitle={`${friendlyTime(event.confirmedAt, now)} · ${relative(event.confirmedAt, now)}`}
      headerExtra={
        <Badge variant={EVENT_BADGE[description.tone] || "secondary"}>
          <StatusDot tone={description.tone} />
          {description.text}
        </Badge>
      }
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/40 px-5 py-4">
          <div>
            <div className="text-xs text-[var(--ink-3)]">重置前使用率</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--ink)]">
              {percent(event.baseline?.usedPercent)}
            </div>
          </div>
          <ArrowRight size={18} className="text-[var(--ink-3)]" />
          <div className="text-right">
            <div className="text-xs text-[var(--ink-3)]">新周期使用率</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--ok)]">
              {percent(event.resetSnapshot?.usedPercent)}
            </div>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border)] p-3.5 text-xs">
          <div>
            <dt className="text-[var(--ink-3)]">监控窗口</dt>
            <dd className="mt-0.5 font-medium text-[var(--ink)]">{windowLabel(event.window)}</dd>
          </div>
          <div>
            <dt className="text-[var(--ink-3)]">源账号 ID</dt>
            <dd className="mt-0.5 font-mono font-medium text-[var(--ink)]">#{event.sourceAccountId}</dd>
          </div>
          <div>
            <dt className="text-[var(--ink-3)]">原定重置边界</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">{dateTime(event.baseline?.resetAt)}</dd>
          </div>
          <div>
            <dt className="text-[var(--ink-3)]">新周期重置边界</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">{dateTime(event.resetSnapshot?.resetAt)}</dd>
          </div>
          <div>
            <dt className="text-[var(--ink-3)]">确认时间</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">{dateTime(event.confirmedAt, true)}</dd>
          </div>
          <div>
            <dt className="text-[var(--ink-3)]">动作汇总</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">
              {summary.completed} / {summary.total} 完成
              {summary.failed ? <span className="ml-1 text-[var(--bad)]">({summary.failed} 失败)</span> : null}
            </dd>
          </div>
        </dl>

        <ActionList event={event} />
      </div>
    </Drawer>
  );
}

export function RecordsView({ events, monitors, now, onOpenEvent }) {
  const [showNoise, setShowNoise] = useState(false);
  const [account, setAccount] = useState("all");
  const [limit, setLimit] = useState(25);

  const noiseCount = (events || []).filter((event) => describeEvent(event).noise).length;
  const filtered = useMemo(
    () => (events || []).filter(
      (event) => (showNoise || !describeEvent(event).noise) && (account === "all" || event.monitorId === account),
    ),
    [events, showNoise, account],
  );
  const groups = useMemo(() => groupByDay(filtered.slice(0, limit), (event) => event.confirmedAt, now), [filtered, limit, now]);
  const accountOptions = [{ value: "all", label: "全部账号" }, ...monitors.map((monitor) => ({ value: monitor.id, label: monitor.name }))];

  return (
    <div className="space-y-6 anim-rise">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--ink)]">重置记录</h1>
            <Badge variant="secondary" className="tabular-nums">{filtered.length} 条</Badge>
          </div>
          <p className="mt-1 text-xs text-[var(--ink-3)]">自动检测到的 Codex 周期重置及级联恢复动作记录。</p>
        </div>
        {noiseCount > 0 && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1">
            <ToggleRow
              checked={showNoise}
              onChange={setShowNoise}
              label="显示预览与已取消"
              hint={`${noiseCount} 条`}
              className="py-1"
            />
          </div>
        )}
      </header>

      {monitors.length > 1 && (
        <div className="overflow-x-auto pb-1">
          <Segmented
            label="按账号筛选"
            options={accountOptions}
            value={account}
            onChange={(value) => { setAccount(value); setLimit(40); }}
            size="sm"
          />
        </div>
      )}

      {!groups.length ? (
        <EmptyState
          icon={History}
          title="暂无重置记录"
          hint="当监控账号进入新的额度周期并触发确认后，记录会按日期排列在这里。"
        />
      ) : (
        <div className="space-y-5">
          {groups.map((group) => (
            <section key={group.key || group.label} className="space-y-2">
              <h2 className="text-xs font-semibold tracking-wide text-[var(--ink-3)]">{group.label}</h2>
              <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
                {group.items.map((event) => (
                  <EventRow key={event.id} event={event} onOpen={onOpenEvent} now={now} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {filtered.length > limit && (
        <Button variant="outline" className="w-full" onClick={() => setLimit((current) => current + 30)}>
          加载更多（还有 {filtered.length - limit} 条）
        </Button>
      )}
    </div>
  );
}
