import "server-only";

import { computeNetProfitMetrics } from "@/lib/promotions";
import { fetchSiteSettings } from "@/lib/server/site-settings-service";
import {
  isSupabaseConfigured,
  supabaseRestRequest,
} from "@/lib/supabase/server";
import type {
  AnalyticsRange,
  AnalyticsSummaryData,
  SizeDemandRow,
  TopJerseyRow,
} from "@/types/sales-pack";

type RawAnalyticsOrderRow = {
  id: string;
  status: string;
  payment_method: string | null;
  subtotal_bdt: number;
  delivery_charge_bdt: number;
  total_bdt: number;
  coupon_discount_bdt?: number | null;
  bundle_discount_bdt?: number | null;
  created_at: string;
};

type RawAnalyticsItemRow = {
  order_id: string;
  product_id: string;
  product_name_snapshot: string;
  club_snapshot: string;
  size: string;
  quantity: number;
  line_total_bdt: number;
  custom_name: string | null;
  custom_number: string | null;
};

type RawProductMetaRow = {
  id: string;
  category: string | null;
  cost_bdt?: number | null;
};

const ALL_SIZES: ReadonlyArray<SizeDemandRow["size"]> = [
  "S",
  "M",
  "L",
  "XL",
  "XXL",
];

const DEFAULT_JERSEY_COST_BDT = 280;

