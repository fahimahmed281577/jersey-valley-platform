import type { ProductSize } from "@/lib/brand";
import type { JerseyCategorySlug } from "@/lib/concepts";
import type { DeliveryZone } from "@/lib/delivery";
import type { PaymentMethodCode, PaymentStatus } from "@/lib/payment-config";
import type { OrderStatus } from "@/types/order";
import type { OrderCourierInfo } from "@/types/operations";

/**
 * Jersey Valley — Admin Operational DTOs (Stage 2 Read-Only).
 * ---------------------------------------------------------------------------
 * Every field maps strictly to inspected columns in `supabase/schema.sql`.
 * Never contains secrets, service-role keys, session tokens, or fabricated metrics.
 */

export type AdminDataError =
  | "ADMIN_DB_NOT_CONFIGURED"
  | "ADMIN_DB_UNAVAILABLE";

// -----------------------------------------------------------------------------
// Phase C — Dashboard Overview DTOs
// -----------------------------------------------------------------------------

export type AdminDashboardKpis = {
  /** Exact COUNT orders WHERE status = 'Order Placed' */
  pendingConfirmationCount: number;
  /** Exact COUNT orders WHERE status IN ('Confirmed', 'Shipped') */
  confirmedOrInTransitCount: number;
  /** Exact COUNT orders WHERE status = 'Delivered' */
  deliveredOrderCount: number;
  /**
   * Exact SUM(total_bdt) WHERE status = 'Delivered' when all pages are fetched,
   * or `null` when `deliveredSumTruncated` is true (never presents a partial sum as complete).
   */
  deliveredTotalBDT: number | null;
  /** True when Delivered orders exceeded MAX_PAGES before all rows were summed. */
  deliveredSumTruncated: boolean;
  /** Exact COUNT products WHERE is_active = true */
  activeProductCount: number;
  /** Exact COUNT products WHERE is_active = false */
  inactiveProductCount: number;
  /**
   * Exact COUNT product_variants belonging to active products where
   * is_available = true AND stock_quantity <= 3 (LOW_STOCK_THRESHOLD).
   */
  lowOrZeroStockVariantCount: number;
};

export type AdminRecentOrderRow = {
  id: string;
  orderNumber: string;
  customerName: string;
  orderPhone: string;
  deliveryZone: DeliveryZone;
  deliveryZoneLabel: string;
  totalBDT: number;
  status: OrderStatus;
  stockDeducted: boolean;
  paymentMethod?: PaymentMethodCode;
  paymentStatus?: PaymentStatus;
  createdAt: string;
};

export type AdminLowStockVariantRow = {
  variantId: string;
  productId: string;
  productName: string;
  club: string;
  productActive: boolean;
  size: ProductSize;
  stockQuantity: number;
  isAvailable: boolean;
};

export type AdminDashboardData = {
  kpis: AdminDashboardKpis;
  recentOrders: AdminRecentOrderRow[];
  lowStockVariants: AdminLowStockVariantRow[];
  /** True if Delivered COD pagination hit the safety page ceiling (`DELIVERED_COD_MAX_PAGES`). */
  deliveredSumTruncated: boolean;
  /** Kept for prop compatibility with AdminOverviewPage / AdminKpiGrid. */
  ordersScanTruncated: boolean;
};

export type AdminDashboardResult =
  | { ok: true; data: AdminDashboardData }
  | { ok: false; error: AdminDataError };

// -----------------------------------------------------------------------------
// Phase E — Read-Only Order Management DTOs
// -----------------------------------------------------------------------------

export type AdminOrderSort = "newest" | "oldest";

export type AdminOrderStockFilter = "all" | "deducted" | "pending";

export type AdminOrdersFilterState = {
  q: string;
  status: OrderStatus | "all";
  zone: DeliveryZone | "all";
  stock: AdminOrderStockFilter;
  from: string;
  to: string;
  sort: AdminOrderSort;
  page: number;
};

