/** «فروش ← فاکتورها»: one row is either a branch POS receipt or an online order; the channel says which. */
export type InvoiceRow = {
  key: string;
  id: number;
  channel: "pos" | "online";
  line: string;
  created_at: string;
  kind: string;
  state: string;
  state_tone: "ok" | "warn" | "danger" | "muted";
  cashier_name: string;
  party: string;
  items: number;
  amount: number;
  amount_note: string;
  reference: string;
};

export type InvoiceBranch = { key: string; label: string };
export type InvoiceCashier = { id: number; name: string; invoices: number };

export type InvoicesResponse = {
  branch: string;
  branches: InvoiceBranch[];
  from: string;
  to: string;
  page: number;
  per_page: number;
  pages: number;
  total: number;
  results: InvoiceRow[];
  cashiers: InvoiceCashier[];
};
