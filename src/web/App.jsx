import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Bell,
  ClipboardList,
  Globe,
  History,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Sun,
} from "lucide-react";
import { api } from "./api.js";
import { cn } from "./lib/cn.js";
import { OverviewView } from "./views/OverviewView.jsx";
import { EventDrawer, RecordsView } from "./views/RecordsView.jsx";
import { MonitorsView } from "./views/MonitorsView.jsx";
import { SitesView } from "./views/SitesView.jsx";
import { NotificationsView } from "./views/NotificationsView.jsx";
import { AuditSecurityView } from "./views/AuditSecurityView.jsx";
import { Button, Dialog, Drawer, Field, Input, Skeleton, Toast } from "./components/ui.jsx";

const THEME_STORAGE_KEY = "submonitor-theme";
const THEME_COLORS = { light: "#f7f7f8", dark: "#09090b" };
const THEME_OPTIONS = [
  { value: "system", label: "系统", icon: Monitor },
  { value: "light", label: "浅色", icon: Sun },
  { value: "dark", label: "深色", icon: Moon },
];

const PAGES = {
  overview: "监控大盘",
  records: "重置记录",
  monitors: "监控任务",
  sites: "站点管理",
  notifications: "通知渠道",
  audit: "审计与安全",
};

const ROUTE_ALIASES = {
  now: "overview",
  settings: "monitors",
};

const ADMIN_PAGES = new Set(["monitors", "sites", "notifications", "audit"]);

function readTheme() {
  const value = window.localStorage.getItem(THEME_STORAGE_KEY);
  return THEME_OPTIONS.some((option) => option.value === value) ? value : "system";
}

function applyTheme(preference) {
  const resolved = preference === "system"
    ? (window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light")
    : preference;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLORS[resolved]);
}

