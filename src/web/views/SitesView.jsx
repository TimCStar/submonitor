import { useMemo, useState } from "react";
import { AlertTriangle, Globe, Link2, Pencil, Plus, Server, Trash2, Unlink, Wifi } from "lucide-react";
import { api } from "../api.js";
import { relative } from "../format.js";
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
  Textarea,
} from "../components/ui.jsx";

function emptySiteForm() {
  return {
    id: null,
    name: "",
    provider: "sub2api",
    baseUrl: "",
    authType: "apiKey",
    authSecret: "",
    note: "",
    authSecretConfigured: false,
    authSecretInvalid: false,
    boundMonitorCount: 0,
  };
}

function SiteDialog({ open, initial, onClose, onSaved, notify }) {
  const [form, setForm] = useState(() => initial || emptySiteForm());
  const [saving, setSaving] = useState(false);

  const isEdit = Boolean(form.id);
  const lockProvider = isEdit && form.boundMonitorCount > 0;
  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        provider: form.provider,
        baseUrl: form.baseUrl,
        authType: form.authType,
        note: form.note,
      };
      if (form.authSecret) payload.authSecret = form.authSecret;

      if (isEdit) {
        const res = await api.updateSite(form.id, payload);
        notify("success", res.affectedMonitorIds?.length
          ? `站点已更新，已同步至 ${res.affectedMonitorIds.length} 个监控任务`
          : "站点已更新");
      } else {
        await api.createSite(payload);
        notify("success", "站点已创建");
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
      title={isEdit ? `编辑站点 · ${form.name}` : "添加后端站点"}
      subtitle="站点凭据使用主密钥加密落盘，可被多个监控任务复用。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>取消</Button>
          <Button variant="primary" type="submit" form="site-editor-form" busy={saving}>
            {isEdit ? "保存更改" : "创建站点"}
          </Button>
        </>
      }
    >
      <form id="site-editor-form" className="space-y-4" onSubmit={submit}>
        <Field label="后端类型" hint={lockProvider ? "已有监控绑定此站点，暂不支持切换后端类型。" : undefined}>
          <Segmented
            label="后端类型"
            value={form.provider}
            onChange={(value) => { if (!lockProvider) update("provider", value); }}
            options={[
              { value: "sub2api", label: "Sub2API" },
              { value: "cpr", label: "CPR" },
            ]}
          />
        </Field>

        <Field label="站点名称" htmlFor="site-name">
          <Input
            id="site-name"
            required
            maxLength={80}
            value={form.name}
            onChange={(e) => update("name", e.target.value)}
            placeholder={form.provider === "cpr" ? "例如 主力 CPR 节点" : "例如 生产 Sub2API"}
          />
        </Field>

        <Field label="服务地址 (Base URL)" htmlFor="site-url">
          <Input
            id="site-url"
            type="url"
            required
            value={form.baseUrl}
            onChange={(e) => update("baseUrl", e.target.value)}
            placeholder={form.provider === "cpr" ? "https://cpr.example.com" : "https://sub2api.example.com"}
            className="font-mono text-xs"
          />
        </Field>

        <Field label="认证方式">
          <Segmented
            label="认证方式"
            value={form.authType}
            onChange={(value) => update("authType", value)}
            options={[
              { value: "apiKey", label: "API Key" },
              { value: "jwt", label: "管理员 JWT" },
            ]}
          />
        </Field>

        <Field label="管理凭据" htmlFor="site-secret">
          <SecretInput
            id="site-secret"
            configured={form.authSecretConfigured}
            invalid={form.authSecretInvalid}
            value={form.authSecret}
            onChange={(e) => update("authSecret", e.target.value)}
            placeholder={isEdit ? "留空保持现有凭据不变" : "输入管理员 API Key 或 JWT"}
          />
        </Field>

        <Field label="备注（可选）" htmlFor="site-note">
          <Textarea
            id="site-note"
            maxLength={200}
            value={form.note}
            onChange={(e) => update("note", e.target.value)}
            placeholder="例如：香港机房主站点、管理员账户备注…"
          />
        </Field>
      </form>
    </Dialog>
  );
}

