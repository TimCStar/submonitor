import { useMemo, useState } from "react";
import { Bell, BellRing, Mail, Pencil, Plus, Send, Smartphone, Trash2, Unlink, Webhook } from "lucide-react";
import { api } from "../api.js";
import { cn } from "../lib/cn.js";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  Dialog,
  EmptyState,
  Field,
  Input,
  SecretInput,
  Segmented,
  Select,
  Switch,
  ToggleRow,
} from "../components/ui.jsx";

const CHANNEL_TYPES = [
  { value: "telegram", label: "Telegram", icon: Send, hint: "Bot API 推送至指定群组或个人" },
  { value: "bark", label: "Bark", icon: Smartphone, hint: "iOS 端即时弹窗提醒" },
  { value: "email", label: "邮件 (SMTP)", icon: Mail, hint: "通过 SMTP 服务器发送邮件" },
  { value: "webhook", label: "Webhook", icon: Webhook, hint: "飞书 / 钉钉 / 企业微信 / Discord / JSON" },
];

const EVENT_OPTIONS = [
  { value: "reset", label: "重置确认", short: "重置" },
  { value: "usage_alert", label: "触顶预警", short: "预警" },
  { value: "exhausted", label: "额度耗尽", short: "耗尽" },
  { value: "action_failure", label: "动作失败", short: "失败" },
];

const WEBHOOK_FORMATS = [
  { value: "json", label: "通用 JSON" },
  { value: "feishu", label: "飞书机器人" },
  { value: "dingtalk", label: "钉钉机器人" },
  { value: "wecom", label: "企业微信" },
  { value: "discord", label: "Discord Webhook" },
];

function emptyChannelForm() {
  return {
    id: null,
    name: "",
    type: "telegram",
    enabled: true,
    isDefault: false,
    events: ["reset", "usage_alert", "exhausted", "action_failure"],
    config: {
      chatId: "",
      botToken: "",
      botTokenConfigured: false,
      botTokenInvalid: false,
      server: "",
      group: "SubMonitor",
      key: "",
      keyConfigured: false,
      keyInvalid: false,
      smtpHost: "",
      smtpPort: 465,
      smtpUser: "",
      smtpPass: "",
      smtpPassConfigured: false,
      smtpPassInvalid: false,
      clearSmtpPass: false,
      from: "",
      to: "",
      url: "",
      format: "json",
      secret: "",
      secretConfigured: false,
      secretInvalid: false,
      clearSecret: false,
    },
  };
}

function hydrateChannelForm(channel) {
  const base = emptyChannelForm();
  return {
    ...base,
    ...channel,
    config: {
      ...base.config,
      ...(channel.config || {}),
      botToken: "",
      key: "",
      smtpPass: "",
      secret: "",
      clearSmtpPass: false,
      clearSecret: false,
    },
  };
}

function channelSummary(channel) {
  const cfg = channel.config || {};
  if (channel.type === "telegram") return `Chat ID: ${cfg.chatId || "--"}`;
  if (channel.type === "bark") return `${cfg.server || "https://api.day.app"} · 分组 ${cfg.group || "SubMonitor"}`;
  if (channel.type === "email") return `${cfg.smtpHost || "--"}:${cfg.smtpPort || 465} → ${cfg.to || "--"}`;
  if (channel.type === "webhook") {
    const formatText = WEBHOOK_FORMATS.find((item) => item.value === cfg.format)?.label || cfg.format || "JSON";
    return `${formatText} · ${cfg.url || "--"}`;
  }
  return "--";
}

