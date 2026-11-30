import { useSearchParams } from "react-router-dom";
import { IconSettings } from "../components/Icons";
import { TierRulesModal } from "../features/customers/TierRulesModal";
import { useAuth } from "../hooks/useAuth";
import { CustomerListPanel } from "../features/customers/CustomerListPanel";

export function CustomersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const canManage = Boolean(user?.can_manage_platform);
  const tierRulesOpen = canManage && searchParams.get("tierRules") === "1";

  const setTierRulesOpen = (open: boolean) => {
    const next = new URLSearchParams(searchParams);
    if (open) next.set("tierRules", "1");
    else next.delete("tierRules");
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-extrabold text-ink">مشتریان</h1>
          <p className="mt-1 text-xs text-muted">باشگاه، سطوح وفاداری و فهرست مشتریان</p>
        </div>
        {canManage ? (
          <button
            type="button"
            onClick={() => setTierRulesOpen(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-2xl border border-line bg-elevated px-3.5 py-2 text-xs font-bold text-muted transition-colors hover:text-ink"
          >
            <IconSettings />
            <span>قوانین سطح‌بندی</span>
          </button>
        ) : null}
      </div>

      {tierRulesOpen ? <TierRulesModal onClose={() => setTierRulesOpen(false)} /> : null}

      <CustomerListPanel canManage={canManage} onEditTierRules={() => setTierRulesOpen(true)} />
    </div>
  );
}
