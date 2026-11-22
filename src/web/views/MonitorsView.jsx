import { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bell,
  Check,
  ChevronRight,
  Globe,
  Play,
  Plus,
  Search,
  Sliders,
  Trash2,
  Unlink,
  Wifi,
} from "lucide-react";
import { api } from "../api.js";
import { friendlyTime, relative, seconds as formatSeconds } from "../format.js";
import { accountState } from "../status.js";
import { cn } from "../lib/cn.js";
import { BRAND_ICON_OPTIONS, BrandIcon, resolveBrandIcon } from "../components/BrandIcons.jsx";
import { QuotaEstimatePanel, SubscriberListPanel } from "../components/QuotaPanels.jsx";
import {
  AccountAvatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  Dialog,
  Drawer,
  EmptyState,
  Field,
  Input,
  SecretInput,
  Segmented,
  Select,
  StatusDot,
  Stepper,
  Switch,
  Tabs,
  ToggleRow,
} from "../components/ui.jsx";

function numberList(value) {
  if (!String(value || "").trim()) return [];
  const parsed = String(value).split(/[,，\s]+/).filter(Boolean).map((item) => Number(item.trim()));
  if (parsed.some((item) => !Number.isSafeInteger(item) || item <= 0)) {
    throw new Error("账号和分组 ID 必须是用逗号分隔的正整数");
  }
  return [...new Set(parsed)];
}

function idList(value, { integer = true } = {}) {
  if (!String(value || "").trim()) return [];
  const parts = String(value).split(/[,，\s]+/).map((item) => item.trim()).filter(Boolean);
  if (integer) {
    const parsed = parts.map((item) => Number(item));
    if (parsed.some((item) => !Number.isSafeInteger(item) || item <= 0)) {
      throw new Error("账号和分组 ID 必须是用逗号分隔的正整数");
    }
    return [...new Set(parsed)];
  }
  return [...new Set(parts)];
}

const TRANSIENT = [
  "runtime",
  "snapshots",
  "quotaSharing",
  "updatedAt",
  "createdAt",
  "concurrency",
  "candidates",
  "siteName",
  "siteMissing",
  "hasLegacyInlineNotify",
];

function editableSnapshot(form) {
  const copy = { ...form };
  for (const key of TRANSIENT) delete copy[key];
  return JSON.stringify(copy);
}

function initialMonitorForm(monitor) {
  return {
    ...monitor,
    siteId: monitor.siteId || "",
    icon: monitor.icon || "auto",
    provider: monitor.provider || "sub2api",
    authSecret: "",
    telegramBotToken: "",
    barkKey: "",
    emailSmtpPass: "",
    notificationChannelIds: Array.isArray(monitor.notificationChannelIds) ? monitor.notificationChannelIds : [],
    targetAccountIdsText: (monitor.targetAccountIds || []).join(", "),
    clientKeyIdsText: (monitor.clientKeyIds || []).join(", "),
    subscriptionGroupIdsText: (monitor.subscriptionGroupIds || []).join(", "),
    quotaSharingMode: monitor.quotaSharingMode || "equal",
    quotaSharingWeightsText: Object.entries(monitor.quotaSharingWeights || {})
      .map(([userId, weight]) => `${userId}:${weight}`)
      .join(", "),
    pendingConfirmIntervalSeconds: monitor.pendingConfirmIntervalSeconds ?? 60,
  };
}

function PresetPicker({ value, onChange, presets, min, max, unit = "秒", format = formatSeconds, label, id }) {
  const number = Number(value);
  const isPreset = presets.some((preset) => preset === number);
  const [custom, setCustom] = useState(!isPreset);
  const options = [...presets.map((preset) => ({ value: preset, label: format(preset) })), { value: "custom", label: "自定义" }];

  return (
    <div className="space-y-2">
      <Segmented
        label={label}
        options={options}
        value={custom ? "custom" : number}
        onChange={(next) => {
          if (next === "custom") setCustom(true);
          else {
            setCustom(false);
            onChange(next);
          }
        }}
      />
      {custom && (
        <div className="flex items-center gap-2 max-w-44">
          <Input
            id={id}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            value={value ?? ""}
            onChange={(e) => onChange(e.target.value)}
            className="h-8 text-xs tabular-nums"
          />
          <span className="shrink-0 text-xs text-[var(--ink-3)]">{unit}</span>
        </div>
      )}
    </div>
  );
}

function AdminSubscribersBlock({ monitor }) {
  const [state, setState] = useState({ loading: false, data: null, error: "" });
  const ready = Boolean(monitor.baseUrl && monitor.sourceAccountId && monitor.authSecretConfigured && !monitor.authSecretInvalid);
  const enabled = monitor.subscriptionGroupMode !== "none";

  const load = useCallback(async (refresh = false) => {
    if (!enabled || !ready) return;
    setState((current) => ({ ...current, loading: true, error: "" }));
    try {
      setState({ loading: false, data: await api.subscribers(monitor.id, refresh), error: "" });
    } catch (error) {
      setState((current) => ({ ...current, loading: false, error: error.message }));
    }
  }, [enabled, ready, monitor.id]);

  useEffect(() => { void load(false); }, [load, monitor.updatedAt]);

  if (!enabled) return null;
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3.5">
      {!ready ? (
        <p className="text-xs text-[var(--ink-3)]">连接配置完整并保存后展示当前有效订阅用户。</p>
      ) : (
        <SubscriberListPanel
          data={state.data}
          loading={state.loading}
          error={state.error}
          onRefresh={() => load(true)}
          refreshDisabled={!ready}
        />
      )}
    </div>
  );
}

const CHANNEL_TYPE_LABEL = { telegram: "Telegram", bark: "Bark", email: "邮件", webhook: "Webhook" };
const BRAND_PICKER_COLOR = {
  codex: "text-[#18181b] dark:text-[#fafafa]",
  claude: "text-[#d97757]",
  antigravity: "text-[#2563eb] dark:text-[#60a5fa]",
};