export type AdminOrdersSummaryCounts = {
  total: number;
  orderPlaced: number;
  confirmed: number;
  shipped: number;
  delivered: number;
  cancelled: number;
};

export type AdminOrderListItem = {
  id: string;
  orderNumber: string;
  customerName: string;
  orderPhone: string;
  deliveryZone: DeliveryZone;
  deliveryZoneLabel: string;
  itemCount: number;
  totalBDT: number;
  status: OrderStatus;
  stockDeducted: boolean;
  createdAt: string;
};

export type AdminOrdersListData = {
  summary: AdminOrdersSummaryCounts;
  filters: AdminOrdersFilterState;
  orders: AdminOrderListItem[];
  pageSize: number;
  currentPage: number;
  totalFiltered: number;
  totalPages: number;
};

export type AdminOrdersListResult =
  | { ok: true; data: AdminOrdersListData }
  | { ok: false; error: AdminDataError };

export type AdminOrderDetailItem = {
  id: string;
  productId: string;
  variantId: string;
  productNameSnapshot: string;
  clubSnapshot: string;
  seasonSnapshot: string;
  size: ProductSize;
  quantity: number;
  unitPriceBDT: number;
  lineTotalBDT: number;
  customName: string;
  customNumber: string;
  /** Verified local root-relative `/images/...` path if file exists in `public/`, else `null`. */
  localImageUrl: string | null;
  /** Live current variant stock (`null` if variant row could not be read). */
  currentVariantStock: number | null;
  currentVariantAvailable: boolean | null;
};

export type AdminVariantPendingDemandRow = {
  variantId: string;
  productId: string;
  productName: string;
  club: string;
  size: ProductSize;
  /** Units of this `variant_id` in the currently viewed order (plain + custom-printed combined). */
  thisOrderQuantity: number;
  /**
   * Total undeducted units requested across ALL active orders where
   * `stock_deducted = false` and `status IN ('Order Placed', 'Confirmed', 'Shipped')`.
   */
  totalPendingDemand: number;
  /** Competing undeducted units in OTHER qualifying orders. */
  otherOrdersPendingDemand: number;
  /** Live `product_variants.stock_quantity` (`null` if unavailable). */
  currentStockQuantity: number | null;
  currentVariantAvailable: boolean | null;
  /** `currentStockQuantity - totalPendingDemand` (`null` if stock unknown). */
  indicativeRemainingAfterPending: number | null;
};

export type AdminPendingDemandPreview =
  | {
      status: "ready";
      variants: AdminVariantPendingDemandRow[];
    }
  | {
      status: "unavailable";
    };

export type AdminOrderDetail = {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  stockDeducted: boolean;
  paymentMethod: PaymentMethodCode;
  paymentStatus: PaymentStatus;
  paymentSenderNumber: string | null;
  paymentTrxId: string | null;
  paymentScreenshotUrl: string | null;
  createdAt: string;
  confirmedAt: string | null;
  updatedAt: string;
  customer: {
    customerName: string;
    orderPhone: string;
    deliveryZone: DeliveryZone;
    deliveryZoneLabel: string;
    deliveryAddress: string;
    deliveryNotes: string | null;
  };
  totals: {
    itemCount: number;
    subtotalBDT: number;
    deliveryChargeBDT: number;
    totalBDT: number;
  };
  items: AdminOrderDetailItem[];
  pendingDemand: AdminPendingDemandPreview;
  courier?: OrderCourierInfo;
};

export type AdminOrderDetailResult =
  | { ok: true; found: true; order: AdminOrderDetail }
  | { ok: true; found: false }
  | { ok: false; error: AdminDataError };

// -----------------------------------------------------------------------------
// Phase D — Read-Only Product Management DTOs
// -----------------------------------------------------------------------------

export type AdminProductSort =
  | "newest"
  | "oldest"
  | "name_asc"
  | "name_desc"
  | "price_asc"
  | "price_desc";