export async function fetchAnalyticsSummary(
  range: AnalyticsRange = "30d",
): Promise<
  | { ok: true; data: AnalyticsSummaryData }
  | { ok: false; error: "ADMIN_DB_NOT_CONFIGURED" | "ADMIN_DB_UNAVAILABLE" }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "ADMIN_DB_NOT_CONFIGURED" };
  }

  const settings = await fetchSiteSettings();
  const defaultPrintCostBDT =
    typeof settings.operations.defaultPrintCostBdt === "number" &&
    settings.operations.defaultPrintCostBdt >= 0
      ? settings.operations.defaultPrintCostBdt
      : 80;

  let cutoffClause = "";
  if (range === "7d" || range === "30d") {
    const days = range === "7d" ? 7 : 30;
    const cutoffIso = new Date(Date.now() - days * 86_400_000).toISOString();
    cutoffClause = `&created_at=gte.${encodeURIComponent(cutoffIso)}`;
  }

  const [ordersRes, productsRes] = await Promise.all([
    supabaseRestRequest<RawAnalyticsOrderRow[]>(
      `orders?select=*&status=neq.Cancelled${cutoffClause}&order=created_at.desc&limit=2000`,
    ),
    supabaseRestRequest<RawProductMetaRow[]>(
      "products?select=*&limit=500",
    ),
  ]);

  if (ordersRes.error || !Array.isArray(ordersRes.data)) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const orders = ordersRes.data;
  const productMetaById = new Map<
    string,
    { category: string; costBDT: number }
  >();
  if (Array.isArray(productsRes.data)) {
    for (const p of productsRes.data) {
      productMetaById.set(p.id, {
        category: p.category?.trim() || "club",
        costBDT:
          typeof p.cost_bdt === "number" && Number.isFinite(p.cost_bdt) && p.cost_bdt >= 0
            ? Math.round(p.cost_bdt)
            : DEFAULT_JERSEY_COST_BDT,
      });
    }
  }

  let items: RawAnalyticsItemRow[] = [];
  if (orders.length > 0) {
    const orderIds = orders.slice(0, 500).map((o) => `"${o.id}"`).join(",");
    const itemsRes = await supabaseRestRequest<RawAnalyticsItemRow[]>(
      `order_items?order_id=in.(${orderIds})&select=order_id,product_id,product_name_snapshot,club_snapshot,size,quantity,line_total_bdt,custom_name,custom_number&limit=5000`,
    );
    if (Array.isArray(itemsRes.data)) {
      items = itemsRes.data;
    }
  }

  let grossRevenueBDT = 0;
  let discountsGivenBDT = 0;
  const paymentMap = new Map<string, { orders: number; revenueBDT: number }>();

  for (const order of orders) {
    const rev = Math.max(0, Math.round(order.total_bdt || 0));
    grossRevenueBDT += rev;
    const disc =
      Math.max(0, Math.round(order.coupon_discount_bdt || 0)) +
      Math.max(0, Math.round(order.bundle_discount_bdt || 0));
    discountsGivenBDT += disc;

    const pm = (order.payment_method || "COD").toUpperCase();
    const prevPm = paymentMap.get(pm) ?? { orders: 0, revenueBDT: 0 };
    prevPm.orders += 1;
    prevPm.revenueBDT += rev;
    paymentMap.set(pm, prevPm);
  }

  let totalUnitsSold = 0;
  let estimatedCogsBDT = 0;
  let estimatedPrintCostBDT = 0;

  const sizeCounts = new Map<SizeDemandRow["size"], number>();
  for (const s of ALL_SIZES) sizeCounts.set(s, 0);

  const productAgg = new Map<string, TopJerseyRow>();
  const categoryAgg = new Map<string, { units: number; revenueBDT: number }>();

  for (const item of items) {
    const qty = Math.max(0, Math.round(item.quantity || 0));
    const lineRev = Math.max(0, Math.round(item.line_total_bdt || 0));
    const meta = productMetaById.get(item.product_id) ?? {
      category: "club",
      costBDT: DEFAULT_JERSEY_COST_BDT,
    };
    const hasCustomPrint = Boolean(
      (item.custom_name ?? "").trim() || (item.custom_number ?? "").trim(),
    );

    const lineCogs = meta.costBDT * qty;
    const linePrintCost = hasCustomPrint ? defaultPrintCostBDT * qty : 0;

    totalUnitsSold += qty;
    estimatedCogsBDT += lineCogs;
    estimatedPrintCostBDT += linePrintCost;

    if (sizeCounts.has(item.size as SizeDemandRow["size"])) {
      sizeCounts.set(
        item.size as SizeDemandRow["size"],
        (sizeCounts.get(item.size as SizeDemandRow["size"]) ?? 0) + qty,
      );
    }

    const existingProd = productAgg.get(item.product_id) ?? {
      productId: item.product_id,
      productName: item.product_name_snapshot,
      club: item.club_snapshot,
      category: meta.category,
      unitsSold: 0,
      revenueBDT: 0,
      estimatedNetProfitBDT: 0,
    };
    existingProd.unitsSold += qty;
    existingProd.revenueBDT += lineRev;
    existingProd.estimatedNetProfitBDT += lineRev - lineCogs - linePrintCost;
    productAgg.set(item.product_id, existingProd);

    const catKey = meta.category.toLowerCase();
    const existingCat = categoryAgg.get(catKey) ?? { units: 0, revenueBDT: 0 };
    existingCat.units += qty;
    existingCat.revenueBDT += lineRev;
    categoryAgg.set(catKey, existingCat);
  }

  const sizeDemand: SizeDemandRow[] = ALL_SIZES.map((size) => {
    const units = sizeCounts.get(size) ?? 0;
    const sharePercent =
      totalUnitsSold > 0 ? Math.round((units / totalUnitsSold) * 1000) / 10 : 0;
    return { size, units, sharePercent };
  });

  const topSize =
    totalUnitsSold > 0
      ? [...sizeDemand].sort((a, b) => b.units - a.units)[0] ?? null
      : null;

  const topJerseys = Array.from(productAgg.values())
    .sort((a, b) => b.unitsSold - a.unitsSold || b.revenueBDT - a.revenueBDT)
    .slice(0, 10);

  const paymentMix = Array.from(paymentMap.entries())
    .map(([method, stats]) => ({ method, ...stats }))
    .sort((a, b) => b.orders - a.orders);

  const categoryMix = Array.from(categoryAgg.entries())
    .map(([category, stats]) => ({ category, ...stats }))
    .sort((a, b) => b.units - a.units);

  const metrics = computeNetProfitMetrics({
    grossRevenueBDT,
    estimatedCogsBDT,
    estimatedPrintCostBDT,
    discountsGivenBDT,
    orderCount: orders.length,
  });

  return {
    ok: true,
    data: {
      range,
      orderCount: orders.length,
      totalUnitsSold,
      grossRevenueBDT,
      estimatedCogsBDT,
      estimatedPrintCostBDT,
      discountsGivenBDT,
      netProfitBDT: metrics.netProfitBDT,
      profitMarginPercent: metrics.profitMarginPercent,
      averageOrderValueBDT: metrics.averageOrderValueBDT,
      sizeDemand,
      topSize,
      topJerseys,
      paymentMix,
      categoryMix,
      defaultPrintCostBDT,
    },
  };
}