function BrandIconPicker({ value = "auto", onChange, name = "" }) {
  const autoResolved = resolveBrandIcon("auto", name);
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="品牌图标">
      {BRAND_ICON_OPTIONS.map((option) => {
        const active = (value || "auto") === option.value;
        const previewBrand = option.value === "auto" ? autoResolved : option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition-all",
              active
                ? "border-[var(--ink)] bg-[var(--surface-muted)]/70 text-[var(--ink)] shadow-2xs"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink-2)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]",
            )}
          >
            <BrandIcon
              brand={previewBrand}
              size={16}
              className={cn("shrink-0", BRAND_PICKER_COLOR[previewBrand] || BRAND_PICKER_COLOR.codex)}
            />
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function NotificationChannelChecklist({ channels, selectedIds, onChange, onManageChannels }) {
  function toggle(id) {
    if (selectedIds.includes(id)) onChange(selectedIds.filter((item) => item !== id));
    else onChange([...selectedIds, id]);
  }

  if (!channels.length) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--border)] px-4 py-5 text-center">
        <p className="text-xs text-[var(--ink-2)]">还没有可绑定的通知渠道。</p>
        <Button size="xs" variant="outline" className="mt-2.5" onClick={onManageChannels}>
          前往通知渠道管理添加
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {channels.map((channel) => {
        const checked = selectedIds.includes(channel.id);
        return (
          <button
            key={channel.id}
            type="button"
            onClick={() => toggle(channel.id)}
            className={cn(
              "flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-all",
              checked
                ? "border-[var(--ink)] bg-[var(--surface-muted)]/55"
                : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]",
            )}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={cn(
                  "inline-flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
                  checked
                    ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-fg)]"
                    : "border-[var(--border-strong)] bg-[var(--surface)]",
                )}
              >
                {checked && <Check size={11} />}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-semibold text-[var(--ink)]">{channel.name}</span>
                  <Badge variant="outline" className="text-[10px]">{CHANNEL_TYPE_LABEL[channel.type] || channel.type}</Badge>
                  {!channel.enabled && <Badge variant="warning" className="text-[10px]">渠道已暂停</Badge>}
                </div>
              </div>
            </div>
            <span className="shrink-0 text-[11px] text-[var(--ink-3)]">
              {(channel.events || []).length} 类事件
            </span>
          </button>
        );
      })}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onManageChannels}
          className="text-xs text-[var(--accent)] hover:underline"
        >
          管理所有通知渠道 →
        </button>
      </div>
    </div>
  );
}

function CreateMonitorDialog({ open, sites, channels, defaultIndex, onClose, onCreated, onNavigate, notify }) {
  const defaultSite = sites[0] || null;
  const defaultChannelIds = channels.filter((c) => c.isDefault).map((c) => c.id);

  const [name, setName] = useState(`Codex 账号 ${defaultIndex}`);
  const [icon, setIcon] = useState("auto");
  const [siteId, setSiteId] = useState(defaultSite?.id || "");
  const [sourceAccountId, setSourceAccountId] = useState("");
  const [monitorWindows, setMonitorWindows] = useState(["7d"]);
  const [selectedChannels, setSelectedChannels] = useState(defaultChannelIds);
  const [dryRun, setDryRun] = useState(true);
  const [enabled, setEnabled] = useState(Boolean(defaultSite));
  const [saving, setSaving] = useState(false);

  const activeSite = sites.find((s) => s.id === siteId) || null;
  const isCpr = activeSite?.provider === "cpr";

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name,
        icon,
        siteId: siteId || null,
        provider: activeSite?.provider || "sub2api",
        sourceAccountId: sourceAccountId.trim() || null,
        monitorWindows,
        notificationChannelIds: selectedChannels,
        notifyEnabled: selectedChannels.length > 0,
        dryRun,
        enabled: Boolean(enabled && siteId && sourceAccountId.trim()),
      };
      const created = await api.createMonitor(payload);
      notify("success", "监控任务已创建");
      await onCreated(created);
      onClose();
    } catch (error) {
      notify("error", error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="新建监控任务"
      subtitle="选择已有后端站点并绑定源账号，几秒即可开始监控。"
      maxWidth="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>取消</Button>
          <Button variant="primary" type="submit" form="create-monitor-form" busy={saving}>
            创建监控
          </Button>
        </>
      }
    >
      <form id="create-monitor-form" className="space-y-4" onSubmit={submit}>
        <Field label="监控名称" htmlFor="new-mon-name">
          <Input
            id="new-mon-name"
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>

        <Field label="品牌图标" hint="自动模式下按名称识别 Claude / 反重力，默认显示 Codex (GPT)。">
          <BrandIconPicker value={icon} onChange={setIcon} name={name} />
        </Field>

        <Field
          label="绑定站点"
          htmlFor="new-mon-site"
          hint={!sites.length ? "尚未添加站点，可先创建空任务或前往站点管理添加。" : undefined}
        >
          <div className="flex items-center gap-2">
            <Select
              id="new-mon-site"
              value={siteId}
              onChange={(e) => setSiteId(e.target.value)}
            >
              <option value="">暂不绑定站点（稍后配置）</option>
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  [{site.provider.toUpperCase()}] {site.name} · {site.baseUrl}
                </option>
              ))}
            </Select>
            <Button
              size="sm"
              variant="outline"
              onClick={() => { onClose(); onNavigate("sites"); }}
              title="前往站点管理"
            >
              管理站点
            </Button>
          </div>
        </Field>

        <Field
          label="源账号 ID"
          htmlFor="new-mon-src"
          hint={isCpr ? "CPR 账号字符串 ID（例如 acc_...）。" : "Sub2API 中被监控的 Codex 账号 ID。"}
        >
          <Input
            id="new-mon-src"
            type={isCpr ? "text" : "number"}
            min={isCpr ? undefined : "1"}
            value={sourceAccountId}
            onChange={(e) => setSourceAccountId(e.target.value)}
            placeholder={isCpr ? "acc_..." : "例如 12"}
            className="font-mono text-xs"
          />
        </Field>

        <Field label="监控窗口">
          <Segmented
            multiple
            label="监控窗口"
            value={monitorWindows}
            onChange={setMonitorWindows}
            options={[
              { value: "5h", label: "5 小时" },
              { value: "7d", label: "7 天" },
              { value: "primary", label: "主窗口" },
              { value: "secondary", label: "次窗口" },
            ]}
          />
        </Field>

        {channels.length > 0 && (
          <Field label="绑定通知渠道">
            <NotificationChannelChecklist
              channels={channels}
              selectedIds={selectedChannels}
              onChange={setSelectedChannels}
              onManageChannels={() => { onClose(); onNavigate("notifications"); }}
            />
          </Field>
        )}

        <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] px-3.5">
          <ToggleRow
            checked={dryRun}
            onChange={setDryRun}
            label="预览模式 (Dry-Run)"
            hint="推荐先开启：只识别并记录重置事件，不修改上游或订阅状态。"
          />
          <ToggleRow
            checked={enabled}
            onChange={setEnabled}
            disabled={!siteId || !sourceAccountId.trim()}
            label="创建后立即启用"
            hint="需同时选定站点并填写源账号 ID。"
          />
        </div>
      </form>
    </Dialog>
  );
}

