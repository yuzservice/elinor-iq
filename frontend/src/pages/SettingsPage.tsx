import { useEffect, useState } from "react";
import { JalaliRangeField } from "../components/JalaliDatePicker";
import { Badge, Button, Input, PageHeader, Select, ThemeSwitch, TypographySwitch } from "../components/ui";
import { ErrorState, Skeleton } from "../components/Table";
import { TargetsPanel } from "../features/home/TargetsPanel";
import { toFaDigits, toJalaliParts } from "../lib/dates";
import { useApi } from "../hooks/useApi";
import { useAuth } from "../hooks/useAuth";
import { DEFAULT_BRANDING, publishBranding, useBranding, type BrandingConfig } from "../lib/branding";
import { formatDate, formatDateTime, formatNumber } from "../lib/format";
import { ApiError } from "../services/api";
import { systemService, type PanelAdmin } from "../services/system";
import type { SystemStatus } from "../types";

const STORE_BRANCHES = [
  { id: "online", label: "اینترنتی", color: "var(--ch-online)" },
  { id: "sari", label: "ساری", color: "var(--ch-sari)" },
  { id: "gorgan", label: "گرگان", color: "var(--ch-gorgan)" },
];

const ROLE_OPTIONS = [
  { key: "super_admin", label: "سوپر ادمین" },
  { key: "admin", label: "ادمین" },
  { key: "manager", label: "مدیر" },
  { key: "sales_staff", label: "کارمند فروش" },
  { key: "store_staff", label: "کارمند فروشگاه حضوری" },
  { key: "sales_agent", label: "کارشناس تماس" },
  { key: "content", label: "تیم محتوا (پالس)" },
];

const MENU_LIST = [
  { key: "home", label: "فروش" },
  { key: "customers", label: "مشتریان" },
  { key: "products", label: "محصولات" },
  { key: "store", label: "فروشگاه" },
  { key: "calls", label: "مرکز تماس" },
  { key: "pulse", label: "پالس" },
  { key: "settings", label: "تنظیمات" },
];

const ROLE_MENUS: Record<string, string[]> = {
  super_admin: ["home", "customers", "products", "store", "calls", "pulse", "settings"],
  admin: ["home", "customers", "products", "store", "calls", "pulse", "settings"],
  manager: ["home", "customers", "products", "store", "calls", "settings"],
  sales_staff: ["home", "customers", "products", "store"],
  store_staff: ["store"],
  sales_agent: ["calls"],
  content: ["pulse"],
};

type SettingsTab = "sync" | "targets" | "admins" | "account";

function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function accountRoleLabel(role?: string) {
  if (role === "super_admin") return "سوپر ادمین";
  if (role === "admin") return "ادمین";
  if (role === "manager") return "مدیر";
  if (role === "sales_agent") return "کارشناس تماس";
  if (role === "sales_staff") return "کارمند فروش";
  if (role === "store_staff") return "کارمند فروشگاه حضوری";
  if (role === "content") return "تیم محتوا (پالس)";
  if (role === "analyst") return "تحلیلگر";
  if (role === "staff") return "کارمند";
  return role || "—";
}

function RoleMenuBadges({ role }: { role: string }) {
  const keys = ROLE_MENUS[role] ?? [];
  if (!keys.length) return <span className="text-xs text-faint">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {MENU_LIST.filter((m) => keys.includes(m.key)).map((m) => (
        <Badge key={m.key} tone={m.key === "settings" ? "accent" : "neutral"}>
          {m.label}
        </Badge>
      ))}
    </div>
  );
}