export type AdminProductActiveFilter = "all" | "active" | "inactive";

export type AdminProductAvailabilityFilter = "all" | "available" | "unavailable";

export type AdminProductsFilterState = {
  q: string;
  category: JerseyCategorySlug | "all";
  active: AdminProductActiveFilter;
  availability: AdminProductAvailabilityFilter;
  minPrice: number | null;
  maxPrice: number | null;
  sort: AdminProductSort;
  page: number;
};

export type AdminProductsSummaryCounts = {
  totalProducts: number;
  activeProducts: number;
  inactiveProducts: number;
  totalVariants: number;
  /** Exact COUNT product_variants WHERE is_available = true AND stock_quantity > 0 */
  availableVariants: number;
  /** Exact COUNT product_variants WHERE is_available = true AND stock_quantity = 0 */
  outOfStockVariants: number;
};

export type AdminProductListItem = {
  id: string;
  slug: string;
  name: string;
  club: string;
  country: string | null;
  season: string;
  category: JerseyCategorySlug;
  categoryLabel: string;
  priceBDT: number;
  badge: string | null;
  storedImageUrl: string | null;
  localImageUrl: string | null;
  isFeatured: boolean;
  isNewArrival: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  /** Total configured `product_variants` rows for this product (`0..6`). */
  variantCount: number;
  /** Variants with `is_available = true AND stock_quantity > 0`. */
  availableSizeCount: number;
  /** Total `stock_quantity` summed across this product's configured variants. */
  totalStock: number;
};

export type AdminProductsListData = {
  summary: AdminProductsSummaryCounts;
  filters: AdminProductsFilterState;
  products: AdminProductListItem[];
  pageSize: number;
  currentPage: number;
  totalFiltered: number;
  totalPages: number;
};

export type AdminProductsListResult =
  | { ok: true; data: AdminProductsListData }
  | { ok: false; error: AdminDataError };

export type AdminProductVariantState =
  | "available_in_stock"
  | "out_of_stock"
  | "unavailable";

export type AdminProductVariantDetail = {
  id: string;
  productId: string;
  size: ProductSize;
  stockQuantity: number;
  isAvailable: boolean;
  state: AdminProductVariantState;
  updatedAt: string;
};

export type AdminProductStockSummary = {
  /** Total configured size rows (`0..6`). */
  totalConfiguredVariants: number;
  /** Sum of `stock_quantity` across all configured variant rows. */
  totalStock: number;
  /** Sum of `stock_quantity` across variants with `is_available = true`. */
  sellableStock: number;
  /** Count of variants where `is_available = true AND stock_quantity > 0`. */
  availableVariants: number;
  /** Count of variants where `is_available = true AND stock_quantity = 0`. */
  outOfStockVariants: number;
  /** Count of variants where `is_available = false` (distinct from zero stock). */
  unavailableVariants: number;
};

export type AdminProductDetail = {
  id: string;
  slug: string;
  name: string;
  club: string;
  country: string | null;
  season: string;
  category: JerseyCategorySlug;
  categoryLabel: string;
  description: string | null;
  priceBDT: number;
  badge: string | null;
  storedImageUrl: string | null;
  localImageUrl: string | null;
  isFeatured: boolean;
  isNewArrival: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  variants: AdminProductVariantDetail[];
  unconfiguredSizes: ProductSize[];
  stockSummary: AdminProductStockSummary;
};

export type AdminProductDetailResult =
  | { ok: true; found: true; product: AdminProductDetail }
  | { ok: true; found: false }
  | { ok: false; error: AdminDataError };

// -----------------------------------------------------------------------------
// Phase F — Read-Only Inventory Management DTOs
// -----------------------------------------------------------------------------

export type AdminInventoryStockStatus =
  | "out_of_stock"
  | "low_stock"
  | "healthy_stock"
  | "unavailable";