function readPage() {
  const raw = window.location.hash.replace(/^#/, "");
  const mapped = ROUTE_ALIASES[raw] || raw;
  return PAGES[mapped] ? mapped : "overview";
}

function LoginDialog({ onClose, onAuthenticated }) {
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api.twoFactorPublicStatus()
      .then((result) => setNeedsCode(Boolean(result.enabled)))
      .catch(() => setNeedsCode(false));
  }, []);

  async function submit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await api.login(password, totp);
      await onAuthenticated();
    } catch (requestError) {
      if (requestError.code === "TWO_FACTOR_INVALID") setTotp("");
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      maxWidth="sm"
      title="管理员登录"
      subtitle="登录后可以管理监控任务、后端站点、通知渠道与审计安全。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>取消</Button>
          <Button variant="primary" type="submit" form="admin-login-form" busy={submitting} disabled={!password}>
            {submitting ? "正在验证…" : "登录"}
          </Button>
        </>
      }
    >
      <form id="admin-login-form" className="space-y-4" onSubmit={submit}>
        <Field label="管理员密码" htmlFor="login-password">
          <Input
            id="login-password"
            type="password"
            autoFocus
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {needsCode && (
          <Field label="身份验证器验证码" htmlFor="login-totp">
            <Input
              id="login-totp"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoComplete="one-time-code"
              placeholder="6 位数字"
              value={totp}
              onChange={(e) => setTotp(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="font-mono tracking-widest text-center"
            />
          </Field>
        )}
        {error && (
          <p className="rounded-lg border border-[var(--bad)]/30 bg-[var(--bad-soft)] px-3 py-2 text-xs text-[var(--bad)]" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function BrandMark() {
  return (
    <a href="#overview" className="inline-flex items-center gap-2.5 text-sm font-semibold tracking-tight text-[var(--ink)]">
      <span className="inline-flex size-7 items-center justify-center rounded-lg bg-[var(--primary)] text-[var(--primary-fg)]">
        <Activity size={15} />
      </span>
      <span>SubMonitor</span>
    </a>
  );
}

const PUBLIC_NAV = [
  { id: "overview", label: "监控大盘", icon: LayoutGrid },
  { id: "records", label: "重置记录", icon: History },
];

const ADMIN_NAV = [
  { id: "monitors", label: "监控任务", icon: Activity },
  { id: "sites", label: "站点管理", icon: Globe },
  { id: "notifications", label: "通知渠道", icon: Bell },
  { id: "audit", label: "审计与安全", icon: ClipboardList },
];

export default function App() {
  const [publicData, setPublicData] = useState(null);
  const [adminData, setAdminData] = useState(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [page, setPage] = useState(readPage);
  const [afterLogin, setAfterLogin] = useState(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState(readTheme);
  const [eventId, setEventId] = useState(null);
  const [toast, setToast] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const refreshTimer = useRef(null);
  const toastTimer = useRef(null);

  useEffect(() => {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return undefined;
    const update = () => { if (theme === "system") applyTheme("system"); };
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, [theme]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  const notify = useCallback((kind, message) => {
    clearTimeout(toastTimer.current);
    setToast({ kind, message });
    toastTimer.current = setTimeout(() => setToast(null), kind === "error" ? 6000 : 3200);
  }, []);

  const loadPublic = useCallback(async () => {
    const data = await api.publicDashboard();
    setPublicData(data);
    setNow(Date.now());
    return data;
  }, []);

  const loadAdmin = useCallback(async () => {
    const data = await api.adminDashboard();
    setAdminData(data);
    return data;
  }, []);

  const reloadAll = useCallback(async () => {
    await Promise.all([loadAdmin(), loadPublic()]);
  }, [loadAdmin, loadPublic]);

  useEffect(() => {
    loadPublic().catch((error) => notify("error", error.message));
    api.session()
      .then(async (session) => {
        setAuthenticated(session.authenticated);
        if (session.authenticated) await loadAdmin();
      })
      .catch(() => {});
  }, [loadAdmin, loadPublic, notify]);

  useEffect(() => {
    const stream = new EventSource("/api/public/stream");
    const refresh = () => {
      clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(() => void loadPublic().catch(() => {}), 200);
    };
    stream.addEventListener("refresh", refresh);
    return () => {
      clearTimeout(refreshTimer.current);
      stream.close();
    };
  }, [loadPublic]);

  useEffect(() => {
    if (!authenticated) return undefined;
    const stream = new EventSource("/api/stream");
    let timer = null;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void loadPublic().catch(() => {});
        void loadAdmin().catch(() => {});
      }, 200);
    };
    ["runtime", "snapshot", "event", "audit", "config", "quota-sharing", "sites", "notifications"]
      .forEach((type) => stream.addEventListener(type, refresh));
    return () => {
      clearTimeout(timer);
      stream.close();
    };
  }, [authenticated, loadAdmin, loadPublic]);

  const go = useCallback((next) => {
    const resolved = ROUTE_ALIASES[next] || next;
    setMenuOpen(false);
    if (ADMIN_PAGES.has(resolved) && !authenticated) {
      setAfterLogin(resolved);
      setLoginOpen(true);
      return;
    }
    setPage(resolved);
    if (window.location.hash !== `#${resolved}`) window.history.replaceState(null, "", `#${resolved}`);
    window.scrollTo({ top: 0 });
  }, [authenticated]);

  useEffect(() => {
    const onHash = () => go(readPage());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [go]);

  const effectivePage = ADMIN_PAGES.has(page) && !authenticated ? "overview" : page;
  useEffect(() => {
    document.title = effectivePage === "overview" ? "SubMonitor" : `${PAGES[effectivePage]} · SubMonitor`;
  }, [effectivePage]);

  async function loggedIn() {
    setAuthenticated(true);
    await reloadAll();
    setLoginOpen(false);
    const target = afterLogin || "monitors";
    setAfterLogin(null);
    setPage(target);
    window.history.replaceState(null, "", `#${target}`);
  }

  async function logout() {
    setMenuOpen(false);
    await api.logout().catch(() => {});
    setAuthenticated(false);
    setAdminData(null);
    if (ADMIN_PAGES.has(page)) {
      setPage("overview");
      window.history.replaceState(null, "", "#overview");
    }
    notify("success", "已退出管理后台");
  }

  const events = publicData?.events || [];
  const selectedEvent = useMemo(() => {
    if (!eventId) return null;
    const pub = events.find((event) => event.id === eventId);
    const full = adminData?.events?.find((event) => event.id === eventId);
    return full ? { ...pub, ...full, monitorName: pub?.monitorName || full.monitorName } : pub || null;
  }, [eventId, events, adminData]);

  const closeEvent = useCallback(() => setEventId(null), []);
  const openEvent = useCallback((event) => setEventId(event.id), []);

  function NavGroup({ title, items }) {
    return (
      <div className="space-y-1">
        <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
          {title}
        </div>
        {items.map((item) => {
          const Icon = item.icon;
          const active = effectivePage === item.id;
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              onClick={(e) => { e.preventDefault(); go(item.id); }}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                active
                  ? "bg-[var(--surface-muted)] text-[var(--ink)] font-semibold"
                  : "text-[var(--ink-2)] hover:bg-[var(--surface-muted)]/60 hover:text-[var(--ink)]",
              )}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon size={15} className={active ? "text-[var(--ink)]" : "text-[var(--ink-3)]"} />
                <span className="truncate">{item.label}</span>
              </span>
              {ADMIN_PAGES.has(item.id) && !authenticated && (
                <span className="text-[10px] text-[var(--ink-3)]">登录</span>
              )}
            </a>
          );
        })}
      </div>
    );
  }

  function ThemeSwitcher() {
    return (
      <div className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1">
        {THEME_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = theme === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setTheme(opt.value)}
              className={cn(
                "inline-flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium transition-all",
                active
                  ? "bg-[var(--surface)] text-[var(--ink)] shadow-2xs border border-[var(--border)]/60"
                  : "text-[var(--ink-3)] hover:text-[var(--ink)] border border-transparent",
              )}
            >
              <Icon size={11} />
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-[var(--border)] bg-[var(--surface)] lg:flex">
        <div className="flex h-14 items-center border-b border-[var(--border)] px-4">
          <BrandMark />
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4" aria-label="主导航">
          <NavGroup title="监控" items={PUBLIC_NAV} />
          <NavGroup title="管理后台" items={ADMIN_NAV} />
        </nav>

        <div className="space-y-3 border-t border-[var(--border)] p-3">
          <ThemeSwitcher />
          {authenticated ? (
            <Button variant="ghost" size="sm" className="w-full justify-start text-[var(--ink-2)]" onClick={logout}>
              <LogOut size={14} /> 退出管理后台
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-start"
              onClick={() => { setAfterLogin(null); setLoginOpen(true); }}
            >
              <LogIn size={14} /> 管理员登录
            </Button>
          )}
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border)] bg-[var(--surface)]/95 px-4 backdrop-blur-md lg:hidden">
        <BrandMark />
        <div className="flex items-center gap-2">
          {!authenticated && (
            <Button size="xs" variant="outline" onClick={() => { setAfterLogin(null); setLoginOpen(true); }}>
              <LogIn size={12} /> 登录
            </Button>
          )}
          <Button variant="ghost" size="iconSm" onClick={() => setMenuOpen(true)} aria-label="打开菜单">
            <Menu size={18} />
          </Button>
        </div>
      </header>

      {/* Main Content */}
      <main className="lg:pl-60 pb-20 lg:pb-12">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {!publicData ? (
            <div className="space-y-6">
              <Skeleton lines={2} />
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                <Skeleton lines={5} />
                <Skeleton lines={5} />
                <Skeleton lines={5} />
              </div>
            </div>
          ) : (
            <>
              {effectivePage === "overview" && (
                <OverviewView
                  data={publicData}
                  adminData={adminData}
                  now={now}
                  onOpenEvent={openEvent}
                  onShowRecords={() => go("records")}
                  onAdmin={() => go("monitors")}
                />
              )}
              {effectivePage === "records" && (
                <RecordsView
                  events={events}
                  monitors={publicData.monitors}
                  now={now}
                  onOpenEvent={openEvent}
                />
              )}
              {effectivePage === "monitors" && (
                adminData ? (
                  <MonitorsView
                    adminData={adminData}
                    publicMonitors={publicData.monitors}
                    events={events}
                    now={now}
                    reload={reloadAll}
                    notify={notify}
                    onNavigate={go}
                  />
                ) : <Skeleton lines={6} />
              )}
              {effectivePage === "sites" && (
                adminData ? (
                  <SitesView adminData={adminData} now={now} reload={reloadAll} notify={notify} />
                ) : <Skeleton lines={6} />
              )}
              {effectivePage === "notifications" && (
                adminData ? (
                  <NotificationsView adminData={adminData} reload={reloadAll} notify={notify} />
                ) : <Skeleton lines={6} />
              )}
              {effectivePage === "audit" && (
                <AuditSecurityView adminData={adminData} now={now} notify={notify} />
              )}
            </>
          )}
        </div>
      </main>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="移动端导航"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--border)] bg-[var(--surface)]/95 px-2 py-1.5 backdrop-blur-md lg:hidden"
      >
        {[
          { id: "overview", label: "大盘", icon: LayoutGrid },
          { id: "records", label: "记录", icon: History },
          { id: "monitors", label: "任务", icon: Activity },
          { id: "sites", label: "站点", icon: Globe },
          { id: "notifications", label: "通知", icon: Bell },
        ].map((item) => {
          const Icon = item.icon;
          const active = effectivePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => go(item.id)}
              className={cn(
                "flex flex-col items-center gap-0.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors",
                active ? "text-[var(--ink)]" : "text-[var(--ink-3)]",
              )}
            >
              <Icon size={16} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Drawer Menu */}
      <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} title="导航菜单" width="sm">
        <div className="space-y-6">
          <NavGroup title="监控" items={PUBLIC_NAV} />
          <NavGroup title="管理后台" items={ADMIN_NAV} />
          <div className="space-y-3 border-t border-[var(--border)] pt-4">
            <div className="text-xs font-medium text-[var(--ink-3)]">外观主题</div>
            <ThemeSwitcher />
            {authenticated ? (
              <Button variant="outline" size="sm" className="w-full justify-start" onClick={logout}>
                <LogOut size={14} /> 退出管理后台
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                className="w-full justify-start"
                onClick={() => { setMenuOpen(false); setAfterLogin(null); setLoginOpen(true); }}
              >
                <LogIn size={14} /> 管理员登录
              </Button>
            )}
          </div>
        </div>
      </Drawer>

      {loginOpen && <LoginDialog onClose={() => setLoginOpen(false)} onAuthenticated={loggedIn} />}
      <EventDrawer event={selectedEvent} onClose={closeEvent} now={now} />
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
