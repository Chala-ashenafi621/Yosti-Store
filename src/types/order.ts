export type OrderStatus = "pending" | "processing" | "shipped" | "delivered" | "cancelled";
export type OrderItemStatus =
  "pending" | "approved" | "processing" | "shipped" | "delivered" | "rejected" | "cancelled";

export const ORDER_STATUSES: OrderStatus[] = [
  "pending",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
];

export const ORDER_ITEM_STATUSES: OrderItemStatus[] = [
  "pending",
  "approved",
  "processing",
  "shipped",
  "delivered",
  "rejected",
  "cancelled",
];

/** Customer-friendly wording for each order status. */
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "Pending approval",
  processing: "Processing",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Rejected / cancelled",
};

export interface OrderItem {
  id: string;
  productId: string;
  name: string;
  image: string;
  price: number;
  quantity: number;
  merchantId: string;
  merchantName: string;
  status: OrderItemStatus;
}

export interface CustomerInfo {
  name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  notes?: string;
}

export interface Order {
  id: string;
  userId: string | null;
  customer: CustomerInfo;
  items: OrderItem[];
  subtotal: number;
  shipping: number;
  total: number;
  status: OrderStatus;
  createdAt: string;
  updatedAt?: string;
}
