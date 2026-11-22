import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, Eye, EyeOff, LoaderCircle, Minus, Plus, X } from "lucide-react";
import { cn } from "../lib/cn.js";
import { BrandIcon, resolveBrandIcon } from "./BrandIcons.jsx";

export function Spinner({ size = 14, className }) {
  return <LoaderCircle className={cn("animate-spin shrink-0", className)} size={size} aria-hidden="true" />;
}

export function StatusDot({ tone = "muted", pulse = false, className }) {
  const toneClass = {
    ok: "bg-[var(--ok)] text-[var(--ok)]",
    success: "bg-[var(--ok)] text-[var(--ok)]",
    warn: "bg-[var(--warn)] text-[var(--warn)]",
    warning: "bg-[var(--warn)] text-[var(--warn)]",
    bad: "bg-[var(--bad)] text-[var(--bad)]",
    destructive: "bg-[var(--bad)] text-[var(--bad)]",
    accent: "bg-[var(--accent)] text-[var(--accent)]",
    info: "bg-[var(--accent)] text-[var(--accent)]",
    busy: "bg-[var(--accent)] text-[var(--accent)]",
    muted: "bg-[var(--ink-3)] text-[var(--ink-3)]",
  }[tone] || "bg-[var(--ink-3)] text-[var(--ink-3)]";

  return (
    <span
      className={cn("inline-block size-2 rounded-full shrink-0", toneClass, pulse && "anim-pulse", className)}
      aria-hidden="true"
    />
  );
}

const BRAND_ICON_COLOR = {
  codex: "text-[#18181b] dark:text-[#fafafa]",
  claude: "text-[#d97757]",
  antigravity: "text-[#2563eb] dark:text-[#60a5fa]",
};

const BRAND_ICON_SIZES = {
  xs: 15,
  sm: 18,
  md: 22,
  lg: 26,
};

export function AccountAvatar({ icon = "auto", name = "", size = "md", className }) {
  const brand = resolveBrandIcon(icon, name);
  const boxClass = {
    xs: "size-5",
    sm: "size-6",
    md: "size-7",
    lg: "size-9",
  }[size] || "size-7";

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center shrink-0 select-none",
        BRAND_ICON_COLOR[brand] || BRAND_ICON_COLOR.codex,
        boxClass,
        className,
      )}
      aria-hidden="true"
    >
      <BrandIcon brand={brand} size={BRAND_ICON_SIZES[size] || 22} />
    </span>
  );
}

const BUTTON_VARIANTS = {
  primary: "bg-[var(--primary)] text-[var(--primary-fg)] hover:opacity-90 border border-transparent shadow-xs",
  secondary: "bg-[var(--surface-muted)] text-[var(--ink)] hover:bg-[var(--border)]/60 border border-transparent",
  outline: "bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-hover)] border border-[var(--border)] shadow-2xs",
  ghost: "bg-transparent text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] border border-transparent",
  destructive: "bg-[var(--bad)] text-white hover:opacity-90 border border-transparent shadow-xs",
  destructiveOutline: "bg-[var(--surface)] text-[var(--bad)] hover:bg-[var(--bad-soft)] border border-[var(--border)]",
};

const BUTTON_SIZES = {
  xs: "h-7 px-2.5 text-xs rounded-md gap-1.5",
  sm: "h-8 px-3 text-xs rounded-lg gap-1.5",
  md: "h-9 px-3.5 text-sm rounded-lg gap-2",
  icon: "size-8 rounded-lg p-0 justify-center",
  iconSm: "size-7 rounded-md p-0 justify-center",
};

export function Button({
  children,
  variant = "outline",
  size = "md",
  busy = false,
  loading = false,
  type = "button",
  className,
  disabled,
  ...props
}) {
  const isBusy = Boolean(busy || loading);
  return (
    <button
      type={type}
      disabled={Boolean(disabled || isBusy)}
      className={cn(
        "inline-flex items-center justify-center font-medium whitespace-nowrap transition-all duration-150 disabled:opacity-50",
        BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.outline,
        BUTTON_SIZES[size] || BUTTON_SIZES.md,
        className,
      )}
      {...props}
    >
      {isBusy && <Spinner size={size === "xs" || size === "sm" ? 12 : 14} />}
      {children}
    </button>
  );
}