export function SettingsPage() {
  const { user } = useAuth();
  const canManage = Boolean(user?.can_manage_platform);
  const canEditTargets = ["super_admin", "admin", "manager"].includes(user?.role ?? "");
  const { data, loading, error, setData, setError } = useApi(() => systemService.status(), []);

  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    typeof window !== "undefined" && window.location.hash === "#targets" ? "targets" : "sync",
  );
  const [syncing, setSyncing] = useState(false);
  const [exportingLevels, setExportingLevels] = useState(false);
  const [levelsMessage, setLevelsMessage] = useState("");
  const [mappingOpen, setMappingOpen] = useState(false);
  const [savingMapping, setSavingMapping] = useState(false);
  const [mappingMessage, setMappingMessage] = useState("");
  const [levelMapDraft, setLevelMapDraft] = useState<{
    online: Record<string, string>;
    pos: Record<string, string>;
    no_purchase: string;
  } | null>(null);
  const [message, setMessage] = useState("");
  const [posFrom, setPosFrom] = useState("2026-09-12");
  const [posTo, setPosTo] = useState(todayIso);
  const [branches, setBranches] = useState<string[]>(STORE_BRANCHES.map((branch) => branch.id));
  const [coverage, setCoverage] = useState<SystemStatus["sync"]["week"] | null>(null);
  const [coverageLoading, setCoverageLoading] = useState(false);
  const [coverageError, setCoverageError] = useState("");

  const [apiBase, setApiBase] = useState("https://api.elinorboutique.com/v1");
  const [apiUsername, setApiUsername] = useState("");
  const [apiPassword, setApiPassword] = useState("");
  const [apiMessage, setApiMessage] = useState("");
  const [savingApi, setSavingApi] = useState(false);

  const [admins, setAdmins] = useState<PanelAdmin[]>([]);
  const [adminMessage, setAdminMessage] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newRole, setNewRole] = useState("admin");
  const [newPassword, setNewPassword] = useState("");
  const [savingAdmin, setSavingAdmin] = useState(false);

  const [editingUser, setEditingUser] = useState<PanelAdmin | null>(null);
  const [editRole, setEditRole] = useState("admin");
  const [editPassword, setEditPassword] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState("");
  const currentBranding = useBranding();
  const [brandDraft, setBrandDraft] = useState<BrandingConfig>(currentBranding);
  const [savingBrand, setSavingBrand] = useState(false);
  const [brandMessage, setBrandMessage] = useState("");

  useEffect(() => {
    setBrandDraft(currentBranding);
  }, [currentBranding]);

  useEffect(() => {
    if (!data || !canManage) return;
    if (data.api.base_url) setApiBase(data.api.base_url);
    if (data.api.username) setApiUsername(data.api.username);
    if (data.levels_export?.mapping && !levelMapDraft) {
      const m = data.levels_export.mapping;
      setLevelMapDraft({
        online: Object.fromEntries(Object.entries(m.online || {}).map(([k, v]) => [k, String(v)])),
        pos: Object.fromEntries(Object.entries(m.pos || {}).map(([k, v]) => [k, String(v)])),
        no_purchase: m.no_purchase != null ? String(m.no_purchase) : "",
      });
    }
  }, [canManage, data, levelMapDraft]);

  useEffect(() => {
    if (!canManage) return;
    systemService.admins().then((payload) => setAdmins(payload.results)).catch(() => setAdmins([]));
  }, [canManage]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      systemService
        .status()
        .then((next) => {
          setData(next);
          setError(false);
        })
        .catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [setData, setError]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setCreateOpen(false);
        setEditingUser(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function stopSync() {
    setSyncing(true);
    setMessage("");
    try {
      const result = await systemService.stopSync();
      setMessage(result.message || "همگام‌سازی متوقف شد.");
      setData(await systemService.status());
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "توقف همگام‌سازی انجام نشد.");
    } finally {
      setSyncing(false);
    }
  }

  async function syncNow() {
    setSyncing(true);
    setMessage("");
    try {
      const result = await systemService.syncNow();
      setMessage(result.message || "همگام‌سازی آغاز شد. این کار ممکن است چند دقیقه طول بکشد.");
      setData(await systemService.status());
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "دریافت اطلاعات با خطا مواجه شد.");
    } finally {
      setSyncing(false);
    }
  }

  async function showRangeStatus() {
    if (!posFrom || !posTo) {
      setCoverageError("تاریخ شروع و پایان را انتخاب کنید.");
      return;
    }
    setCoverageLoading(true);
    setCoverageError("");
    try {
      setCoverage(await systemService.syncCoverage(posFrom, posTo));
    } catch (err) {
      setCoverageError(err instanceof ApiError ? err.message : "وضعیت این بازه دریافت نشد.");
    } finally {
      setCoverageLoading(false);
    }
  }

  async function syncPosRange(force = false) {
    if (!posFrom || !posTo) {
      setMessage("تاریخ شروع و پایان را انتخاب کنید.");
      return;
    }
    if (!branches.length) {
      setMessage("حداقل یک شعبه را انتخاب کنید.");
      return;
    }
    setSyncing(true);
    setMessage("");
    try {
      const result = await systemService.syncPosRange({ from: posFrom, to: posTo, branches, force });
      setMessage(result.message || "همگام‌سازی فروشگاه‌ها برای این بازه آغاز شد. اگر متوقف شد، همین بازه را دوباره بزنید.");
      setData(await systemService.status());
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "همگام‌سازی این بازه انجام نشد.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleCreateAdmin(event: React.FormEvent) {
    event.preventDefault();
    setSavingAdmin(true);
    setAdminMessage("");
    try {
      await systemService.createAdmin({ username: newUsername.trim(), password: newPassword, role: newRole });
      setNewUsername("");
      setNewPassword("");
      setCreateOpen(false);
      setAdminMessage("کاربر جدید با موفقیت ساخته شد.");
      const payload = await systemService.admins();
      setAdmins(payload.results);
    } catch (err) {
      setAdminMessage(err instanceof ApiError ? err.message : "ساخت کاربر انجام نشد. نام کاربری تکراری یا رمز کوتاه است.");
    } finally {
      setSavingAdmin(false);
    }
  }

  async function handleEditAdmin(event: React.FormEvent) {
    event.preventDefault();
    if (!editingUser) return;
    setSavingEdit(true);
    setEditError("");
    try {
      const body: { role?: string; password?: string } = { role: editRole };
      if (editPassword.trim()) body.password = editPassword;
      const updated = await systemService.updateAdmin(editingUser.id, body);
      setAdmins((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setEditingUser(null);
      setEditPassword("");
      setAdminMessage(`تغییرات کاربر «${updated.username}» ذخیره شد.`);
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : "ذخیره تغییرات انجام نشد.");
    } finally {
      setSavingEdit(false);
    }
  }

  if (loading) return <Skeleton className="h-96" />;
  if (error || !data) {
    return (
      <ErrorState
        onRetry={() => {
          setError(false);
          systemService.status().then(setData).catch(() => setError(true));
        }}
      />
    );
  }

  const tabs: { key: SettingsTab; label: string; badge?: string }[] = [
    { key: "sync", label: "همگام‌سازی و API", badge: data.api.configured ? "متصل" : "تنظیم نشده" },
    ...(canEditTargets ? [{ key: "targets" as const, label: "تارگت‌های فروش" }] : []),
    ...(canManage ? [{ key: "admins" as const, label: "ادمین‌ها و دسترسی", badge: toFaDigits(admins.length) }] : []),
    { key: "account", label: "حساب کاربری و ظاهر" },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="تنظیمات"
        description="مدیریت همگام‌سازی، اتصال API، تارگت‌های فروش، دسترسی کاربران و ظاهر پنل."
        actions={
          <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs text-muted shadow-soft">
            <span className={`h-2 w-2 rounded-full ${data.sync.running ? "bg-accent pulse-glow" : "bg-sage"}`} />
            <span>آخرین همگام‌سازی: {formatDateTime(data.sync.last_success_at)}</span>
          </div>
        }
      />

      {/* Segmented Pill Tabs */}
      <nav
        aria-label="بخش‌های تنظیمات"
        className="flex flex-wrap items-center justify-between gap-2 rounded-[22px] border border-line bg-surface p-1.5 shadow-soft sm:rounded-full"
      >
        <div className="flex flex-wrap gap-1" role="tablist">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-full px-4 text-[12.5px] font-semibold transition-all ${
                  active
                    ? "bg-accent text-on-accent shadow-md shadow-accent/25"
                    : "text-muted hover:bg-hover hover:text-ink"
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] tabular ${
                      active ? "bg-white/20 text-white" : "bg-elevated text-muted"
                    }`}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <span className="hidden px-3 text-[11.5px] text-faint md:inline">
          {canManage ? "دسترسی کامل سوپر ادمین" : accountRoleLabel(user?.role)}
        </span>
      </nav>

      {/* ==================== TAB 1: SYNC & API ==================== */}
      {activeTab === "sync" ? (
        <div className="space-y-4">
          <SyncHeroCard
            sync={data.sync}
            running={data.sync.running}
            syncing={syncing}
            onSyncNow={syncNow}
            onStop={stopSync}
          />

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(300px,1fr)]">
            {/* Coverage & Range Sync */}
            <section className="bento-card glass-rim space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-bold text-ink">پوشش همگام‌سازی شعب</h2>
                  <p className="mt-0.5 text-xs text-muted">بررسی تطبیق تعداد فروش ذخیره‌شده با API الینور در هر روز</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone="sage">تأیید شده</Badge>
                  <Badge tone="rose">اختلاف</Badge>
                  <Badge tone="warning">نیمه‌کاره</Badge>
                  <Badge tone="accent">باز</Badge>
                </div>
              </div>

              {/* Range & Branches Toolbar */}
              <div className="space-y-3 rounded-2xl border border-line bg-elevated p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <JalaliRangeField
                    from={posFrom}
                    to={posTo}
                    onChange={({ from, to }) => {
                      setPosFrom(from);
                      setPosTo(to);
                    }}
                  />
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="شعبه‌های همگام‌سازی">
                    {STORE_BRANCHES.map((branch) => {
                      const active = branches.includes(branch.id);
                      return (
                        <button
                          key={branch.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setBranches((current) =>
                              current.includes(branch.id)
                                ? current.filter((id) => id !== branch.id)
                                : [...current, branch.id],
                            )
                          }
                          className={`glass-pill inline-flex min-h-[34px] cursor-pointer items-center gap-2 px-3 text-xs font-medium ${
                            active ? "active" : ""
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ background: active ? "#ffffff" : branch.color }}
                          />
                          <span>{branch.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="ghost" onClick={showRangeStatus} disabled={coverageLoading || !posFrom || !posTo}>
                      {coverageLoading ? "در حال خواندن وضعیت..." : "نمایش وضعیت این بازه"}
                    </Button>
                    {coverage ? (
                      <Button
                        variant="quiet"
                        onClick={() => {
                          setCoverage(null);
                          setCoverageError("");
                        }}
                      >
                        هفت روز اخیر
                      </Button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="ghost"
                      onClick={() => syncPosRange(true)}
                      disabled={syncing || data.sync.running || !posFrom || !posTo}
                    >
                      اجرای دوباره این بازه
                    </Button>
                    <Button
                      onClick={() => syncPosRange(false)}
                      disabled={syncing || data.sync.running || !posFrom || !posTo}
                    >
                      {data.sync.running || syncing ? "در حال همگام‌سازی..." : "همگام‌سازی این بازه"}
                    </Button>
                  </div>
                </div>
              </div>

              {message ? <p className="text-xs text-muted">{message}</p> : null}
              {coverageError ? <p className="text-xs text-rose">{coverageError}</p> : null}

              <CoverageTable report={coverage ?? data.sync.week} custom={Boolean(coverage)} />

              <p className="text-xs leading-6 text-faint">
                تأیید شده یعنی تعداد ذخیره‌شده با تعداد سفارش‌هایی که API برای همان روز و شعبه برگردانده برابر است. همگام‌سازی ساعتی به‌طور خودکار امروز و دیروز را می‌خواند و هر روزِ غیرتأییدشده (اختلاف، نیمه‌کاره یا خوانده‌نشده) در ۳۰ روز گذشته را دوباره بررسی می‌کند. همچنین شب‌ها ۷ روز اخیر برای ثبت تغییرات و ویرایش‌های بعدی بازخوانی می‌شود. روزهای قدیمی‌تر فقط با همگام‌سازی دستی همان بازه به‌روز می‌شوند.
              </p>
            </section>

            {/* Right Column: API Connection + Backup & System */}
            <aside className="space-y-4">
              <section className="bento-card glass-rim space-y-3 p-5 sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-bold text-ink">اتصال API الینور</h2>
                  <Badge tone={data.api.configured ? "sage" : "warning"}>
                    {data.api.configured ? "پیکربندی شده" : "تنظیم نشده"}
                  </Badge>
                </div>
                {canManage ? (
                  <form
                    className="space-y-3"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      setSavingApi(true);
                      setApiMessage("");
                      try {
                        await systemService.saveApi({
                          base_url: apiBase.trim(),
                          username: apiUsername.trim(),
                          password: apiPassword,
                        });
                        setApiPassword("");
                        setApiMessage("اتصال API ذخیره شد.");
                        setData(await systemService.status());
                      } catch {
                        setApiMessage("ذخیره اتصال API انجام نشد.");
                      } finally {
                        setSavingApi(false);
                      }
                    }}
                  >
                    <Input className="ltr-iso" value={apiBase} onChange={(e) => setApiBase(e.target.value)} placeholder="آدرس API" />
                    <Input className="ltr-iso" value={apiUsername} onChange={(e) => setApiUsername(e.target.value)} placeholder="نام کاربری API" />
                    <Input
                      type="password"
                      value={apiPassword}
                      onChange={(e) => setApiPassword(e.target.value)}
                      placeholder={data.api.password_set ? "رمز جدید؛ خالی یعنی رمز فعلی بماند" : "رمز API"}
                    />
                    <div className="flex items-center justify-between gap-3">
                      <Button type="submit" disabled={savingApi}>
                        {savingApi ? "در حال ذخیره..." : "ذخیره اتصال"}
                      </Button>
                      <span className="text-[11px] text-faint">رمز نمایش داده نمی‌شود</span>
                    </div>
                    {apiMessage ? <p className="text-xs text-muted">{apiMessage}</p> : null}
                  </form>
                ) : (
                  <p className="text-xs text-faint">تنظیم اتصال API فقط برای سوپر ادمین است.</p>
                )}
              </section>

              <section className="bento-card glass-rim space-y-3 p-5 sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-bold text-ink">ارسال سطح مشتریان به الینور</h2>
                  <Badge
                    tone={
                      !data.levels_export?.configured
                        ? "warning"
                        : data.levels_export.running
                          ? "accent"
                          : "sage"
                    }
                  >
                    {!data.levels_export?.configured
                      ? "تنظیم نشده"
                      : data.levels_export.running
                        ? "در حال اجرا"
                        : `هر ${toFaDigits(data.levels_export.interval_days || 60)} روز`}
                  </Badge>
                </div>
                <p className="text-xs leading-6 text-muted">
                  سطوح محاسبه‌شده در IQ به‌صورت خودکار هر {toFaDigits(data.levels_export?.interval_days || 60)} روز یک‌بار برای سایت الینور ارسال می‌شود و از اینجا می‌توانید دستی نیز اجرا کنید.
                </p>
                <div className="pt-1">
                  <Field
                    label="آخرین ارسال موفق"
                    value={data.levels_export?.last_success_at ? formatDateTime(data.levels_export.last_success_at) : "—"}
                  />
                  <Field
                    label="ارسال خودکار بعدی"
                    value={data.levels_export?.next_due_at ? formatDateTime(data.levels_export.next_due_at) : "—"}
                  />
                  <Field
                    label="نتیجه آخرین اجرا"
                    value={
                      data.levels_export?.running && (data.levels_export?.total_batches || 0) > 0
                        ? `دسته ${toFaDigits(data.levels_export.batches || 0)} از ${toFaDigits(data.levels_export.total_batches || 0)} · ${toFaDigits(data.levels_export.updated_count || 0)} آپدیت`
                        : data.levels_export?.last_status
                          ? `${toFaDigits(data.levels_export.updated_count || 0)} آپدیت · ${toFaDigits(data.levels_export.errors_count || 0)} خطا`
                          : "—"
                    }
                  />
                </div>
                {data.levels_export?.error ? (
                  <p className="text-xs text-rose">{data.levels_export.error}</p>
                ) : null}
                {canManage ? (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        disabled={exportingLevels || !data.levels_export?.configured || data.levels_export?.running}
                        onClick={async () => {
                          setExportingLevels(true);
                          setLevelsMessage("");
                          try {
                            const res = await systemService.exportCustomerLevels();
                            setLevelsMessage(res.message || "ارسال سطح مشتریان آغاز شد.");
                            setData(await systemService.status());
                          } catch (err) {
                            setLevelsMessage(
                              err instanceof ApiError ? err.message : "شروع ارسال سطح مشتریان انجام نشد.",
                            );
                          } finally {
                            setExportingLevels(false);
                          }
                        }}
                      >
                        {exportingLevels || data.levels_export?.running
                          ? "در حال ارسال سطح مشتریان..."
                          : data.levels_export?.has_checkpoint
                            ? "ادامه ارسال سطح مشتریان"
                            : "ارسال دستی سطح مشتریان"}
                      </Button>
                      <Button
                        variant="ghost"
                        type="button"
                        onClick={() => {
                          setMappingOpen((v) => !v);
                          setMappingMessage("");
                        }}
                      >
                        {mappingOpen ? "بستن تنظیمات سطوح" : "تنظیم اتصال سطوح"}
                      </Button>
                    </div>
                    {!data.levels_export?.configured ? (
                      <p className="text-[11px] text-faint">
                        ابتدا ELINOR_LEVELS_API_URL و ELINOR_LEVELS_API_KEY را در env سرور تنظیم کنید.
                      </p>
                    ) : null}
                    {levelsMessage ? <p className="text-xs text-muted">{levelsMessage}</p> : null}

                    {mappingOpen && levelMapDraft ? (
                      <div className="mt-2 space-y-2.5 rounded-2xl border border-line bg-elevated p-3">
                        <div className="text-[11.5px] font-semibold text-ink">
                          نگاشت کد سطح IQ به شناسه سطح در سایت الینور
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full border-collapse text-right text-[11.5px]">
                            <thead>
                              <tr className="border-b border-line text-[11px] text-faint">
                                <th className="py-1.5 font-medium">سطح IQ</th>
                                <th className="px-1.5 py-1.5 font-medium">کد اینترنتی</th>
                                <th className="px-1.5 py-1.5 font-medium">کد فروشگاه (حضوری)</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(data.levels_export?.iq_tiers || []).map((t) => (
                                <tr key={t.code} className="border-b border-line/50">
                                  <td className="py-1.5 font-medium text-ink">{t.title}</td>
                                  <td className="px-1.5 py-1">
                                    <input
                                      type="number"
                                      min={1}
                                      dir="ltr"
                                      value={levelMapDraft.online[t.code] ?? ""}
                                      onChange={(e) =>
                                        setLevelMapDraft((cur) =>
                                          cur
                                            ? { ...cur, online: { ...cur.online, [t.code]: e.target.value } }
                                            : cur,
                                        )
                                      }
                                      className="h-7 w-16 rounded-lg border border-line bg-surface px-1.5 text-center text-xs text-ink outline-none focus:border-accent"
                                    />
                                  </td>
                                  <td className="px-1.5 py-1">
                                    <input
                                      type="number"
                                      min={1}
                                      dir="ltr"
                                      value={levelMapDraft.pos[t.code] ?? ""}
                                      onChange={(e) =>
                                        setLevelMapDraft((cur) =>
                                          cur ? { ...cur, pos: { ...cur.pos, [t.code]: e.target.value } } : cur,
                                        )
                                      }
                                      className="h-7 w-16 rounded-lg border border-line bg-surface px-1.5 text-center text-xs text-ink outline-none focus:border-accent"
                                    />
                                  </td>
                                </tr>
                              ))}
                              <tr>
                                <td className="py-1.5 font-medium text-ink">بدون خرید</td>
                                <td colSpan={2} className="px-1.5 py-1">
                                  <input
                                    type="number"
                                    min={1}
                                    dir="ltr"
                                    value={levelMapDraft.no_purchase}
                                    onChange={(e) =>
                                      setLevelMapDraft((cur) =>
                                        cur ? { ...cur, no_purchase: e.target.value } : cur,
                                      )
                                    }
                                    className="h-7 w-16 rounded-lg border border-line bg-surface px-1.5 text-center text-xs text-ink outline-none focus:border-accent"
                                  />
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <Button
                            type="button"
                            disabled={savingMapping}
                            onClick={async () => {
                              setSavingMapping(true);
                              setMappingMessage("");
                              try {
                                const toNums = (rec: Record<string, string>) =>
                                  Object.fromEntries(
                                    Object.entries(rec).map(([k, v]) => [k, v.trim() ? Number(v) : null]),
                                  );
                                await systemService.saveLevelsMapping({
                                  online: toNums(levelMapDraft.online),
                                  pos: toNums(levelMapDraft.pos),
                                  no_purchase: levelMapDraft.no_purchase.trim()
                                    ? Number(levelMapDraft.no_purchase)
                                    : null,
                                });
                                setData(await systemService.status());
                                setMappingMessage("اتصال سطوح با موفقیت ذخیره شد.");
                              } catch (err) {
                                setMappingMessage(
                                  err instanceof ApiError ? err.message : "ذخیره اتصال سطوح انجام نشد.",
                                );
                              } finally {
                                setSavingMapping(false);
                              }
                            }}
                          >
                            {savingMapping ? "در حال ذخیره..." : "ذخیره اتصال سطوح"}
                          </Button>
                          {mappingMessage ? <span className="text-[11px] text-muted">{mappingMessage}</span> : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </section>

              <section className="bento-card glass-rim space-y-2 p-5 sm:p-6">
                <h2 className="text-[15px] font-bold text-ink">پشتیبان‌گیری و مشخصات سیستم</h2>
                <p className="text-xs leading-6 text-muted">{data.backup.note}</p>
                <div className="pt-1">
                  <Field label="محصول" value="ELINOR IQ" ltr />
                  <Field label="پایگاه داده" value="PostgreSQL 16" ltr />
                  <Field label="نرخ مجاز API" value="۴۵ درخواست / دقیقه" />
                </div>
              </section>
            </aside>
          </div>
        </div>
      ) : null}

      {/* ==================== TAB 2: TARGETS ==================== */}
      {activeTab === "targets" && canEditTargets ? (
        <TargetsPanel initialYear={toJalaliParts(new Date())?.jy ?? 1405} />
      ) : null}

      {/* ==================== TAB 3: ADMINS (Single Box + Modals) ==================== */}
      {activeTab === "admins" && canManage ? (
        <section className="bento-card glass-rim space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div>
                <h2 className="text-[15px] font-bold text-ink">ادمین‌ها و دسترسی منوها</h2>
                <p className="mt-0.5 text-xs text-muted">مشاهده کاربران، ویرایش نقش و سطح دسترسی منوها</p>
              </div>
              <Badge tone="accent">{toFaDigits(admins.length)} کاربر</Badge>
            </div>
            <Button
              onClick={() => {
                setAdminMessage("");
                setNewUsername("");
                setNewPassword("");
                setNewRole("admin");
                setCreateOpen(true);
              }}
            >
              + ساخت کاربر جدید
            </Button>
          </div>

          {adminMessage ? <p className="text-xs text-muted">{adminMessage}</p> : null}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-sm">
              <thead>
                <tr className="border-b border-line text-right text-xs text-faint">
                  <th className="px-2 py-2.5 font-medium">نام کاربری</th>
                  <th className="px-2 py-2.5 font-medium">نقش</th>
                  <th className="px-2 py-2.5 font-medium">منوهای قابل مشاهده</th>
                  <th className="px-2 py-2.5 text-left font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody>
                {admins.map((admin) => (
                  <tr key={admin.id} className="border-b border-line/70 odd:bg-transparent even:bg-stripe">
                    <td className="ltr-iso px-2 py-3 font-semibold text-ink">{admin.username}</td>
                    <td className="px-2 py-3">
                      <Badge tone="neutral">{accountRoleLabel(admin.role)}</Badge>
                    </td>
                    <td className="px-2 py-3">
                      <RoleMenuBadges role={admin.role} />
                    </td>
                    <td className="px-2 py-3 text-left">
                      <Button
                        variant="ghost"
                        className="!px-3 !py-1 !text-xs"
                        onClick={() => {
                          setEditingUser(admin);
                          setEditRole(admin.role);
                          setEditPassword("");
                          setEditError("");
                        }}
                      >
                        ویرایش
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* ==================== TAB 4: ACCOUNT & APPEARANCE ==================== */}
      {activeTab === "account" ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section className="bento-card glass-rim space-y-2 p-5 sm:p-6">
            <h2 className="text-[15px] font-bold text-ink">حساب کاربری</h2>
            <Field label="نام کاربری" value={user?.username || "—"} ltr />
            <Field label="نقش" value={accountRoleLabel(user?.role)} />
            <Field label="مدیریت پلتفرم و API" value={canManage ? "فعال" : "غیرفعال"} />
            <Field label="ویرایش تارگت‌ها" value={canEditTargets ? "فعال" : "غیرفعال"} />
          </section>

          <section className="bento-card glass-rim space-y-4 p-5 sm:p-6">
            <div>
              <h2 className="text-[15px] font-bold text-ink">ظاهر و زمینه رنگی</h2>
              <p className="mt-1 text-xs text-muted">روشن، تیره یا پیروی از سیستم</p>
            </div>
            <ThemeSwitch />
            <div className="space-y-3 border-t border-line pt-4">
              <div>
                <h3 className="text-[13px] font-bold text-ink">فونت و وزن متن</h3>
                <p className="mt-1 text-[11px] text-muted">
                  یکان‌بخ یا وزیرمتن و وزن متن کل پنل؛ روی همین دستگاه ذخیره می‌شود.
                </p>
              </div>
              <TypographySwitch />
            </div>
          </section>

          {canManage ? (
            <section className="bento-card glass-rim space-y-4 p-5 sm:p-6 md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-bold text-ink">برندینگ، لوگو و متون ورود و هدر</h2>
                  <p className="mt-1 text-xs text-muted">تغییر لوگو و متون نمایش‌داده‌شده در صفحه ورود، سایدبار و هدر موبایل</p>
                </div>
                <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-elevated px-3 py-2">
                  {brandDraft.logo_data_url ? (
                    <img
                      src={brandDraft.logo_data_url}
                      alt="لوگو"
                      className="h-9 w-9 rounded-xl object-contain bg-surface p-0.5 border border-line"
                    />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-sm font-black text-on-accent">
                      {brandDraft.logo_text || "E"}
                    </div>
                  )}
                  <div className="leading-tight">
                    <div className="text-[9.5px] font-extrabold tracking-widest text-accent uppercase">
                      {brandDraft.brand_eyebrow || DEFAULT_BRANDING.brand_eyebrow}
                    </div>
                    <div className="text-xs font-bold text-ink mt-0.5">
                      {brandDraft.header_title || DEFAULT_BRANDING.header_title}
                    </div>
                  </div>
                </div>
              </div>

              <form
                className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"
                onSubmit={async (event) => {
                  event.preventDefault();
                  setSavingBrand(true);
                  setBrandMessage("");
                  try {
                    const saved = await systemService.saveBranding(brandDraft);
                    publishBranding(saved);
                    setBrandMessage("تنظیمات برندینگ ذخیره و اعمال شد.");
                  } catch (err) {
                    setBrandMessage(err instanceof ApiError ? err.message : "ذخیره برندینگ انجام نشد.");
                  } finally {
                    setSavingBrand(false);
                  }
                }}
              >
                <div className="space-y-1">
                  <label className="text-xs text-faint" htmlFor="brand-eyebrow">عنوان انگلیسی بالای لوگو</label>
                  <Input
                    id="brand-eyebrow"
                    className="ltr-iso"
                    value={brandDraft.brand_eyebrow}
                    onChange={(e) => setBrandDraft((d) => ({ ...d, brand_eyebrow: e.target.value }))}
                    placeholder={DEFAULT_BRANDING.brand_eyebrow}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-faint" htmlFor="brand-header">عنوان هدر و سایدبار</label>
                  <Input
                    id="brand-header"
                    value={brandDraft.header_title}
                    onChange={(e) => setBrandDraft((d) => ({ ...d, header_title: e.target.value }))}
                    placeholder={DEFAULT_BRANDING.header_title}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-faint" htmlFor="brand-login-title">تیتر صفحه ورود</label>
                  <Input
                    id="brand-login-title"
                    value={brandDraft.login_title}
                    onChange={(e) => setBrandDraft((d) => ({ ...d, login_title: e.target.value }))}
                    placeholder={DEFAULT_BRANDING.login_title}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-faint" htmlFor="brand-logo-text">حرف جایگزین لوگو (وقتی تصویر نیست)</label>
                  <Input
                    id="brand-logo-text"
                    className="ltr-iso"
                    maxLength={4}
                    value={brandDraft.logo_text}
                    onChange={(e) => setBrandDraft((d) => ({ ...d, logo_text: e.target.value }))}
                    placeholder="E"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-faint" htmlFor="brand-logo-file">آپلود تصویر لوگو (PNG / SVG / JPG، حداکثر ۲۵۰ کیلوبایت)</label>
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor="brand-logo-file"
                      className="inline-flex min-h-[38px] cursor-pointer items-center rounded-full border border-line bg-elevated px-3.5 text-xs font-semibold text-ink hover:bg-hover"
                    >
                      انتخاب فایل لوگو
                    </label>
                    <input
                      id="brand-logo-file"
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.size > 250 * 1024) {
                          setBrandMessage("حجم تصویر نباید بیشتر از ۲۵۰ کیلوبایت باشد.");
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === "string") {
                            setBrandDraft((d) => ({ ...d, logo_data_url: reader.result as string }));
                            setBrandMessage("");
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                    {brandDraft.logo_data_url ? (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setBrandDraft((d) => ({ ...d, logo_data_url: "" }))}
                      >
                        حذف لوگو
                      </Button>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 sm:col-span-2">
                  <div className="flex items-center gap-3">
                    <Button type="submit" disabled={savingBrand}>
                      {savingBrand ? "در حال ذخیره..." : "ذخیره برندینگ"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setBrandDraft(DEFAULT_BRANDING)}
                    >
                      بازنشانی پیش‌فرض
                    </Button>
                  </div>
                  {brandMessage ? <span className="text-xs text-muted">{brandMessage}</span> : null}
                </div>
              </form>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* ==================== CREATE USER MODAL ==================== */}
      {createOpen ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setCreateOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-user-title"
            className="bento-card glass-rim w-full max-w-md space-y-4 p-6"
          >
            <div className="flex items-center justify-between">
              <h2 id="create-user-title" className="text-[15px] font-bold text-ink">
                ساخت کاربر جدید
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="بستن"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-line bg-elevated text-xs text-muted hover:text-ink"
              >
                ✕
              </button>
            </div>
            <form className="space-y-3" onSubmit={handleCreateAdmin}>
              <div className="space-y-1">
                <label className="text-xs text-faint" htmlFor="create-username">
                  نام کاربری
                </label>
                <Input
                  id="create-username"
                  className="ltr-iso"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="مثلاً sara_manager"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-faint" htmlFor="create-role">
                  نقش
                </label>
                <Select
                  id="create-role"
                  className="w-full"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                >
                  {ROLE_OPTIONS.filter((r) => r.key !== "super_admin").map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5 rounded-2xl border border-line bg-elevated p-3">
                <span className="text-[11.5px] text-faint">منوهای قابل مشاهده این نقش:</span>
                <RoleMenuBadges role={newRole} />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-faint" htmlFor="create-password">
                  رمز عبور (حداقل ۸ حرف)
                </label>
                <Input
                  id="create-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  minLength={8}
                  required
                />
              </div>
              {adminMessage ? <p className="text-xs text-rose">{adminMessage}</p> : null}
              <div className="flex items-center justify-between pt-2">
                <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
                  انصراف
                </Button>
                <Button type="submit" disabled={savingAdmin}>
                  {savingAdmin ? "در حال ساخت..." : "ساخت کاربر"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* ==================== EDIT USER MODAL ==================== */}
      {editingUser ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setEditingUser(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-user-title"
            className="bento-card glass-rim w-full max-w-md space-y-4 p-6"
          >
            <div className="flex items-center justify-between">
              <h2 id="edit-user-title" className="text-[15px] font-bold text-ink">
                ویرایش کاربر و دسترسی
              </h2>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                aria-label="بستن"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-line bg-elevated text-xs text-muted hover:text-ink"
              >
                ✕
              </button>
            </div>
            <form className="space-y-3" onSubmit={handleEditAdmin}>
              <div className="space-y-1">
                <label className="text-xs text-faint" htmlFor="edit-username">
                  نام کاربری
                </label>
                <Input id="edit-username" className="ltr-iso opacity-70" value={editingUser.username} disabled />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-faint" htmlFor="edit-role">
                  نقش
                </label>
                <Select
                  id="edit-role"
                  className="w-full"
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                >
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5 rounded-2xl border border-line bg-elevated p-3">
                <span className="text-[11.5px] text-faint">منوهای قابل مشاهده این نقش:</span>
                <RoleMenuBadges role={editRole} />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-faint" htmlFor="edit-password">
                  رمز عبور جدید (اختیاری)
                </label>
                <Input
                  id="edit-password"
                  type="password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="خالی یعنی رمز فعلی بماند"
                />
              </div>
              {editError ? <p className="text-xs text-rose">{editError}</p> : null}
              <div className="flex items-center justify-between pt-2">
                <Button type="button" variant="ghost" onClick={() => setEditingUser(null)}>
                  انصراف
                </Button>
                <Button type="submit" disabled={savingEdit}>
                  {savingEdit ? "در حال ذخیره..." : "ذخیره تغییرات"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SyncHeroCard({
  sync,
  running,
  syncing,
  onSyncNow,
  onStop,
}: {
  sync: SystemStatus["sync"];
  running: boolean;
  syncing: boolean;
  onSyncNow: () => void;
  onStop: () => void;
}) {
  const job = sync.job;
  const problem = Boolean(job && (job.stalled || job.status === "failed" || job.status === "paused"));
  const branchLabel = job?.branches?.length
    ? job.branches.map((id) => STORE_BRANCHES.find((b) => b.id === id)?.label || id).join("، ")
    : "همه شعبه‌ها";

  return (
    <section
      aria-label="وضعیت زنده همگام‌سازی"
      className="bento-card glass-rim flex flex-wrap items-center justify-between gap-4 p-5 sm:px-6"
      style={{
        background: "radial-gradient(110% 140% at 100% 0%, rgba(59, 130, 246, 0.12), transparent 55%), var(--surface)",
      }}
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              running ? "bg-accent pulse-glow" : problem ? "bg-rose" : "bg-sage"
            }`}
          />
          <h2 className="text-[15px] font-bold text-ink">
            {running ? "در حال همگام‌سازی..." : job?.kind_label || "همگام‌سازی ساعتی آماده است"}
          </h2>
          {job?.status_label ? (
            <Badge tone={problem ? "rose" : running ? "accent" : "sage"}>{job.status_label}</Badge>
          ) : null}
        </div>
        <p className="text-xs text-muted">
          بازه فعال:{" "}
          {sync.window_start ? `${formatDate(sync.window_start)} تا ${formatDate(sync.window_end)}` : "—"} ·{" "}
          {branchLabel}
          {job?.current_day ? ` · روز جاری: ${formatDate(job.current_day)}` : ""}
        </p>
        {job?.error ? <p className="text-xs text-rose">{job.error}</p> : null}
        {job?.stalled ? (
          <p className="text-xs text-rose">چند دقیقه پیشرفتی ثبت نشده. اگر این حالت ماند، همان بازه را دوباره بزنید.</p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {job ? (
          <>
            <div className="min-w-[100px] rounded-2xl border border-line bg-elevated px-3.5 py-2">
              <div className="text-[11px] text-faint">فروش ذخیره‌شده</div>
              <div className="tabular text-sm font-bold text-ink">{formatNumber(job.pos_sales_upserted)}</div>
            </div>
            <div className="min-w-[96px] rounded-2xl border border-line bg-elevated px-3.5 py-2">
              <div className="text-[11px] text-faint">درخواست API</div>
              <div className="tabular text-sm font-bold text-ink">{formatNumber(job.requests_made)}</div>
            </div>
            {job.days_skipped != null ? (
              <div className="min-w-[96px] rounded-2xl border border-line bg-elevated px-3.5 py-2">
                <div className="text-[11px] text-faint">روزهای رد شده</div>
                <div className="tabular text-sm font-bold text-ink">{formatNumber(job.days_skipped)}</div>
              </div>
            ) : null}
          </>
        ) : null}
        {running ? (
          <Button variant="ghost" onClick={onStop} disabled={syncing} className="!border-rose/40 !text-rose">
            {syncing ? "در حال توقف..." : "توقف"}
          </Button>
        ) : (
          <Button onClick={onSyncNow} disabled={syncing}>
            {syncing ? "در حال آغاز..." : "همگام‌سازی اکنون"}
          </Button>
        )}
      </div>
    </section>
  );
}

function Field({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  return (
    <div className="flex items-center justify-between border-b border-line py-2.5 text-sm last:border-b-0">
      <span className="text-xs text-muted">{label}</span>
      <span className={`text-xs font-medium text-ink ${ltr ? "ltr-iso" : ""}`}>{value}</span>
    </div>
  );
}

type CoverageReport = SystemStatus["sync"]["week"];
type CoverageBranch = CoverageReport["days"][number]["branches"][number];

const COVERAGE_TONE: Record<string, string> = {
  complete: "var(--delta-up)",
  mismatch: "var(--delta-down)",
  unconfirmed: "var(--warning)",
  partial: "var(--warning)",
  open: "var(--accent)",
};

function coverageCount(branch: CoverageBranch) {
  if (branch.state === "unread") return "—";
  if (branch.api_count != null && branch.sales !== branch.api_count) {
    return `${formatNumber(branch.sales)} از ${formatNumber(branch.api_count)}`;
  }
  return formatNumber(branch.sales);
}

function coverageSummary(days: CoverageReport["days"]) {
  const cells = days.flatMap((day) => day.branches);
  const count = (state: string) => cells.filter((cell) => cell.state === state).length;
  return [
    count("complete") ? `${formatNumber(count("complete"))} تأیید شده` : "",
    count("mismatch") ? `${formatNumber(count("mismatch"))} اختلاف` : "",
    count("unconfirmed") ? `${formatNumber(count("unconfirmed"))} تأیید نشده` : "",
    count("partial") ? `${formatNumber(count("partial"))} نیمه‌کاره` : "",
    count("read") ? `${formatNumber(count("read"))} خوانده‌شده` : "",
    count("unread") ? `${formatNumber(count("unread"))} خوانده نشده` : "",
    count("open") ? `${formatNumber(count("open"))} باز` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function CoverageTable({ report, custom }: { report?: CoverageReport; custom: boolean }) {
  const days = report?.days || [];
  const columns = days[0]?.branches || [];
  if (!days.length) return null;
  const summary = coverageSummary(days);
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium text-ink">
          {custom && report ? `وضعیت ${formatDate(report.from)} تا ${formatDate(report.to)}` : "هفت روز اخیر"}
        </h3>
        {summary ? (
          <p className="text-[12.5px] text-muted" role="status">
            {summary}
          </p>
        ) : null}
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse text-sm">
          <caption className="sr-only">وضعیت دریافت سفارش هر شعبه در هر روز</caption>
          <thead>
            <tr className="text-right text-[12px] text-faint">
              <th scope="col" className="border-b border-line px-2 py-2 font-medium">
                تاریخ
              </th>
              {columns.map((branch) => {
                const color = STORE_BRANCHES.find((b) => b.id === branch.key)?.color;
                return (
                  <th key={branch.key} scope="col" className="border-b border-line px-2 py-2 font-medium">
                    <span className="inline-flex items-center gap-1.5">
                      {color ? <span className="h-2 w-2 rounded-full" style={{ background: color }} /> : null}
                      <span>{branch.label}</span>
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day.date} className="border-b border-line/80 odd:bg-transparent even:bg-stripe">
                <th scope="row" className="px-2 py-2.5 text-right text-[13px] font-medium text-ink">
                  {formatDate(day.date)}
                </th>
                {day.branches.map((branch) => (
                  <td key={branch.key} className="px-2 py-2.5 align-top">
                    <div className="tabular text-[13px] text-ink">{coverageCount(branch)}</div>
                    <div className="text-[12px]" style={{ color: COVERAGE_TONE[branch.state] || "var(--text-secondary)" }}>
                      {branch.state_label}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
