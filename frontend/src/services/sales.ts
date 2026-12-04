import type { InvoicesResponse } from "../features/sales/types";
import { api, queryPath } from "./api";

export const salesService = {
  invoices: (params: Record<string, string | number | undefined>) => api<InvoicesResponse>(queryPath("/sales/invoices/", params)),
};