function CprTestDialog({ site, onClose, notify }) {
  const [accountId, setAccountId] = useState("");
  const [testing, setTesting] = useState(false);

  if (!site) return null;

  async function submit(e) {
    e.preventDefault();
    if (!accountId.trim()) return;
    setTesting(true);
    try {
      const res = await api.testSite(site.id, accountId.trim());
      notify("success", `连接正常，读取到 ${res.snapshots?.length ?? 0} 个额度窗口`);
      onClose();
    } catch (error) {
      notify("error", error.message);
    } finally {
      setTesting(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      maxWidth="sm"
      title={`测试 CPR 站点 · ${site.name}`}
      subtitle="该站点尚未绑定监控任务，请提供任意一个 CPR 账号 ID 用于读取测试。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={testing}>取消</Button>
          <Button variant="primary" type="submit" form="cpr-test-form" busy={testing} disabled={!accountId.trim()}>
            测试连接
          </Button>
        </>
      }
    >
      <form id="cpr-test-form" onSubmit={submit}>
        <Field label="CPR 账号 ID" htmlFor="cpr-test-account">
          <Input
            id="cpr-test-account"
            autoFocus
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            placeholder="acc_..."
            className="font-mono text-xs"
          />
        </Field>
      </form>
    </Dialog>
  );
}

export function SitesView({ adminData, now, reload, notify }) {
  const sites = adminData?.sites || [];
  const monitors = adminData?.monitors || [];
  const [editing, setEditing] = useState(null);
  const [cprTestSite, setCprTestSite] = useState(null);
  const [busyId, setBusyId] = useState("");

  const monitorsById = useMemo(
    () => Object.fromEntries(monitors.map((monitor) => [monitor.id, monitor])),
    [monitors],
  );

  const legacyMonitors = useMemo(
    () => monitors.filter((monitor) => !monitor.siteId && monitor.baseUrl && monitor.authSecretConfigured && !monitor.authSecretInvalid),
    [monitors],
  );

  const hasDuplicates = useMemo(
    () => sites.some((site) => Boolean(site.duplicateGroup)),
    [sites],
  );

  async function testSite(site) {
    if (site.provider === "cpr" && site.boundMonitorCount === 0) {
      setCprTestSite(site);
      return;
    }
    setBusyId(`test:${site.id}`);
    try {
      const res = await api.testSite(site.id);
      const summary = res.snapshots
        ? `读取到 ${res.snapshots.length} 个额度窗口`
        : `读取到 ${res.groupCount ?? 0} 个分组`;
      notify("success", `${site.name} 连接正常（${summary}）`);
    } catch (error) {
      notify("error", error.message);
    } finally {
      setBusyId("");
    }
  }

  async function deleteSite(site) {
    if (site.boundMonitorCount > 0) return;
    if (!window.confirm(`确定删除站点“${site.name}”吗？此操作无法撤销。`)) return;
    setBusyId(`del:${site.id}`);
    try {
      await api.deleteSite(site.id);
      notify("success", "站点已删除");
      await reload();
    } catch (error) {
      notify("error", error.message);
    } finally {
      setBusyId("");
    }
  }

  async function extractAllLegacy() {
    setBusyId("ext-all");
    try {
      const res = await api.extractLegacySites();
      notify("success", `已为 ${res.boundMonitorCount} 个监控绑定站点（新建 ${res.createdCount} 个，复用 ${res.reusedCount} 个）`);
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
      const res = await api.mergeDuplicateSites();
      notify("success", `已合并 ${res.mergedGroups} 组重复站点，清理 ${res.removedCount} 个重复项`);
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
          <h1 className="text-xl font-semibold tracking-tight text-[var(--ink)]">站点管理</h1>
          <p className="mt-1 text-xs text-[var(--ink-3)]">
            集中维护可复用的 Sub2API / CPR 后端站点与加密凭据，更新站点后自动生效于所有绑定的监控任务。
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setEditing(emptySiteForm())}>
          <Plus size={14} /> 添加站点
        </Button>
      </header>

      {legacyMonitors.length > 0 && (
        <div className="rounded-xl border border-[var(--warn)]/30 bg-[var(--warn-soft)] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 min-w-0">
              <Unlink size={16} className="mt-0.5 shrink-0 text-[var(--warn)]" />
              <div className="min-w-0">
                <h2 className="text-xs font-semibold text-[var(--ink)]">
                  发现 {legacyMonitors.length} 个监控仍使用独立连接配置
                </h2>
                <p className="mt-0.5 text-xs text-[var(--ink-2)]">
                  自动按站点地址与密钥去重归并，相同连接只生成一个可复用站点，无需重新输入密钥。
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              busy={busyId === "ext-all"}
              onClick={extractAllLegacy}
            >
              一键提取并合并旧连接
            </Button>
          </div>
        </div>
      )}

      {hasDuplicates && (
        <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-xs font-semibold text-[var(--ink)]">
                检测到配置完全相同的重复站点
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-2)]">
                可以将后端类型、地址、认证方式与密钥相同的站点自动合并，并无缝重绑关联监控。
              </p>
            </div>
            <Button
              size="sm"
              variant="primary"
              className="shrink-0"
              busy={busyId === "merge-dup"}
              onClick={mergeDuplicates}
            >
              一键合并重复站点
            </Button>
          </div>
        </div>
      )}

      {!sites.length ? (
        <EmptyState
          icon={Server}
          title="还没有配置后端站点"
          hint="添加一个 Sub2API 或 CPR 站点后，即可在多个监控任务中直接复用同一份地址和凭据。"
          action={
            <Button variant="primary" onClick={() => setEditing(emptySiteForm())}>
              <Plus size={14} /> 添加第一个站点
            </Button>
          }
        />
      ) : (
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sites.map((site) => {
            const boundNames = (site.boundMonitorIds || [])
              .map((id) => monitorsById[id]?.name)
              .filter(Boolean);

            return (
              <Card key={site.id} className="flex flex-col justify-between">
                <div>
                  <CardHeader className="pb-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Globe size={15} className="shrink-0 text-[var(--ink-3)]" />
                        <h3 className="truncate text-sm font-semibold text-[var(--ink)]">{site.name}</h3>
                      </div>
                      <p className="mt-1 truncate font-mono text-xs text-[var(--ink-3)]" title={site.baseUrl}>
                        {site.baseUrl}
                      </p>
                    </div>
                    <Badge variant={site.provider === "cpr" ? "info" : "secondary"} className="shrink-0 uppercase">
                      {site.provider}
                    </Badge>
                  </CardHeader>

                  <CardContent className="space-y-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline">
                        {site.authType === "jwt" ? "管理员 JWT" : "API Key"}
                      </Badge>
                      {site.duplicateGroup && (
                        <Badge variant="warning">重复配置</Badge>
                      )}
                      {site.authSecretInvalid ? (
                        <Badge variant="destructive">
                          <AlertTriangle size={11} /> 密钥解密失败
                        </Badge>
                      ) : site.authSecretConfigured ? (
                        <Badge variant="success">已保存密钥</Badge>
                      ) : (
                        <Badge variant="warning">未配置密钥</Badge>
                      )}
                    </div>

                    {site.note && (
                      <p className="text-xs text-[var(--ink-2)] line-clamp-2">{site.note}</p>
                    )}

                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/40 px-3 py-2 text-xs">
                      <div className="flex items-center justify-between text-[var(--ink-3)]">
                        <span className="inline-flex items-center gap-1">
                          <Link2 size={12} /> 绑定监控
                        </span>
                        <span className="font-semibold tabular-nums text-[var(--ink)]">{site.boundMonitorCount} 个</span>
                      </div>
                      {boundNames.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {boundNames.slice(0, 4).map((name) => (
                            <Badge key={name} variant="secondary" className="max-w-36 truncate text-[10px]">
                              {name}
                            </Badge>
                          ))}
                          {boundNames.length > 4 && (
                            <Badge variant="outline" className="text-[10px]">+{boundNames.length - 4}</Badge>
                          )}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </div>

                <CardFooter>
                  <span className="text-[11px] text-[var(--ink-3)]">更新于 {relative(site.updatedAt, now)}</span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="xs"
                      busy={busyId === `test:${site.id}`}
                      onClick={() => testSite(site)}
                    >
                      <Wifi size={12} /> 测试
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => setEditing({ ...site, authSecret: "" })}
                    >
                      <Pencil size={12} /> 编辑
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={site.boundMonitorCount > 0}
                      busy={busyId === `del:${site.id}`}
                      onClick={() => deleteSite(site)}
                      title={site.boundMonitorCount > 0 ? "仍有监控绑定此站点，无法删除" : "删除站点"}
                      className={site.boundMonitorCount === 0 ? "text-[var(--bad)] hover:bg-[var(--bad-soft)] hover:text-[var(--bad)]" : ""}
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
        <SiteDialog
          open
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={reload}
          notify={notify}
        />
      )}

      <CprTestDialog
        site={cprTestSite}
        onClose={() => setCprTestSite(null)}
        notify={notify}
      />
    </div>
  );
}