function ChannelDialog({ open, initial, onClose, onSaved, notify }) {
  const [form, setForm] = useState(() => initial || emptyChannelForm());
  const [saving, setSaving] = useState(false);

  const isEdit = Boolean(form.id);
  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const updateConfig = (key, value) => setForm((prev) => ({
    ...prev,
    config: { ...prev.config, [key]: value },
  }));

  function toggleEvent(eventValue) {
    const current = form.events || [];
    if (current.includes(eventValue)) {
      if (current.length > 1) update("events", current.filter((item) => item !== eventValue));
    } else {
      update("events", [...current, eventValue]);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const cfg = form.config;
      let typeConfig = {};
      if (form.type === "telegram") {
        typeConfig = { chatId: cfg.chatId, ...(cfg.botToken ? { botToken: cfg.botToken } : {}) };
      } else if (form.type === "bark") {
        typeConfig = { server: cfg.server, group: cfg.group, ...(cfg.key ? { key: cfg.key } : {}) };
      } else if (form.type === "email") {
        typeConfig = {
          smtpHost: cfg.smtpHost,
          smtpPort: Number(cfg.smtpPort || 465),
          smtpUser: cfg.smtpUser,
          from: cfg.from,
          to: cfg.to,
          ...(cfg.smtpPass ? { smtpPass: cfg.smtpPass } : {}),
          ...(cfg.clearSmtpPass ? { clearSmtpPass: true } : {}),
        };
      } else if (form.type === "webhook") {
        typeConfig = {
          url: cfg.url,
          format: cfg.format,
          ...(cfg.secret ? { secret: cfg.secret } : {}),
          ...(cfg.clearSecret ? { clearSecret: true } : {}),
        };
      }

      const payload = {
        name: form.name,
        type: form.type,
        enabled: form.enabled,
        isDefault: form.isDefault,
        events: form.events,
        config: typeConfig,
      };

      if (isEdit) {
        await api.updateNotificationChannel(form.id, payload);
        notify("success", "通知渠道已更新");
      } else {
        await api.createNotificationChannel(payload);
        notify("success", "通知渠道已创建");
      }
      await onSaved();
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
      title={isEdit ? `编辑渠道 · ${form.name}` : "添加通知渠道"}
      subtitle="渠道凭据加密保存，可在任意监控任务中多选复用。"
      maxWidth="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>取消</Button>
          <Button variant="primary" type="submit" form="channel-editor-form" busy={saving}>
            {isEdit ? "保存更改" : "创建渠道"}
          </Button>
        </>
      }
    >
      <form id="channel-editor-form" className="space-y-4" onSubmit={submit}>
        {!isEdit && (
          <Field label="渠道类型">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {CHANNEL_TYPES.map((item) => {
                const Icon = item.icon;
                const active = form.type === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => update("type", item.value)}
                    className={cn(
                      "flex min-w-0 items-start gap-2.5 rounded-xl border p-2.5 text-left transition-all",
                      active
                        ? "border-[var(--ink)] bg-[var(--surface-muted)]/60"
                        : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]",
                    )}
                  >
                    <Icon size={15} className={cn("mt-0.5 shrink-0", active ? "text-[var(--ink)]" : "text-[var(--ink-3)]")} />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[var(--ink)]">{item.label}</div>
                      <div className="mt-0.5 truncate text-[11px] text-[var(--ink-3)]">{item.hint}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </Field>
        )}

        <Field label="渠道名称" htmlFor="ch-name">
          <Input
            id="ch-name"
            required
            maxLength={80}
            value={form.name}
            onChange={(e) => update("name", e.target.value)}
            placeholder="例如 运维群推送"
          />
        </Field>

        {form.type === "telegram" && (
          <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3.5">
            <Field label="Bot Token" htmlFor="ch-tg-token">
              <SecretInput
                id="ch-tg-token"
                configured={form.config.botTokenConfigured}
                invalid={form.config.botTokenInvalid}
                value={form.config.botToken}
                onChange={(e) => updateConfig("botToken", e.target.value)}
              />
            </Field>
            <Field label="Chat ID" htmlFor="ch-tg-chat">
              <Input
                id="ch-tg-chat"
                required
                value={form.config.chatId}
                onChange={(e) => updateConfig("chatId", e.target.value)}
                placeholder="123456789 或 -100..."
                className="font-mono text-xs"
              />
            </Field>
          </div>
        )}

        {form.type === "bark" && (
          <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3.5">
            <Field label="设备 Key" htmlFor="ch-bark-key">
              <SecretInput
                id="ch-bark-key"
                configured={form.config.keyConfigured}
                invalid={form.config.keyInvalid}
                value={form.config.key}
                onChange={(e) => updateConfig("key", e.target.value)}
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="服务器地址" htmlFor="ch-bark-srv" hint="留空默认 https://api.day.app">
                <Input
                  id="ch-bark-srv"
                  value={form.config.server}
                  onChange={(e) => updateConfig("server", e.target.value)}
                  placeholder="https://api.day.app"
                  className="font-mono text-xs"
                />
              </Field>
              <Field label="通知分组" htmlFor="ch-bark-grp">
                <Input
                  id="ch-bark-grp"
                  value={form.config.group}
                  onChange={(e) => updateConfig("group", e.target.value)}
                  placeholder="SubMonitor"
                />
              </Field>
            </div>
          </div>
        )}

        {form.type === "email" && (
          <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="SMTP 服务器" htmlFor="ch-smtp-host" className="sm:col-span-2">
                <Input
                  id="ch-smtp-host"
                  required
                  value={form.config.smtpHost}
                  onChange={(e) => updateConfig("smtpHost", e.target.value)}
                  placeholder="smtp.example.com"
                />
              </Field>
              <Field label="端口" htmlFor="ch-smtp-port">
                <Input
                  id="ch-smtp-port"
                  type="number"
                  min="1"
                  max="65535"
                  value={form.config.smtpPort}
                  onChange={(e) => updateConfig("smtpPort", e.target.value)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="用户名" htmlFor="ch-smtp-user">
                <Input
                  id="ch-smtp-user"
                  value={form.config.smtpUser}
                  onChange={(e) => updateConfig("smtpUser", e.target.value)}
                  autoComplete="off"
                />
              </Field>
              <Field label="SMTP 密码" htmlFor="ch-smtp-pass">
                <SecretInput
                  id="ch-smtp-pass"
                  configured={form.config.smtpPassConfigured}
                  invalid={form.config.smtpPassInvalid}
                  cleared={form.config.clearSmtpPass}
                  value={form.config.smtpPass}
                  onChange={(e) => {
                    updateConfig("clearSmtpPass", false);
                    updateConfig("smtpPass", e.target.value);
                  }}
                  onClear={() => updateConfig("clearSmtpPass", true)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="发件人" htmlFor="ch-mail-from">
                <Input
                  id="ch-mail-from"
                  type="email"
                  value={form.config.from}
                  onChange={(e) => updateConfig("from", e.target.value)}
                  placeholder="monitor@example.com"
                />
              </Field>
              <Field label="收件人" htmlFor="ch-mail-to">
                <Input
                  id="ch-mail-to"
                  type="email"
                  required
                  value={form.config.to}
                  onChange={(e) => updateConfig("to", e.target.value)}
                  placeholder="you@example.com"
                />
              </Field>
            </div>
          </div>
        )}

        {form.type === "webhook" && (
          <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3.5">
            <Field label="Payload 格式" htmlFor="ch-wh-fmt">
              <Select
                id="ch-wh-fmt"
                value={form.config.format}
                onChange={(e) => updateConfig("format", e.target.value)}
              >
                {WEBHOOK_FORMATS.map((fmt) => (
                  <option key={fmt.value} value={fmt.value}>{fmt.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Webhook URL" htmlFor="ch-wh-url">
              <Input
                id="ch-wh-url"
                type="url"
                required
                value={form.config.url}
                onChange={(e) => updateConfig("url", e.target.value)}
                placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
                className="font-mono text-xs"
              />
            </Field>
            <Field label="Bearer Token 密钥（可选）" htmlFor="ch-wh-sec">
              <SecretInput
                id="ch-wh-sec"
                configured={form.config.secretConfigured}
                invalid={form.config.secretInvalid}
                cleared={form.config.clearSecret}
                value={form.config.secret}
                onChange={(e) => {
                  updateConfig("clearSecret", false);
                  updateConfig("secret", e.target.value);
                }}
                onClear={() => updateConfig("clearSecret", true)}
                placeholder="留空则不附加 Authorization 请求头"
              />
            </Field>
          </div>
        )}

        <Field label="订阅事件类型" hint="该渠道只接收被勾选的通知事件。">
          <div className="flex flex-wrap gap-1.5">
            {EVENT_OPTIONS.map((item) => {
              const active = (form.events || []).includes(item.value);
              return (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => toggleEvent(item.value)}
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "border-[var(--ink)] bg-[var(--primary)] text-[var(--primary-fg)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink-2)] hover:text-[var(--ink)]",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </Field>

        <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] px-3.5">
          <ToggleRow
            checked={form.enabled}
            onChange={(v) => update("enabled", v)}
            label="启用此渠道"
            hint="暂停后不会通过此渠道发送任何告警，但保留任务绑定。"
          />
          <ToggleRow
            checked={form.isDefault}
            onChange={(v) => update("isDefault", v)}
            label="新建监控时默认绑定"
            hint="引导创建新监控任务时自动勾选该渠道。"
          />
        </div>
      </form>
    </Dialog>
  );
}

export function NotificationsView({ adminData, reload, notify }) {
  const channels = adminData?.notificationChannels || [];
  const monitors = adminData?.monitors || [];
  const [editing, setEditing] = useState(null);
  const [busyId, setBusyId] = useState("");

  const legacyNotifyCount = useMemo(
    () => monitors.filter((monitor) => monitor.hasLegacyInlineNotify).length,
    [monitors],
  );
  const hasDuplicates = useMemo(
    () => channels.some((channel) => Boolean(channel.duplicateGroup)),
    [channels],
  );

  async function extractAllLegacy() {
    setBusyId("ext-legacy");
    try {
      const res = await api.extractLegacyNotificationChannels();
      notify("success", `已迁移 ${res.updatedMonitorCount} 个监控的通知配置（新建 ${res.createdCount} 个，复用 ${res.reusedCount} 个渠道）`);
      await reload();
    } catch (error) {
      notify("error", error.message);
    } finally {
      setBusyId("");
    }
  }

  async function mergeDuplicates() {
    setBusyId("merge-dup");
    try {
      const res = await api.mergeDuplicateNotificationChannels();
      notify("success", `已合并 ${res.mergedGroups} 组重复渠道，清理 ${res.removedCount} 个重复项`);
      await reload();
    } catch (error) {
      notify("error", error.message);
    } finally {
      setBusyId("");
    }
  }

  async function toggleEnabled(channel) {
    setBusyId(`toggle:${channel.id}`);
    try {
      await api.updateNotificationChannel(channel.id, { enabled: !channel.enabled });
      notify("success", channel.enabled ? `已暂停「${channel.name}」` : `已启用「${channel.name}」`);
      await reload();
    } catch (error) {
      notify("error", error.message);
    } finally {
      setBusyId("");
    }
  }

  async function testChannel(channel) {
    setBusyId(`test:${channel.id}`);
    try {
      await api.testNotificationChannel(channel.id);
      notify("success", `测试消息已通过「${channel.name}」发送`);
    } catch (error) {
      notify("error", error.message);
    } finally {
      setBusyId("");
    }
  }

  async function deleteChannel(channel) {
    const confirmText = channel.boundMonitorCount > 0
      ? `渠道“${channel.name}”当前绑定了 ${channel.boundMonitorCount} 个监控任务，删除后会自动从这些任务解除绑定。确认删除吗？`
      : `确定删除通知渠道“${channel.name}”吗？`;
    if (!window.confirm(confirmText)) return;
    setBusyId(`del:${channel.id}`);
    try {
      await api.deleteNotificationChannel(channel.id);
      notify("success", "通知渠道已删除");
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
          <h1 className="text-xl font-semibold tracking-tight text-[var(--ink)]">通知渠道</h1>
          <p className="mt-1 text-xs text-[var(--ink-3)]">
            独立管理 Telegram、Bark、邮件和 Webhook 推送渠道，支持按事件类型订阅与多任务复用。
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setEditing(emptyChannelForm())}>
          <Plus size={14} /> 添加渠道
        </Button>
      </header>

      {legacyNotifyCount > 0 && (
        <div className="rounded-xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 min-w-0">
              <Unlink size={16} className="mt-0.5 shrink-0 text-[var(--warn)]" />
              <div className="min-w-0">
                <h2 className="text-xs font-semibold text-[var(--ink)]">
                  发现 {legacyNotifyCount} 个监控包含旧版内联通知配置
                </h2>
                <p className="mt-0.5 text-xs text-[var(--ink-2)]">
                  可自动提取 Telegram / Bark / 邮件配置并去重合并为独立渠道，原启用的渠道将自动绑定到对应监控且清除旧内联开关。
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              busy={busyId === "ext-legacy"}
              onClick={extractAllLegacy}
            >
              一键提取并合并旧通知渠道
            </Button>
          </div>
        </div>
      )}

      {hasDuplicates && (
        <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-xs font-semibold text-[var(--ink)]">
                检测到配置完全相同的重复通知渠道
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-2)]">
                合并后会自动保留主渠道并将所有监控绑定归并到同一渠道，避免重复推送。
              </p>
            </div>
            <Button
              size="sm"
              variant="primary"
              className="shrink-0"
              busy={busyId === "merge-dup"}
              onClick={mergeDuplicates}
            >
              一键合并重复渠道
            </Button>
          </div>
        </div>
      )}

      {!channels.length ? (
        <EmptyState
          icon={Bell}
          title="还没有配置通知渠道"
          hint="创建一个可复用的通知渠道后，即可在各个监控任务中自由组合勾选。"
          action={
            <Button variant="primary" onClick={() => setEditing(emptyChannelForm())}>
              <Plus size={14} /> 添加第一个渠道
            </Button>
          }
        />
      ) : (
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {channels.map((channel) => {
            const typeMeta = CHANNEL_TYPES.find((item) => item.value === channel.type) || CHANNEL_TYPES[0];
            const Icon = typeMeta.icon;
            return (
              <Card key={channel.id} className={cn("flex flex-col justify-between", !channel.enabled && "opacity-75")}>
                <div>
                  <CardHeader className="pb-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--ink)]">
                        <Icon size={15} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="truncate text-sm font-semibold text-[var(--ink)]">{channel.name}</h3>
                          {channel.isDefault && <Badge variant="info" className="text-[10px]">默认</Badge>}
                          {channel.duplicateGroup && <Badge variant="warning" className="text-[10px]">重复</Badge>}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--ink-3)]">{typeMeta.label}</p>
                      </div>
                    </div>

                    <Switch
                      checked={channel.enabled}
                      disabled={busyId === `toggle:${channel.id}`}
                      onChange={() => toggleEnabled(channel)}
                      ariaLabel={`切换 ${channel.name} 状态`}
                    />
                  </CardHeader>

                  <CardContent className="space-y-3">
                    <p className="truncate rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/45 px-2.5 py-1.5 font-mono text-[11px] text-[var(--ink-2)]" title={channelSummary(channel)}>
                      {channelSummary(channel)}
                    </p>

                    <div className="flex flex-wrap gap-1">
                      {EVENT_OPTIONS.map((evt) => {
                        const active = (channel.events || []).includes(evt.value);
                        return (
                          <Badge key={evt.value} variant={active ? "secondary" : "outline"} className={!active ? "opacity-40" : ""}>
                            {evt.short}
                          </Badge>
                        );
                      })}
                    </div>
                  </CardContent>
                </div>

                <CardFooter>
                  <span className="text-[11px] tabular-nums text-[var(--ink-3)]">
                    绑定 {channel.boundMonitorCount} 个监控
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="xs"
                      busy={busyId === `test:${channel.id}`}
                      onClick={() => testChannel(channel)}
                    >
                      <BellRing size={12} /> 测试
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => setEditing(hydrateChannelForm(channel))}
                    >
                      <Pencil size={12} /> 编辑
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      busy={busyId === `del:${channel.id}`}
                      onClick={() => deleteChannel(channel)}
                      className="text-[var(--bad)] hover:bg-[var(--bad-soft)] hover:text-[var(--bad)]"
                    >
                      <Trash2 size={12} />
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            );
          })}
        </section>
      )}

      {editing && (
        <ChannelDialog
          open
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={reload}
          notify={notify}
        />
      )}
    </div>
  );
}