export function Card({ children, className, interactive = false, ...props }) {
  return (
    <div
      className={cn(
        "min-w-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]",
        interactive && "transition-all duration-150 hover:border-[var(--border-strong)] hover:shadow-sm",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ children, className }) {
  return <div className={cn("flex items-start justify-between gap-3 px-4 pt-4 pb-3", className)}>{children}</div>;
}

export function CardTitle({ children, className }) {
  return <h3 className={cn("text-sm font-semibold tracking-tight text-[var(--ink)]", className)}>{children}</h3>;
}

export function CardDescription({ children, className }) {
  return <p className={cn("text-xs text-[var(--ink-3)]", className)}>{children}</p>;
}

export function CardContent({ children, className }) {
  return <div className={cn("px-4 pb-4", className)}>{children}</div>;
}

export function CardFooter({ children, className }) {
  return (
    <div className={cn("flex items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-2.5 text-xs text-[var(--ink-3)]", className)}>
      {children}
    </div>
  );
}

const BADGE_VARIANTS = {
  default: "bg-[var(--primary)] text-[var(--primary-fg)] border-transparent",
  secondary: "bg-[var(--surface-muted)] text-[var(--ink-2)] border-[var(--border)]",
  outline: "bg-transparent text-[var(--ink-2)] border-[var(--border)]",
  success: "bg-[var(--ok-soft)] text-[var(--ok)] border-transparent",
  ok: "bg-[var(--ok-soft)] text-[var(--ok)] border-transparent",
  warning: "bg-[var(--warn-soft)] text-[var(--warn)] border-transparent",
  warn: "bg-[var(--warn-soft)] text-[var(--warn)] border-transparent",
  destructive: "bg-[var(--bad-soft)] text-[var(--bad)] border-transparent",
  bad: "bg-[var(--bad-soft)] text-[var(--bad)] border-transparent",
  info: "bg-[var(--accent-soft)] text-[var(--accent)] border-transparent",
  accent: "bg-[var(--accent-soft)] text-[var(--accent)] border-transparent",
  muted: "bg-[var(--surface-muted)] text-[var(--ink-3)] border-transparent",
};

export function Badge({ children, variant = "secondary", className }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap",
        BADGE_VARIANTS[variant] || BADGE_VARIANTS.secondary,
        className,
      )}
    >
      {children}
    </span>
  );
}

