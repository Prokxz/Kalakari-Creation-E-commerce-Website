// Dashboard: what needs doing today, takings, stock alerts and the latest orders.
(() => {
  const { api, escapeHtml, formatPrice, formatDate, statusBadge, paymentBadge, route, view, session } = Admin;

  function greeting() {
    const hour = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
    const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    const name = String(session()?.user?.name || "").split(/\s+/)[0];
    return name ? `${part}, ${escapeHtml(name)}.` : `${part}.`;
  }

  const stat = (label, value, detail = "", href = "") => {
    const body = `<span class="stat-label">${label}</span><strong>${value}</strong>${detail ? `<span class="stat-detail">${detail}</span>` : ""}`;
    return href ? `<a class="stat" href="${href}">${body}</a>` : `<div class="stat">${body}</div>`;
  };

  route("", async ({ isCurrent }) => {
    const { stats, lowStock, lowStockThreshold, recentOrders } = await api("/admin/dashboard");
    if (!isCurrent()) return;
    const inProgress = stats.openOrders - stats.pendingOrders;
    const todo = [];
    if (stats.pendingOrders) todo.push(`<a href="#/orders?status=Pending"><strong>${stats.pendingOrders}</strong> new order${stats.pendingOrders === 1 ? "" : "s"} to confirm</a>`);
    if (stats.awaitingUpi) todo.push(`<a href="#/orders?payment=pending"><strong>${stats.awaitingUpi}</strong> UPI payment${stats.awaitingUpi === 1 ? "" : "s"} to check</a>`);
    const outOfStock = lowStock.filter((item) => item.stock <= 0 && item.active);
    if (outOfStock.length) todo.push(`<a href="#/products?filter=low"><strong>${outOfStock.length}</strong> product${outOfStock.length === 1 ? " is" : "s are"} sold out</a>`);

    view().innerHTML = `
      <div class="view-heading"><div><p class="eyebrow">Dashboard</p><h1>${greeting()}</h1></div></div>
      ${todo.length ? `<div class="todo panel"><h2>To do</h2><ul>${todo.map((item) => `<li>${item}</li>`).join("")}</ul></div>` : `<div class="todo panel done"><p>All caught up. No new orders waiting.</p></div>`}
      <div class="stats">
        ${stat("New orders", stats.pendingOrders, "waiting for you to confirm", "#/orders?status=Pending")}
        ${stat("In progress", inProgress, "confirmed → shipped", "#/orders")}
        ${stat("Delivered", stats.completedOrders, `${stats.totalOrders} orders in total`, "#/orders?status=Delivered")}
        ${stat("Revenue", formatPrice(stats.revenue), `${formatPrice(stats.paidRevenue)} received · excludes cancelled`)}
        ${stat("Products", stats.activeProducts, `live in the shop · ${stats.totalProducts} in total`, "#/products")}
      </div>
      <div class="dashboard-grid">
        <section class="panel">
          <div class="panel-heading"><h2>Latest orders</h2><a class="text-link" href="#/orders">All orders</a></div>
          ${
            recentOrders.length
              ? `<div class="rows">${recentOrders
                  .map(
                    (order) => `<a class="row order-row" href="#/orders/${encodeURIComponent(order.id)}">
                      <span><strong>${escapeHtml(order.orderNumber)}</strong><small>${escapeHtml(order.customerName)} · ${formatDate(order.createdAt)}</small></span>
                      <span class="row-badges">${statusBadge(order.status)}${paymentBadge(order)}</span>
                      <strong class="row-amount">${formatPrice(order.total)}</strong>
                    </a>`,
                  )
                  .join("")}</div>`
              : '<p class="empty">No orders yet. They’ll appear here as soon as a customer checks out.</p>'
          }
        </section>
        <section class="panel">
          <div class="panel-heading"><h2>Low stock</h2><a class="text-link" href="#/settings">Alert at ${lowStockThreshold} or fewer</a></div>
          ${
            lowStock.length
              ? `<div class="rows">${lowStock
                  .map(
                    (item) => `<a class="row" href="#/products/${encodeURIComponent(item.id)}">
                      <span><strong>${escapeHtml(item.name)}</strong>${item.active ? "" : "<small>Hidden from shop</small>"}</span>
                      <span class="stock-pill ${item.stock <= 0 ? "out" : "low"}">${item.stock <= 0 ? "Sold out" : `${item.stock} left`}</span>
                    </a>`,
                  )
                  .join("")}</div>`
              : '<p class="empty">Everything is well stocked.</p>'
          }
        </section>
      </div>`;
  });
})();
