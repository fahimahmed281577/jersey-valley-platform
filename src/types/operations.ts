export type IncompleteOrderStatus =
  | "open"
  | "contacted"
  | "recovered"
  | "dismissed";

export type IncompleteOrderCartItem = {
  productId?: string;
  name: string;
  size: string;
  quantity: number;
  unitPriceBDT?: number;
  customName?: string;
  customNumber?: string;
};

export type IncompleteOrderRecord = {
  id: string;
  sessionToken: string;
  fullName: string;
  phone: string;
  phoneNormalized: string;
  address: string;
  city: string;
  cartItems: IncompleteOrderCartItem[];
  subtotalBDT: number;
  status: IncompleteOrderStatus;
  convertedOrderId: string | null;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
};

export type PrintQueueItem = {
  itemId: string;
  orderId: string;
  orderNumber: string;
  orderStatus: "Confirmed" | "Processing";
  productName: string;
  club: string;
  size: string;
  customName: string;
  customNumber: string;
  quantity: number;
  customerName: string;
  orderPhone: string;
  createdAt: string;
  hasCustomPrint: boolean;
};

export type CustomerTrustLevel = "new" | "trusted" | "caution";

export type CustomerTrustSummary = {
  level: CustomerTrustLevel;
  label: string;
  totalOrders: number;
  deliveredCount: number;
  cancelledCount: number;
  otherActiveCount: number;
};

export type OrderCourierInfo = {
  courierName: string | null;
  courierConsignmentId: string | null;
  courierTrackingCode: string | null;
  courierStatus: string | null;
  courierDispatchedAt: string | null;
};