export function ProgressBar({ value = 0, tone = "ok", className }) {
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));
  const fillClass = {
    ok: "bg-[var(--ok)]",
    success: "bg-[var(--ok)]",
    warn: "bg-[var(--warn)]",
    warning: "bg-[var(--warn)]",
    bad: "bg-[var(--bad)]",
    destructive: "bg-[var(--bad)]",
    accent: "bg-[var(--accent)]",
    muted: "bg-[var(--ink-3)]",
  }[tone] || "bg-[var(--ok)]";

  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]", className)} aria-hidden="true">
      <div
        className={cn("h-full rounded-full transition-all duration-300", fillClass)}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export function Input({ className, ...props }) {
  return (
    <input
      className={cn(
        "h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-3)] transition-colors",
        "hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }) {
  return (
    <textarea
      className={cn(
        "min-h-[76px] w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-3)] transition-colors",
        "hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, children, ...props }) {
  return (
    <select
      className={cn(
        "h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)] transition-colors",
        "hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function SecretInput({
  id,
  configured = false,
  invalid = false,
  cleared = false,
  onClear,
  value,
  onChange,
  placeholder,
  className,
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={cn("space-y-1.5", className)}>
      {(configured || cleared) && (
        <div className="flex items-center justify-between text-xs">
          {cleared ? (
            <span className="text-[var(--warn)]">保存后将清除已存密钥</span>
          ) : invalid ? (
            <span className="inline-flex items-center gap-1 text-[var(--bad)]">
              <AlertCircle size={12} /> 已保存的密钥无法解密，请重新输入
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[var(--ok)]">
              <Check size={12} /> 已加密保存
            </span>
          )}
          {configured && !cleared && !invalid && onClear && (
            <button type="button" onClick={onClear} className="text-xs text-[var(--ink-3)] hover:text-[var(--bad)] transition-colors">
              清除
            </button>
          )}
        </div>
      )}
      <div className="relative">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          value={value || ""}
          onChange={onChange}
          placeholder={placeholder || (configured && !cleared ? "留空则保持现有密钥不变" : "请输入密钥")}
          autoComplete="new-password"
          spellCheck={false}
          className="pr-9 font-mono text-xs"
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-7 items-center justify-center rounded-md text-[var(--ink-3)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
          aria-label={visible ? "隐藏密钥" : "显示密钥"}
        >
          {visible ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      </div>
    </div>
  );
}

export function Switch({ checked, onChange, disabled = false, id, ariaLabel }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent transition-colors duration-150",
        checked ? "bg-[var(--primary)]" : "bg-[var(--border-strong)]",
        disabled && "opacity-50",
      )}
    >
      <span
        className={cn(
          "pointer-events-none block size-4 rounded-full bg-[var(--surface)] shadow-xs transition-transform duration-150",
          checked ? "translate-x-4" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

export function ToggleRow({ checked, onChange, label, hint, disabled = false, className }) {
  const id = useId();
  return (
    <div className={cn("flex items-center justify-between gap-4 py-2", disabled && "opacity-50", className)}>
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <div className="text-sm font-medium text-[var(--ink)]">{label}</div>
        {hint && <div className="text-xs text-[var(--ink-3)]">{hint}</div>}
      </label>
      <Switch id={id} checked={checked} onChange={onChange} disabled={disabled} />
    </div>
  );
}

export function Field({ label, hint, error, htmlFor, children, className }) {
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      {label && (
        <label htmlFor={htmlFor} className="block text-xs font-medium text-[var(--ink-2)]">
          {label}
        </label>
      )}
      {children}
      {error && <p className="text-xs text-[var(--bad)]">{error}</p>}
      {hint && !error && <p className="text-xs text-[var(--ink-3)]">{hint}</p>}
    </div>
  );
}

export function Segmented({ options, value, onChange, label, multiple = false, size = "md", className }) {
  const isActive = (option) => (multiple ? (value || []).includes(option.value) : value === option.value);
  function choose(option) {
    if (!multiple) return onChange(option.value);
    const list = value || [];
    if (list.includes(option.value)) {
      if (list.length > 1) onChange(list.filter((item) => item !== option.value));
    } else {
      onChange([...list, option.value]);
    }
  }
  return (
    <div
      role={multiple ? "group" : "radiogroup"}
      aria-label={label}
      className={cn(
        "inline-flex flex-wrap items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1",
        className,
      )}
    >
      {options.map((option) => {
        const active = isActive(option);
        return (
          <button
            key={String(option.value)}
            type="button"
            role={multiple ? undefined : "radio"}
            aria-checked={multiple ? undefined : active}
            aria-pressed={multiple ? active : undefined}
            onClick={() => choose(option)}
            className={cn(
              "inline-flex items-center justify-center rounded-md font-medium transition-all duration-150 whitespace-nowrap",
              size === "sm" ? "h-7 px-2.5 text-xs" : "h-7.5 px-3 text-xs",
              active
                ? "bg-[var(--surface)] text-[var(--ink)] shadow-2xs border border-[var(--border)]/70"
                : "text-[var(--ink-2)] hover:text-[var(--ink)] border border-transparent",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div className={cn("flex items-center gap-1 border-b border-[var(--border)] overflow-x-auto", className)} role="tablist">
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.value)}
            className={cn(
              "relative inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors border-b-2 -mb-px",
              active
                ? "border-[var(--ink)] text-[var(--ink)]"
                : "border-transparent text-[var(--ink-3)] hover:text-[var(--ink)]",
            )}
          >
            {tab.label}
            {tab.badge !== undefined && tab.badge !== null && (
              <span className="rounded-full bg-[var(--surface-muted)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink-2)]">
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Stepper({ value, onChange, min = 1, max = 10, suffix = "", label }) {
  const number = Number(value) || min;
  return (
    <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)]" role="group" aria-label={label}>
      <button
        type="button"
        onClick={() => onChange(Math.max(min, number - 1))}
        disabled={number <= min}
        aria-label="减少"
        className="inline-flex size-8 items-center justify-center text-[var(--ink-2)] hover:bg-[var(--surface-muted)] disabled:opacity-40 rounded-l-lg"
      >
        <Minus size={14} />
      </button>
      <span className="min-w-14 px-2 text-center text-xs font-semibold tabular-nums text-[var(--ink)]">
        {number}{suffix}
      </span>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, number + 1))}
        disabled={number >= max}
        aria-label="增加"
        className="inline-flex size-8 items-center justify-center text-[var(--ink-2)] hover:bg-[var(--surface-muted)] disabled:opacity-40 rounded-r-lg"
      >
        <Plus size={14} />
      </button>
    </div>
  );
}

export function Drawer({ open, onClose, title, subtitle, headerExtra, children, footer, width = "md" }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const previous = document.activeElement;
    document.body.classList.add("no-scroll");
    requestAnimationFrame(() => ref.current?.focus());
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.classList.remove("no-scroll");
      previous?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  const widthClass = {
    sm: "max-w-md",
    md: "max-w-xl",
    lg: "max-w-2xl",
  }[width] || "max-w-xl";

  return createPortal(
    <div
      className="anim-fade fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
      onMouseDown={onClose}
    >
      <section
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
        className={cn(
          "anim-drawer relative flex h-dvh max-h-dvh w-full flex-col overflow-hidden border-l border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-panel)] outline-none",
          widthClass,
        )}
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--border)] px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-semibold tracking-tight text-[var(--ink)] truncate">{title}</h2>
              {headerExtra}
            </div>
            {subtitle && <p className="mt-0.5 text-xs text-[var(--ink-3)] truncate">{subtitle}</p>}
          </div>
          <Button variant="ghost" size="iconSm" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 py-4 overscroll-contain">{children}</div>
        {footer && (
          <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--surface)] px-5 py-3">
            {footer}
          </footer>
        )}
      </section>
    </div>,
    document.body,
  );
}

export function Dialog({ open, onClose, title, subtitle, children, footer, maxWidth = "md" }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const previous = document.activeElement;
    document.body.classList.add("no-scroll");
    requestAnimationFrame(() => ref.current?.focus());
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.classList.remove("no-scroll");
      previous?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  const maxWidthClass = {
    sm: "max-w-sm",
    md: "max-w-lg",
    lg: "max-w-2xl",
  }[maxWidth] || "max-w-lg";

  return createPortal(
    <div
      className="anim-fade fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      onMouseDown={onClose}
    >
      <section
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
        className={cn(
          "anim-dialog relative flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-panel)] outline-none",
          maxWidthClass,
        )}
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--border)] px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-[var(--ink)]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-[var(--ink-3)]">{subtitle}</p>}
          </div>
          <Button variant="ghost" size="iconSm" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 py-4 overscroll-contain">{children}</div>
        {footer && (
          <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--border)] px-5 py-3">
            {footer}
          </footer>
        )}
      </section>
    </div>,
    document.body,
  );
}

export function Skeleton({ lines = 3, className }) {
  return (
    <div className={cn("space-y-2.5 animate-pulse", className)} aria-busy="true" aria-label="加载中">
      {Array.from({ length: lines }, (_, index) => (
        <div
          key={index}
          className="h-3.5 rounded-md bg-[var(--surface-muted)]"
          style={{ width: `${Math.max(40, 92 - index * 14)}%` }}
        />
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, hint, action, className }) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)]/50 px-6 py-12 text-center",
        className,
      )}
    >
      {Icon && (
        <div className="mb-3 inline-flex size-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-3)]">
          <Icon size={18} />
        </div>
      )}
      <p className="text-sm font-semibold text-[var(--ink)]">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-xs text-[var(--ink-3)]">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Toast({ toast, onClose }) {
  if (!toast) return null;
  const isError = toast.kind === "error";
  return createPortal(
    <div className="fixed bottom-5 right-5 z-[60] max-w-sm anim-rise">
      <button
        type="button"
        onClick={onClose}
        role="status"
        className={cn(
          "flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium shadow-[var(--shadow-panel)]",
          isError
            ? "border-[var(--bad)]/30 bg-[var(--surface)] text-[var(--bad)]"
            : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]",
        )}
      >
        {isError ? <AlertCircle size={15} className="shrink-0 text-[var(--bad)]" /> : <Check size={15} className="shrink-0 text-[var(--ok)]" />}
        <span>{toast.message}</span>
      </button>
    </div>,
    document.body,
  );
}