export type AdminInventoryStockFilter = "all" | AdminInventoryStockStatus;

export type AdminInventoryProductActiveFilter = "all" | "active" | "inactive";

export type AdminInventorySort =
  | "stock_asc"
  | "stock_desc"
  | "name_asc"
  | "name_desc"
  | "size_asc"
  | "size_desc";

export type AdminInventoryFilterState = {
  q: string;
  category: JerseyCategorySlug | "all";
  stockStatus: AdminInventoryStockFilter;
  active: AdminInventoryProductActiveFilter;
  size: ProductSize | "all";
  sort: AdminInventorySort;
  page: number;
};

export type AdminInventorySummaryMetrics = {
  /** Exact COUNT products */
  totalProducts: number;
  /** Exact COUNT products WHERE is_active = true */
  activeProducts: number;
  /** Exact COUNT product_variants */
  totalVariants: number;
  /** Exact SUM(stock_quantity) across all product_variants */
  totalStockUnits: number;
  /** Exact COUNT product_variants WHERE is_available = true AND stock_quantity > 0 */
  availableVariants: number;
  /** Exact COUNT product_variants WHERE is_available = true AND stock_quantity = 0 */
  outOfStockVariants: number;
  /** Exact COUNT product_variants WHERE is_available = false */
  unavailableVariants: number;
  /**
   * Exact operational low-stock alert count:
   * active products (`products.is_active = true`) + `is_available = true` + `stock_quantity <= 3`
   */
  lowStockVariants: number;
};

export type AdminInventoryVariantRow = {
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  club: string;
  season: string;
  category: JerseyCategorySlug;
  categoryLabel: string;
  productActive: boolean;
  localImageUrl: string | null;
  size: ProductSize;
  /** Current recorded stock in `product_variants.stock_quantity` (not reserved). */
  stockQuantity: number;
  isAvailable: boolean;
  stockStatus: AdminInventoryStockStatus;
  updatedAt: string;
  /**
   * Optional informational undeducted pending demand for this `variantId`
   * across active orders (`stock_deducted = false`, `status IN ('Order Placed', 'Confirmed', 'Shipped')`),
   * or `null` if pending-demand aggregation is unavailable.
   */
  pendingDemandUnits: number | null;
};

export type AdminInventoryLowStockRow = {
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  club: string;
  size: ProductSize;
  stockQuantity: number;
  stockStatus: "out_of_stock" | "low_stock";
  pendingDemandUnits: number | null;
};

export type AdminInventoryListData = {
  summary: AdminInventorySummaryMetrics;
  filters: AdminInventoryFilterState;
  /** Distinct canonical sizes (`S`..`XXXL`) actually present in `product_variants`. */
  presentSizes: ProductSize[];
  variants: AdminInventoryVariantRow[];
  lowStockAlerts: AdminInventoryLowStockRow[];
  pendingDemandAvailable: boolean;
  pageSize: number;
  currentPage: number;
  totalFiltered: number;
  totalPages: number;
};

export type AdminInventoryListResult =
  | { ok: true; data: AdminInventoryListData }
  | { ok: false; error: AdminDataError };

// -----------------------------------------------------------------------------
// Phase A — Storage Cleanup Outbox DTOs (Shared Client/Server Types)
// -----------------------------------------------------------------------------

export type AdminManagedStorageBucket =
  | "product-images"
  | "product-images-private";

export type StorageCleanupOperationType =
  | "unpublish_revoke_public"
  | "archive_revoke_public"
  | "publish_remove_private"
  | "image_delete";

export type StorageCleanupJobStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed";

export type StorageCleanupJobRecord = {
  id: string;
  product_id: string;
  product_image_id: string | null;
  storage_bucket: AdminManagedStorageBucket;
  storage_path: string;
  operation_type: StorageCleanupOperationType;
  status: StorageCleanupJobStatus;
  attempt_count: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  next_retry_at: string;
  completed_at: string | null;
};
