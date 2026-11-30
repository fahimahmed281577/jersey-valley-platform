export type CouponDiscountType = "percentage" | "fixed_bdt" | "free_shipping";

export type CouponRecord = {
  id: string;
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderBDT: number;
  maxDiscountBDT: number | null;
  usageLimit: number | null;
  usedCount: number;
  isActive: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CouponValidationPreview = {
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  couponDiscountBDT: number;
  freeShippingApplied: boolean;
  summary: string;
};

export type AnalyticsRange = "7d" | "30d" | "all";

export type SizeDemandRow = {
  size: "S" | "M" | "L" | "XL" | "XXL";
  units: number;
  sharePercent: number;
};

export type TopJerseyRow = {
  productId: string;
  productName: string;
  club: string;
  category: string;
  unitsSold: number;
  revenueBDT: number;
  estimatedNetProfitBDT: number;
};

export type AnalyticsSummaryData = {
  range: AnalyticsRange;
  orderCount: number;
  totalUnitsSold: number;
  grossRevenueBDT: number;
  estimatedCogsBDT: number;
  estimatedPrintCostBDT: number;
  discountsGivenBDT: number;
  netProfitBDT: number;
  profitMarginPercent: number;
  averageOrderValueBDT: number;
  sizeDemand: SizeDemandRow[];
  topSize: SizeDemandRow | null;
  topJerseys: TopJerseyRow[];
  paymentMix: Array<{ method: string; orders: number; revenueBDT: number }>;
  categoryMix: Array<{ category: string; units: number; revenueBDT: number }>;
  defaultPrintCostBDT: number;
};

export type ProductReviewStatus = "pending" | "approved" | "rejected";

export type PublicProductReview = {
  id: string;
  productId: string;
  customerName: string;
  rating: number;
  comment: string;
  photoUrl: string | null;
  isVerifiedBuyer: boolean;
  createdAt: string;
};

export type AdminProductReviewRecord = PublicProductReview & {
  productName: string;
  productSlug: string;
  orderReference: string | null;
  status: ProductReviewStatus;
};
