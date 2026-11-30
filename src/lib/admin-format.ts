import type { AdminBadgeTone } from "@/components/admin/AdminStatusBadge";
import type { OrderStatus } from "@/types/order";

const dhakaDateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Dhaka",
});

export function formatAdminTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${dhakaDateTimeFormatter.format(date)} BST`;
}

export function orderStatusTone(status: OrderStatus): AdminBadgeTone {
  switch (status) {
    case "Order Placed":
      return "warning";
    case "Confirmed":
      return "cyan";
    case "Processing":
      return "cyan";
    case "Shipped":
      return "storm";
    case "Delivered":
      return "success";
    case "Cancelled":
      return "danger";
  }
}
