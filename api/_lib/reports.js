// Admin figures worked out from orders and products. The JSON testing store uses these directly;
// the Supabase store gets the same numbers from SQL (admin_dashboard and customer_summary in schema.sql).

const OPEN_STATUSES = ["Pending", "Confirmed", "Processing", "Packed", "Shipped"];

const lowStock = (products, threshold) =>
  products
    .filter((product) => !product.madeToOrder && Number(product.stock) <= threshold)
    .sort((a, b) => a.stock - b.stock)
    .map((product) => ({ id: product.id, name: product.name, slug: product.slug, stock: product.stock, active: product.active !== false }));

function dashboard({ orders, products, settings }) {
  const live = orders.filter((order) => order.status !== "Cancelled");
  const sum = (list) => list.reduce((total, order) => total + Number(order.total || 0), 0);
  const threshold = Number(settings.lowStockThreshold ?? 3);
  return {
    stats: {
      totalOrders: orders.length,
      pendingOrders: orders.filter((order) => order.status === "Pending").length,
      openOrders: orders.filter((order) => OPEN_STATUSES.includes(order.status)).length,
      completedOrders: orders.filter((order) => order.status === "Delivered").length,
      cancelledOrders: orders.length - live.length,
      revenue: sum(live),
      paidRevenue: sum(live.filter((order) => order.paymentStatus === "paid")),
      awaitingUpi: live.filter((order) => order.paymentMethod === "upi" && order.paymentStatus === "pending").length,
      totalProducts: products.length,
      activeProducts: products.filter((product) => product.active !== false).length,
    },
    lowStockThreshold: threshold,
    lowStock: lowStock(products, threshold),
    recentOrders: [...orders].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 5).map(orderSummary),
  };
}

/** The short form of an order used in lists. */
function orderSummary(order) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customer?.name || order.shipping?.name || "",
    customerPhone: order.customer?.phone || order.shipping?.phone || "",
    itemCount: (order.items || []).reduce((total, item) => total + item.quantity, 0),
    total: order.total,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    status: order.status,
    createdAt: order.createdAt,
  };
}

/** Order search text is limited to characters that are safe in every store's query syntax. */
function cleanSearch(value) {
  return String(value || "")
    .replace(/[^\p{L}\p{N} @.+-]/gu, " ")
    .trim()
    .slice(0, 60);
}

function matchesOrder(order, { status, paymentStatus, q }) {
  if (status && order.status !== status) return false;
  if (paymentStatus && order.paymentStatus !== paymentStatus) return false;
  if (q) {
    const haystack = `${order.orderNumber} ${order.customer?.name || ""} ${order.customer?.phone || ""} ${order.shipping?.name || ""} ${order.shipping?.phone || ""}`.toLowerCase();
    if (!haystack.includes(q.toLowerCase())) return false;
  }
  return true;
}

/** One row per customer (matched by phone), newest first. */
function customers(orders) {
  const byPhone = new Map();
  for (const order of [...orders].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))) {
    const phone = order.customer?.phone;
    if (!phone) continue;
    const row = byPhone.get(phone) || { id: phone, name: "", phone, email: null, orders: 0, totalSpent: 0, lastOrderAt: null, lastOrderNumber: null };
    row.name = order.customer.name || row.name;
    row.email = order.customer.email || row.email;
    row.orders += 1;
    if (order.status !== "Cancelled") row.totalSpent += Number(order.total || 0);
    row.lastOrderAt = order.createdAt;
    row.lastOrderNumber = order.orderNumber;
    byPhone.set(phone, row);
  }
  return [...byPhone.values()].sort((a, b) => String(b.lastOrderAt).localeCompare(String(a.lastOrderAt)));
}

module.exports = { OPEN_STATUSES, dashboard, orderSummary, cleanSearch, matchesOrder, customers };