function MonitorEditorDrawer({
  monitor,
  sites,
  channels,
  publicMonitor,
  events,
  now,
  reload,
  notify,
  onClose,
  onNavigate,
  onDeleted,
}) {
  const [tab, setTab] = useState("basic");
  const [form, setForm] = useState(() => initialMonitorForm(monitor));
  const [baseline, setBaseline] = useState(() => editableSnapshot(initialMonitorForm(monitor)));
  const [busy, setBusy] = useState("");
  const formId = `monitor-edit-${useId().replace(/:/g, "")}`;

  useEffect(() => {
    const next = initialMonitorForm(monitor);
    setForm(next);
    setBaseline(editableSnapshot(next));
  }, [monitor.id, monitor.updatedAt]);

  const dirty = editableSnapshot(form) !== baseline;
  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const patch = (values) => setForm((prev) => ({ ...prev, ...values }));

  const selectedSite = useMemo(() => sites.find((s) => s.id === form.siteId) || null, [sites, form.siteId]);
  const effectiveProvider = selectedSite ? selectedSite.provider : (form.provider || "sub2api");
  const isCpr = effectiveProvider === "cpr";
  const credentialsReady = Boolean(
    (selectedSite ? (selectedSite.authSecretConfigured && !selectedSite.authSecretInvalid) : (monitor.authSecretConfigured && !monitor.authSecretInvalid))
    && (selectedSite?.baseUrl || monitor.baseUrl)
    && monitor.sourceAccountId,
  );
  const state = accountState({ ...(publicMonitor || {}), ...monitor, candidates: publicMonitor?.candidates }, events, now, monitor);

  async function run(name, task, success) {
    setBusy(name);
    try {
      const result = await task();
      if (success) notify("success", typeof success === "function" ? success(result) : success);
      return result;
    } catch (error) {
      notify("error", error.message);
      return null;
    } finally {
      setBusy("");
    }
  }

  function selectSite(nextSiteId) {
    if (!nextSiteId) {
      update("siteId", "");
      return;
    }
    const site = sites.find((s) => s.id === nextSiteId);
    if (!site) return;
    patch({
      siteId: site.id,
      provider: site.provider,
      baseUrl: site.baseUrl,
      authType: site.authType,
      authSecret: "",
      ...(site.provider === "cpr" ? { subscriptionGroupMode: "none", quotaSharingEnabled: false, quotaSharingDisplayEnabled: false } : {}),
    });
  }

  async function save(event) {
    event?.preventDefault();
    let payload;
    try {
      payload = {
        ...form,
        siteId: form.siteId || null,
        provider: effectiveProvider,
        targetAccountIds: idList(form.targetAccountIdsText, { integer: !isCpr }),
        clientKeyIds: isCpr ? idList(form.clientKeyIdsText, { integer: false }) : [],
        subscriptionGroupIds: isCpr ? [] : numberList(form.subscriptionGroupIdsText),
        quotaSharingWeights: form.quotaSharingWeightsText,
      };
    } catch (error) {
      notify("error", error.message);
      return;
    }
    const result = await run("save", () => api.saveMonitor(monitor.id, payload), "配置已保存");
    if (result) await reload();
  }

  async function extractSite() {
    const res = await run(
      "extract",
      () => api.extractSiteFromMonitor(monitor.id),
      (data) => `已提取为站点「${data.site.name}」并完成绑定`,
    );
    if (res) await reload();
  }

  async function remove() {
    if (!window.confirm(`确定删除监控任务“${monitor.name}”以及本地历史记录吗？`)) return;
    const res = await run("delete", () => api.deleteMonitor(monitor.id), "监控任务已删除");
    if (res) {
      onDeleted();
      await reload();
    }
  }

  const clearSecret = (flag, configured, enabledKey) => patch({ [flag]: true, [configured]: false, [enabledKey]: false });

  return (
    <Drawer
      open
      onClose={onClose}
      width="lg"
      title={monitor.name}
      subtitle={`源账号 #${monitor.sourceAccountId || "--"}${selectedSite ? ` · 站点 ${selectedSite.name}` : monitor.baseUrl ? ` · ${monitor.baseUrl}` : ""}`}
      headerExtra={dirty && <Badge variant="warning">未保存更改</Badge>}
      footer={
        <>
          <div className="flex items-center gap-2">
            {dirty && (
              <Button variant="ghost" size="sm" onClick={() => setForm(initialMonitorForm(monitor))} disabled={Boolean(busy)}>
                还原更改
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>关闭</Button>
            <Button variant="primary" size="sm" type="submit" form={formId} busy={busy === "save"} disabled={!dirty || Boolean(busy)}>
              保存配置
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-4">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "basic", label: "基础与站点" },
            { value: "cascade", label: isCpr ? "Client Key 预算" : "订阅与均分" },
            { value: "policy", label: "检测与通知" },
            { value: "status", label: "状态与维护" },
          ]}
        />

        <form id={formId} onSubmit={save} noValidate className="space-y-5">
          {tab === "basic" && (
            <div className="space-y-4">
              <Field label="任务名称" htmlFor="ed-name">
                <Input id="ed-name" maxLength={80} value={form.name || ""} onChange={(e) => update("name", e.target.value)} />
              </Field>

              <Field label="品牌图标" hint="自动模式下按名称识别 Claude / 反重力，默认显示 Codex (GPT)。">
                <BrandIconPicker value={form.icon || "auto"} onChange={(value) => update("icon", value)} name={form.name} />
              </Field>

              <Field
                label="绑定后端站点"
                htmlFor="ed-site"
                hint="推荐绑定独立站点；站点地址与密钥更新时，所有关联监控自动同步。"
              >
                <div className="flex items-center gap-2">
                  <Select id="ed-site" value={form.siteId || ""} onChange={(e) => selectSite(e.target.value)}>
                    <option value="">不使用复用站点（独立连接）</option>
                    {sites.map((site) => (
                      <option key={site.id} value={site.id}>
                        [{site.provider.toUpperCase()}] {site.name} · {site.baseUrl}
                      </option>
                    ))}
                  </Select>
                  <Button size="sm" variant="outline" onClick={() => { onClose(); onNavigate("sites"); }}>
                    站点管理
                  </Button>
                </div>
              </Field>

              {monitor.siteMissing && (
                <div className="rounded-xl border border-[var(--bad)]/30 bg-[var(--bad-soft)] px-3.5 py-2.5 text-xs text-[var(--bad)]">
                  原绑定的站点已被移除或失效，请重新选择一个有效站点。
                </div>
              )}

              {selectedSite ? (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/40 px-3.5 py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--ink)]">{selectedSite.name}</span>
                    <Badge variant="outline" className="uppercase">{selectedSite.provider}</Badge>
                  </div>
                  <div className="font-mono text-[var(--ink-2)] break-all">{selectedSite.baseUrl}</div>
                  <div className="text-[var(--ink-3)]">
                    认证：{selectedSite.authType === "jwt" ? "管理员 JWT" : "API Key"} · 凭据由站点统一加密管理
                  </div>
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--ink)]">独立连接配置</span>
                    {!monitor.siteId && monitor.baseUrl && monitor.authSecretConfigured && !monitor.authSecretInvalid && (
                      <Button size="xs" variant="outline" busy={busy === "extract"} onClick={extractSite}>
                        提取为复用站点
                      </Button>
                    )}
                  </div>
                  <Field label="后端类型">
                    <Segmented
                      label="后端类型"
                      value={form.provider || "sub2api"}
                      onChange={(value) => patch({
                        provider: value,
                        ...(value === "cpr" ? { subscriptionGroupMode: "none", quotaSharingEnabled: false, quotaSharingDisplayEnabled: false } : {}),
                      })}
                      options={[{ value: "sub2api", label: "Sub2API" }, { value: "cpr", label: "CPR" }]}
                    />
                  </Field>
                  <Field label="服务地址" htmlFor="ed-base">
                    <Input
                      id="ed-base"
                      type="url"
                      value={form.baseUrl || ""}
                      onChange={(e) => update("baseUrl", e.target.value)}
                      placeholder={isCpr ? "https://cpr.example.com" : "https://sub2api.example.com"}
                      className="font-mono text-xs"
                    />
                  </Field>
                  <Field label="认证方式">
                    <Segmented
                      label="认证方式"
                      value={form.authType}
                      onChange={(value) => update("authType", value)}
                      options={[{ value: "apiKey", label: "API Key" }, { value: "jwt", label: "管理员 JWT" }]}
                    />
                  </Field>
                  <Field label="管理凭据" htmlFor="ed-secret">
                    <SecretInput
                      id="ed-secret"
                      configured={monitor.authSecretConfigured}
                      invalid={monitor.authSecretInvalid}
                      value={form.authSecret}
                      onChange={(e) => update("authSecret", e.target.value)}
                    />
                  </Field>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="源账号 ID"
                  htmlFor="ed-src"
                  hint={isCpr ? "CPR 账号字符串 ID。" : "被监控的 Codex OAuth 账号 ID。"}
                >
                  <Input
                    id="ed-src"
                    type={isCpr ? "text" : "number"}
                    min={isCpr ? undefined : "1"}
                    value={form.sourceAccountId || ""}
                    onChange={(e) => update("sourceAccountId", e.target.value)}
                    className="font-mono text-xs"
                  />
                </Field>
                <Field
                  label="联动恢复的目标账号"
                  htmlFor="ed-targets"
                  hint="逗号分隔，重置后一起重置本地计数。"
                >
                  <Input
                    id="ed-targets"
                    value={form.targetAccountIdsText}
                    onChange={(e) => update("targetAccountIdsText", e.target.value)}
                    placeholder={isCpr ? "acc_1, acc_2" : "34, 35"}
                    className="font-mono text-xs"
                  />
                </Field>
              </div>

              <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] px-3.5">
                <ToggleRow
                  checked={form.enabled}
                  onChange={(v) => update("enabled", v)}
                  label="启用监控"
                  hint="关闭后停止自动轮询，公开大盘也不再展示该账号。"
                />
                <ToggleRow
                  checked={form.dryRun}
                  onChange={(v) => update("dryRun", v)}
                  label="预览模式 (Dry-Run)"
                  hint="只记录识别到的周期重置，不执行任何后端写操作。"
                />
              </div>
            </div>
          )}

          {tab === "cascade" && (
            isCpr ? (
              <div className="space-y-4">
                <Field label="Client Key IDs" htmlFor="ed-ckeys" hint="自然重置确认后清零这些 Key 的预算，逗号分隔。">
                  <Input
                    id="ed-ckeys"
                    value={form.clientKeyIdsText || ""}
                    onChange={(e) => update("clientKeyIdsText", e.target.value)}
                    placeholder="ck_1, ck_2"
                    className="font-mono text-xs"
                  />
                </Field>
                <Field label="清零预算周期">
                  <Segmented
                    multiple
                    label="Client Key 预算周期"
                    value={form.subscriptionResetWindows || []}
                    onChange={(value) => update("subscriptionResetWindows", value)}
                    options={[
                      { value: "daily", label: "日" },
                      { value: "weekly", label: "周" },
                      { value: "monthly", label: "全部（含月）" },
                    ]}
                  />
                </Field>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="space-y-3">
                  <Field label="订阅分组联动模式">
                    <Segmented
                      label="订阅分组来源"
                      value={form.subscriptionGroupMode}
                      onChange={(value) => update("subscriptionGroupMode", value)}
                      options={[
                        { value: "none", label: "不联动" },
                        { value: "auto", label: "自动发现" },
                        { value: "explicit", label: "指定分组" },
                      ]}
                    />
                  </Field>

                  {form.subscriptionGroupMode === "explicit" && (
                    <Field label="分组 ID" htmlFor="ed-groups" hint="多个分组用逗号分隔。">
                      <Input
                        id="ed-groups"
                        value={form.subscriptionGroupIdsText}
                        onChange={(e) => update("subscriptionGroupIdsText", e.target.value)}
                        placeholder="10, 11"
                        className="font-mono text-xs"
                      />
                    </Field>
                  )}

                  {form.subscriptionGroupMode !== "none" && (
                    <>
                      <Field label="重置哪些订阅用量窗口">
                        <Segmented
                          multiple
                          label="订阅重置周期"
                          value={form.subscriptionResetWindows || []}
                          onChange={(value) => update("subscriptionResetWindows", value)}
                          options={[
                            { value: "daily", label: "日" },
                            { value: "weekly", label: "周" },
                            { value: "monthly", label: "月" },
                          ]}
                        />
                      </Field>
                      <div className="rounded-xl border border-[var(--border)] px-3.5">
                        <ToggleRow
                          checked={form.publicSubscriberPreviewEnabled !== false}
                          onChange={(v) => update("publicSubscriberPreviewEnabled", v)}
                          label="公开页展示订阅用户"
                          hint="邮箱与用户名将在服务端脱敏后再输出至公开详情。"
                        />
                      </div>
                      <AdminSubscribersBlock monitor={monitor} />
                    </>
                  )}
                </div>

                <div className="space-y-3 border-t border-[var(--border)] pt-4">
                  <div className="rounded-xl border border-[var(--border)] px-3.5 divide-y divide-[var(--border)]">
                    <ToggleRow
                      checked={form.quotaSharingEnabled}
                      onChange={(v) => update("quotaSharingEnabled", v)}
                      label="周额度均分"
                      hint="为专用订阅分组按人数动态核算并同步 weekly_limit_usd。"
                    />
                    <ToggleRow
                      checked={form.quotaSharingDisplayEnabled}
                      onChange={(v) => update("quotaSharingDisplayEnabled", v)}
                      label="公开页展示周额度估算"
                      hint="可在不修改分组限额的前提下仅显示估算值。"
                    />
                  </div>

                  {form.quotaSharingEnabled && (
                    <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3.5">
                      <Field label="专用订阅分组 ID" htmlFor="ed-qs-grp">
                        <Input
                          id="ed-qs-grp"
                          type="number"
                          min="1"
                          value={form.quotaSharingGroupId || ""}
                          onChange={(e) => update("quotaSharingGroupId", e.target.value)}
                          className="max-w-44 font-mono text-xs"
                        />
                      </Field>
                      <Field label="分配模式">
                        <Segmented
                          label="分配方式"
                          value={form.quotaSharingMode || "equal"}
                          onChange={(v) => update("quotaSharingMode", v)}
                          options={[
                            { value: "equal", label: "平均分配" },
                            { value: "proportional", label: "按比例预览" },
                          ]}
                        />
                      </Field>
                      {form.quotaSharingMode === "proportional" && (
                        <Field
                          label="用户权重"
                          htmlFor="ed-qs-weights"
                          hint="格式 用户ID:权重，逗号分隔；未列出用户权重为 1（仅预览，不写入分组）。"
                        >
                          <Input
                            id="ed-qs-weights"
                            value={form.quotaSharingWeightsText || ""}
                            onChange={(e) => update("quotaSharingWeightsText", e.target.value)}
                            placeholder="12:2, 15:0.5"
                            className="font-mono text-xs"
                          />
                        </Field>
                      )}
                      <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3">
                        <ToggleRow
                          checked={form.quotaSharingReserveEnabled}
                          onChange={(v) => update("quotaSharingReserveEnabled", v)}
                          label="预留缓冲比例"
                        />
                        {form.quotaSharingReserveEnabled && (
                          <div className="py-2.5">
                            <Field label="预留百分比 (%)" htmlFor="ed-qs-reserve">
                              <Input
                                id="ed-qs-reserve"
                                type="number"
                                step="0.1"
                                min="0"
                                max="90"
                                value={form.quotaSharingReservePercent ?? ""}
                                onChange={(e) => update("quotaSharingReservePercent", e.target.value)}
                                className="max-w-32 text-xs tabular-nums"
                              />
                            </Field>
                          </div>
                        )}
                        <ToggleRow
                          checked={form.quotaSharingAutoRecalculateEnabled}
                          onChange={(v) => update("quotaSharingAutoRecalculateEnabled", v)}
                          label="定时重算并自动同步"
                          hint="关闭时仅估算，需手动点击同步。"
                        />
                        {form.quotaSharingAutoRecalculateEnabled && (
                          <div className="py-2.5">
                            <Field label="重算间隔">
                              <PresetPicker
                                label="重算间隔"
                                id="ed-qs-interval"
                                value={form.quotaSharingIntervalSeconds}
                                onChange={(v) => update("quotaSharingIntervalSeconds", v)}
                                presets={[300, 900, 3600]}
                                min={60}
                                max={86400}
                              />
                            </Field>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {(monitor.quotaSharingEnabled || monitor.quotaSharingDisplayEnabled) && (
                    <div className="space-y-2.5">
                      <QuotaEstimatePanel quota={monitor.quotaSharing} now={now} showError />
                      <Button
                        size="sm"
                        variant="outline"
                        busy={busy === "quota"}
                        disabled={Boolean(busy) || !credentialsReady}
                        onClick={async () => {
                          const res = await run("quota", () => api.recalculateQuota(monitor.id));
                          if (res) {
                            await reload();
                            notify(res.quotaSharing?.status === "blocked" ? "error" : "success", res.quotaSharing?.note || "额度重算完成");
                          }
                        }}
                      >
                        {monitor.quotaSharingEnabled && !monitor.dryRun && monitor.quotaSharingMode !== "proportional"
                          ? "立即重算并同步"
                          : "刷新估算"}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )
          )}

          {tab === "policy" && (
            <div className="space-y-5">
              <div className="space-y-3">
                <Field label="监控额度窗口">
                  <Segmented
                    multiple
                    label="监控窗口"
                    value={form.monitorWindows || []}
                    onChange={(v) => update("monitorWindows", v)}
                    options={[
                      { value: "5h", label: "5 小时" },
                      { value: "7d", label: "7 天" },
                      { value: "primary", label: "主窗口" },
                      { value: "secondary", label: "次窗口" },
                    ]}
                  />
                </Field>
                <Field label="平时轮询间隔">
                  <PresetPicker
                    label="平时轮询间隔"
                    id="ed-poll"
                    value={form.pollIntervalSeconds}
                    onChange={(v) => update("pollIntervalSeconds", v)}
                    presets={[60, 300, 600, 1800]}
                    min={15}
                    max={86400}
                  />
                </Field>
                <Field label="发现疑似重置后的复查间隔">
                  <PresetPicker
                    label="待确认轮询间隔"
                    id="ed-pending"
                    value={form.pendingConfirmIntervalSeconds}
                    onChange={(v) => update("pendingConfirmIntervalSeconds", v)}
                    presets={[30, 60, 120, 300]}
                    min={15}
                    max={3600}
                  />
                </Field>
                <div className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3.5 py-2.5">
                  <div>
                    <div className="text-xs font-medium text-[var(--ink)]">连续确认次数</div>
                    <div className="text-[11px] text-[var(--ink-3)]">连续检测到几次重置信号才执行动作（1 次最快）。</div>
                  </div>
                  <Stepper
                    label="连续确认次数"
                    value={form.confirmationsRequired}
                    onChange={(v) => update("confirmationsRequired", v)}
                    min={1}
                    max={10}
                    suffix="次"
                  />
                </div>
                <Field label="用量预警阈值">
                  <PresetPicker
                    label="用量预警阈值"
                    id="ed-alert"
                    value={form.usageAlertPercent}
                    onChange={(v) => update("usageAlertPercent", v)}
                    presets={[0, 80, 90, 95]}
                    min={0}
                    max={100}
                    unit="%"
                    format={(v) => (v === 0 ? "关闭" : `${v}%`)}
                  />
                </Field>
              </div>

              <div className="space-y-3 border-t border-[var(--border)] pt-4">
                <div className="rounded-xl border border-[var(--border)] px-3.5">
                  <ToggleRow
                    checked={form.notifyEnabled}
                    onChange={(v) => update("notifyEnabled", v)}
                    label="开启消息提醒"
                    hint="控制此监控任务是否向绑定的渠道推送重置、预警或失败告警。"
                  />
                </div>

                <Field label="绑定通知渠道（可多选）">
                  <NotificationChannelChecklist
                    channels={channels}
                    selectedIds={form.notificationChannelIds || []}
                    onChange={(nextIds) => patch({
                      notificationChannelIds: nextIds,
                      ...(nextIds.length > 0 && !form.notifyEnabled ? { notifyEnabled: true } : {}),
                    })}
                    onManageChannels={() => { onClose(); onNavigate("notifications"); }}
                  />
                </Field>

                {monitor.hasLegacyInlineNotify && (
                  <details className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3">
                    <summary className="cursor-pointer text-xs font-medium text-[var(--ink-2)]">
                      旧版任务内联通知配置（向后兼容）
                    </summary>
                    <div className="mt-3 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[var(--ink-3)]">
                          此任务保留了旧版内联配置；可一键提取为可复用渠道。
                        </p>
                        <Button
                          size="xs"
                          variant="outline"
                          busy={busy === "ext-notify"}
                          onClick={async () => {
                            const res = await run(
                              "ext-notify",
                              () => api.extractLegacyNotificationChannels(),
                              (data) => `已迁移 ${data.updatedMonitorCount} 个监控的通知配置`,
                            );
                            if (res) await reload();
                          }}
                        >
                          提取为可复用通知渠道
                        </Button>
                      </div>
                      {form.notifyTelegramEnabled && (
                        <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
                          <ToggleRow checked={form.notifyTelegramEnabled} onChange={(v) => update("notifyTelegramEnabled", v)} label="旧版 Telegram" />
                          <SecretInput
                            configured={monitor.telegramBotTokenConfigured}
                            invalid={monitor.telegramBotTokenInvalid}
                            cleared={form.clearTelegramBotToken}
                            value={form.telegramBotToken}
                            onChange={(e) => update("telegramBotToken", e.target.value)}
                            onClear={() => clearSecret("clearTelegramBotToken", "telegramBotTokenConfigured", "notifyTelegramEnabled")}
                          />
                        </div>
                      )}
                      {form.notifyBarkEnabled && (
                        <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
                          <ToggleRow checked={form.notifyBarkEnabled} onChange={(v) => update("notifyBarkEnabled", v)} label="旧版 Bark" />
                          <SecretInput
                            configured={monitor.barkKeyConfigured}
                            invalid={monitor.barkKeyInvalid}
                            cleared={form.clearBarkKey}
                            value={form.barkKey}
                            onChange={(e) => update("barkKey", e.target.value)}
                            onClear={() => clearSecret("clearBarkKey", "barkKeyConfigured", "notifyBarkEnabled")}
                          />
                        </div>
                      )}
                      {form.notifyEmailEnabled && (
                        <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
                          <ToggleRow checked={form.notifyEmailEnabled} onChange={(v) => update("notifyEmailEnabled", v)} label="旧版邮件" />
                          <SecretInput
                            configured={monitor.emailSmtpPassConfigured}
                            invalid={monitor.emailSmtpPassInvalid}
                            cleared={form.clearEmailSmtpPass}
                            value={form.emailSmtpPass}
                            onChange={(e) => update("emailSmtpPass", e.target.value)}
                            onClear={() => clearSecret("clearEmailSmtpPass", "emailSmtpPassConfigured", "notifyEmailEnabled")}
                          />
                        </div>
                      )}
                    </div>
                  </details>
                )}
              </div>

              <details className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3">
                <summary className="cursor-pointer text-xs font-medium text-[var(--ink-2)]">
                  高级检测容差设置
                </summary>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field label="请求超时 (秒)" htmlFor="ed-timeout">
                    <Input id="ed-timeout" type="number" min="5" max="300" value={form.requestTimeoutSeconds ?? ""} onChange={(e) => update("requestTimeoutSeconds", e.target.value)} className="text-xs tabular-nums" />
                  </Field>
                  <Field label="重置容差 (秒)" htmlFor="ed-grace">
                    <Input id="ed-grace" type="number" min="1" max="3600" value={form.resetGraceSeconds ?? ""} onChange={(e) => update("resetGraceSeconds", e.target.value)} className="text-xs tabular-nums" />
                  </Field>
                  <Field label="新周期用量上限 (%)" htmlFor="ed-maxused">
                    <Input id="ed-maxused" type="number" step="0.1" min="0" max="100" value={form.resetMaxUsedPercent ?? ""} onChange={(e) => update("resetMaxUsedPercent", e.target.value)} className="text-xs tabular-nums" />
                  </Field>
                </div>
              </details>
            </div>
          )}

          {tab === "status" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[var(--border)] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--ink)]">实时运行状态</span>
                  <Badge variant={state.tone === "bad" ? "destructive" : state.tone === "warn" ? "warning" : state.tone === "ok" ? "success" : "secondary"}>
                    <StatusDot tone={state.tone} />
                    {state.title}
                  </Badge>
                </div>
                <dl className="grid grid-cols-2 gap-3 pt-2 text-xs">
                  <div>
                    <dt className="text-[var(--ink-3)]">上次检查</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">
                      {monitor.runtime?.lastPollAt ? `${friendlyTime(monitor.runtime.lastPollAt, now)} (${relative(monitor.runtime.lastPollAt, now)})` : "尚未检查"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--ink-3)]">最近成功</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">
                      {monitor.runtime?.lastSuccessAt ? `${friendlyTime(monitor.runtime.lastSuccessAt, now)}` : "--"}
                    </dd>
                  </div>
                </dl>
                {monitor.runtime?.lastError && (
                  <p className="mt-2 rounded-lg bg-[var(--bad-soft)] p-2.5 font-mono text-[11px] text-[var(--bad)] break-all">
                    {monitor.runtime.lastError}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  busy={busy === "check"}
                  disabled={!credentialsReady || Boolean(busy)}
                  onClick={async () => {
                    const res = await run("check", () => api.checkNow(monitor.id), "检查完成");
                    if (res) await reload();
                  }}
                >
                  <Play size={13} /> 立即执行一次检查
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  busy={busy === "test"}
                  disabled={!credentialsReady || Boolean(busy)}
                  onClick={() => run(
                    "test",
                    () => api.testConnection(monitor.id),
                    (res) => `连接正常，读取到 ${res.snapshots?.length ?? 0} 个额度窗口`,
                  )}
                >
                  <Wifi size={13} /> 测试账号连接
                </Button>
              </div>

              <div className="rounded-xl border border-[var(--bad)]/30 bg-[var(--bad-soft)]/50 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="text-xs font-semibold text-[var(--bad)]">删除监控任务</div>
                    <p className="mt-0.5 text-xs text-[var(--ink-2)]">
                      仅移除 SubMonitor 本地的监控配置、快照与历史事件，不会改动上游账号或绑定站点。
                    </p>
                  </div>
                  <Button
                    variant="destructive"
                    size="sm"
                    busy={busy === "delete"}
                    disabled={Boolean(busy)}
                    onClick={remove}
                  >
                    <Trash2 size={13} /> 删除任务
                  </Button>
                </div>
              </div>
            </div>
          )}
        </form>
      </div>
    </Drawer>
  );
}

export function MonitorsView({ adminData, publicMonitors = [], events, now, reload, notify, onNavigate }) {
  const monitors = adminData?.monitors || [];
  const sites = adminData?.sites || [];
  const channels = adminData?.notificationChannels || [];

  const [editingId, setEditingId] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [busyId, setBusyId] = useState("");

  const channelsById = useMemo(
    () => Object.fromEntries(channels.map((ch) => [ch.id, ch])),
    [channels],
  );
  const publicById = useMemo(
    () => Object.fromEntries(publicMonitors.map((m) => [m.id, m])),
    [publicMonitors],
  );

  const runningCount = monitors.filter((m) => m.enabled).length;
  const pausedCount = monitors.length - runningCount;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return monitors.filter((m) => {
      if (filter === "enabled" && !m.enabled) return false;
      if (filter === "paused" && m.enabled) return false;
      if (!q) return true;
      return String(m.name || "").toLowerCase().includes(q)
        || String(m.sourceAccountId || "").toLowerCase().includes(q)
        || String(m.siteName || m.baseUrl || "").toLowerCase().includes(q);
    });
  }, [monitors, filter, query]);

  const editingMonitor = useMemo(
    () => monitors.find((m) => m.id === editingId) || null,
    [monitors, editingId],
  );

  async function toggleEnabled(monitor) {
    setBusyId(`toggle:${monitor.id}`);
    try {
      await api.toggleMonitorEnabled(monitor.id, !monitor.enabled);
      notify("success", monitor.enabled ? `已暂停「${monitor.name}」` : `已启用「${monitor.name}」`);
      await reload();
    } catch (error) {
      notify("error", error.message);
    } finally {
      setBusyId("");
    }
  }

  async function checkNow(monitor) {
    setBusyId(`check:${monitor.id}`);
    try {
      await api.checkNow(monitor.id);
      notify("success", `「${monitor.name}」检查完成`);
      await reload();
    } catch (error) {
      notify("error", error.message);
    } finally {
      setBusyId("");
    }
  }

  async function extractSite(monitor) {
    setBusyId(`ext:${monitor.id}`);
    try {
      const res = await api.extractSiteFromMonitor(monitor.id);
      notify("success", `已提取为站点「${res.site.name}」`);
      await reload();
    } catch (error) {
      notify("error", error.message);
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="space-y-6 anim-rise">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--ink)]">监控任务</h1>
            <Badge variant="success" className="tabular-nums">{runningCount} 运行中</Badge>
            {pausedCount > 0 && <Badge variant="secondary" className="tabular-nums">{pausedCount} 已暂停</Badge>}
          </div>
          <p className="mt-1 text-xs text-[var(--ink-3)]">
            管理各 Codex 源账号的检测规则、站点关联、订阅重置联动与通知绑定。
          </p>
        </div>

        <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
          <Plus size={14} /> 新建监控
        </Button>
      </header>

      {monitors.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative w-56">
            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-3)]" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索任务、账号 ID 或站点…"
              className="h-8 pl-8 text-xs"
            />
          </div>
          <Segmented
            size="sm"
            label="任务筛选"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: `全部 (${monitors.length})` },
              { value: "enabled", label: `运行中 (${runningCount})` },
              { value: "paused", label: `已暂停 (${pausedCount})` },
            ]}
          />
        </div>
      )}

      {!monitors.length ? (
        <EmptyState
          icon={Activity}
          title="还没有监控任务"
          hint={sites.length ? "选择一个已配置的站点即可快速创建监控任务。" : "建议先到「站点管理」添加后端站点，再来创建监控任务。"}
          action={
            <div className="flex gap-2">
              {!sites.length && (
                <Button variant="outline" onClick={() => onNavigate("sites")}>去添加站点</Button>
              )}
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus size={14} /> 新建监控
              </Button>
            </div>
          }
        />
      ) : !filtered.length ? (
        <EmptyState
          icon={Search}
          title="没有匹配的监控任务"
          action={<Button variant="outline" onClick={() => { setQuery(""); setFilter("all"); }}>清除筛选</Button>}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((monitor) => {
            const pub = publicById[monitor.id];
            const state = accountState({ ...(pub || {}), ...monitor, candidates: pub?.candidates }, events, now, monitor);
            const boundChannels = (monitor.notificationChannelIds || []).map((id) => channelsById[id]).filter(Boolean);
            const credentialsReady = !monitor.siteMissing && monitor.baseUrl && monitor.sourceAccountId && monitor.authSecretConfigured && !monitor.authSecretInvalid;

            return (
              <Card key={monitor.id} className={cn(!monitor.enabled && "opacity-80")}>
                <CardHeader className="pb-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <AccountAvatar icon={monitor.icon} name={monitor.name} size="md" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate text-sm font-semibold text-[var(--ink)]">{monitor.name}</h3>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          #{monitor.sourceAccountId || "--"}
                        </Badge>
                        {monitor.dryRun && <Badge variant="warning" className="text-[10px]">预览模式</Badge>}
                        {monitor.siteMissing && (
                          <Badge variant="destructive" className="text-[10px]">
                            <AlertTriangle size={10} /> 站点失效
                          </Badge>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ink-3)]">
                        <span className="inline-flex items-center gap-1">
                          <Globe size={11} />
                          {monitor.siteName
                            ? `${(monitor.provider || "sub2api").toUpperCase()} · ${monitor.siteName}`
                            : monitor.baseUrl
                              ? `${(monitor.provider || "sub2api").toUpperCase()} · ${monitor.baseUrl}`
                              : "未配置连接"}
                        </span>
                        <span>窗口：{(monitor.monitorWindows || []).join(", ")}</span>
                        <span>间隔：{formatSeconds(monitor.pollIntervalSeconds)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    <Badge variant={state.tone === "bad" ? "destructive" : state.tone === "warn" ? "warning" : state.tone === "ok" ? "success" : "secondary"}>
                      <StatusDot tone={state.tone} />
                      {state.badge}
                    </Badge>
                    <Switch
                      checked={monitor.enabled}
                      disabled={busyId === `toggle:${monitor.id}`}
                      onChange={() => toggleEnabled(monitor)}
                      ariaLabel={`启用或暂停 ${monitor.name}`}
                    />
                  </div>
                </CardHeader>

                {(monitor.runtime?.lastError || boundChannels.length > 0 || monitor.hasLegacyInlineNotify || (!monitor.siteId && monitor.baseUrl && monitor.authSecretConfigured)) && (
                  <CardContent className="space-y-2 pt-0 pb-3">
                    {monitor.runtime?.lastError && (
                      <div className="rounded-lg border border-[var(--bad)]/25 bg-[var(--bad-soft)] px-3 py-1.5 font-mono text-[11px] text-[var(--bad)] break-all">
                        {monitor.runtime.lastError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5">
                      {boundChannels.map((ch) => (
                        <Badge key={ch.id} variant={monitor.notifyEnabled && ch.enabled ? "secondary" : "outline"} className="text-[10px]">
                          <Bell size={10} /> {ch.name}
                          {!ch.enabled && " (暂停)"}
                        </Badge>
                      ))}
                      {monitor.hasLegacyInlineNotify && (
                        <Badge variant="outline" className="text-[10px]">含旧版内联通知</Badge>
                      )}
                      {!monitor.siteId && monitor.baseUrl && monitor.authSecretConfigured && !monitor.authSecretInvalid && (
                        <Button
                          size="xs"
                          variant="outline"
                          busy={busyId === `ext:${monitor.id}`}
                          onClick={() => extractSite(monitor)}
                        >
                          <Unlink size={11} /> 转为复用站点
                        </Button>
                      )}
                    </div>
                  </CardContent>
                )}

                <CardFooter>
                  <span className="text-[11px] text-[var(--ink-3)]">
                    {monitor.runtime?.lastPollAt ? `上次检查 ${relative(monitor.runtime.lastPollAt, now)}` : "尚未执行检查"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={!credentialsReady || Boolean(busyId)}
                      busy={busyId === `check:${monitor.id}`}
                      onClick={() => checkNow(monitor)}
                    >
                      <Play size={12} /> 检查
                    </Button>
                    <Button size="xs" variant="outline" onClick={() => setEditingId(monitor.id)}>
                      <Sliders size={12} /> 配置 <ChevronRight size={12} />
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}

      {createOpen && (
        <CreateMonitorDialog
          open
          sites={sites}
          channels={channels}
          defaultIndex={monitors.length + 1}
          onClose={() => setCreateOpen(false)}
          onCreated={async (created) => {
            await reload();
            if (created && !created.enabled) setEditingId(created.id);
          }}
          onNavigate={onNavigate}
          notify={notify}
        />
      )}

      {editingMonitor && (
        <MonitorEditorDrawer
          key={editingMonitor.id}
          monitor={editingMonitor}
          sites={sites}
          channels={channels}
          publicMonitor={publicById[editingMonitor.id]}
          events={events}
          now={now}
          reload={reload}
          notify={notify}
          onClose={() => setEditingId(null)}
          onNavigate={onNavigate}
          onDeleted={() => setEditingId(null)}
        />
      )}
    </div>
  );
}
