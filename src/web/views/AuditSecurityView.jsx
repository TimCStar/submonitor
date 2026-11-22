import { useEffect, useMemo, useState } from "react";
import { ClipboardList, Copy, KeyRound, Search, Shield, ShieldCheck } from "lucide-react";
import { api } from "../api.js";
import { clock, dateTime, dayKey, dayLabel } from "../format.js";
import { cn } from "../lib/cn.js";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Skeleton,
  StatusDot,
  Tabs,
  ToggleRow,
} from "../components/ui.jsx";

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

const LEVEL_TONE = { error: "bad", warn: "warn" };

function AuditPanel({ entries, now }) {
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState(null);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (entries || []).filter((entry) => {
      if (onlyIssues && entry.level !== "error" && entry.level !== "warn") return false;
      if (!q) return true;
      return String(entry.message || "").toLowerCase().includes(q)
        || String(entry.action || "").toLowerCase().includes(q);
    });
  }, [entries, onlyIssues, query]);

  const groups = useMemo(() => groupByDay(list, (entry) => entry.createdAt, now), [list, now]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:w-64">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-3)]" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索操作、事件码或消息…"
            className="h-8 pl-8 text-xs"
          />
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-0.5">
          <ToggleRow checked={onlyIssues} onChange={setOnlyIssues} label="只看警告和错误" className="py-1" />
        </div>
      </div>

      {!groups.length ? (
        <EmptyState icon={ClipboardList} title="暂无匹配的审计日志" />
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <section key={group.key || group.label} className="space-y-1.5">
              <h3 className="text-xs font-semibold text-[var(--ink-3)]">{group.label}</h3>
              <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
                {group.items.map((entry) => {
                  const tone = LEVEL_TONE[entry.level];
                  const hasDetails = entry.details && Object.keys(entry.details).length > 0;
                  const isOpen = expandedId === entry.id;
                  return (
                    <li key={entry.id} className="px-3.5 py-2.5 text-xs">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-baseline gap-2.5">
                          <time title={dateTime(entry.createdAt, true)} className="shrink-0 tabular-nums text-[var(--ink-3)]">
                            {clock(entry.createdAt)}
                          </time>
                          <div className="flex min-w-0 items-center gap-1.5">
                            {tone && <StatusDot tone={tone} />}
                            <span className={cn("break-words", tone === "bad" ? "text-[var(--bad)] font-medium" : tone === "warn" ? "text-[var(--warn)]" : "text-[var(--ink)]")}>
                              {entry.message}
                            </span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge variant="outline" className="font-mono text-[10px]">{entry.action}</Badge>
                          {hasDetails && (
                            <button
                              type="button"
                              onClick={() => setExpandedId(isOpen ? null : entry.id)}
                              className="text-[11px] text-[var(--accent)] hover:underline"
                            >
                              {isOpen ? "收起" : "详情"}
                            </button>
                          )}
                        </div>
                      </div>
                      {isOpen && hasDetails && (
                        <pre className="mt-2 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-2.5 font-mono text-[11px] text-[var(--ink-2)]">
                          {JSON.stringify(entry.details, null, 2)}
                        </pre>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function SecurityPanel({ notify }) {
  const [security, setSecurity] = useState({ loading: true, enabled: false });
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let active = true;
    api.twoFactorStatus()
      .then((result) => active && setSecurity({ loading: false, ...result }))
      .catch((error) => {
        if (active) {
          setSecurity({ loading: false, enabled: false });
          notify("error", error.message);
        }
      });
    return () => { active = false; };
  }, [notify]);

  async function act(name, task, message) {
    setBusy(name);
    try {
      await task();
      notify("success", message);
    } catch (error) {
      notify("error", error.message);
    } finally {
      setBusy("");
    }
  }

  async function copy(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      notify("success", `${label}已复制`);
    } catch {
      notify("error", "复制失败，请手动选中复制");
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2.5">
          <span className="inline-flex size-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]">
            {security.enabled ? <ShieldCheck size={17} className="text-[var(--ok)]" /> : <Shield size={17} className="text-[var(--ink-3)]" />}
          </span>
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink)]">管理员双因素认证 (TOTP 2FA)</h3>
            <p className="text-xs text-[var(--ink-3)]">
              启用后，后台登录需要同时验证管理员密码与身份验证器 6 位动态码。
            </p>
          </div>
        </div>
        {!security.loading && (
          <Badge variant={security.enabled ? "success" : "secondary"}>
            {security.enabled ? "已开启" : "未开启"}
          </Badge>
        )}
      </CardHeader>

      <CardContent className="space-y-4">
        {security.loading ? (
          <Skeleton lines={2} />
        ) : (
          <>
            {!security.enabled && !setup && (
              <Button
                variant="primary"
                size="sm"
                busy={busy === "setup"}
                onClick={() => act("setup", async () => {
                  setSetup(await api.setupTwoFactor());
                  setCode("");
                }, "已生成绑定密钥，请在验证器中添加")}
              >
                <KeyRound size={14} /> 开始绑定 2FA
              </Button>
            )}

            {!security.enabled && setup && (
              <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-4">
                <Field label="手动绑定密钥">
                  <div className="flex items-center gap-2">
                    <code className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)] select-all">
                      {setup.secret}
                    </code>
                    <Button size="sm" variant="outline" onClick={() => copy(setup.secret, "密钥")}>
                      <Copy size={13} /> 复制
                    </Button>
                  </div>
                </Field>
                <Field label="otpauth 导入链接" htmlFor="otp-uri">
                  <div className="flex items-center gap-2">
                    <Input id="otp-uri" readOnly value={setup.otpauthUri} onFocus={(e) => e.target.select()} className="font-mono text-xs" />
                    <Button size="sm" variant="outline" onClick={() => copy(setup.otpauthUri, "链接")}>
                      <Copy size={13} /> 复制
                    </Button>
                  </div>
                </Field>
                <Field label="输入验证器生成的 6 位验证码以确认" htmlFor="tfa-enable-code">
                  <Input
                    id="tfa-enable-code"
                    inputMode="numeric"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    className="max-w-44 font-mono text-center tracking-widest"
                  />
                </Field>
                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={code.length !== 6}
                    busy={busy === "enable"}
                    onClick={() => act("enable", async () => {
                      setSecurity({ loading: false, ...(await api.enableTwoFactor(code)) });
                      setSetup(null);
                      setCode("");
                    }, "双因素认证已启用")}
                  >
                    确认开启
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setSetup(null)}>取消</Button>
                </div>
              </div>
            )}

            {security.enabled && (
              <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-4">
                <p className="text-xs text-[var(--ink-2)]">停用双因素认证需要输入当前管理员密码与动态验证码。</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="管理员密码" htmlFor="tfa-dis-pass">
                    <Input
                      id="tfa-dis-pass"
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </Field>
                  <Field label="动态验证码" htmlFor="tfa-dis-code">
                    <Input
                      id="tfa-dis-code"
                      inputMode="numeric"
                      maxLength={6}
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="6 位数字"
                      className="font-mono tracking-widest"
                    />
                  </Field>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={!password || code.length !== 6}
                  busy={busy === "disable"}
                  onClick={() => act("disable", async () => {
                    setSecurity({ loading: false, ...(await api.disableTwoFactor(password, code)) });
                    setPassword("");
                    setCode("");
                  }, "双因素认证已停用")}
                >
                  停用 2FA
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function AuditSecurityView({ adminData, now, notify }) {
  const [tab, setTab] = useState("audit");

  return (
    <div className="space-y-6 anim-rise">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--ink)]">审计与安全</h1>
        <p className="mt-1 text-xs text-[var(--ink-3)]">追踪所有轮询、动作与后台操作日志，并管理管理员双因素认证。</p>
      </header>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "audit", label: "操作审计", badge: adminData?.audit?.length },
          { value: "security", label: "安全与 2FA" },
        ]}
      />

      {tab === "audit" ? (
        adminData ? <AuditPanel entries={adminData.audit} now={now} /> : <Skeleton lines={6} />
      ) : (
        <SecurityPanel notify={notify} />
      )}
    </div>
  );
}
