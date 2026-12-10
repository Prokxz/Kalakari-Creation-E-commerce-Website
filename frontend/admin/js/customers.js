// Customers: a simple list built from orders (no full CRM in V1).
(() => {
  const { api, escapeHtml, formatPrice, formatDay, whatsappUrl, route, setQuery, view } = Admin;

  route("customers", async ({ query, isCurrent }) => {
    let q = query.get("q") || "";
    view().innerHTML = `
      <div class="view-heading"><div><p class="eyebrow">People</p><h1>Customers</h1><p class="muted">Everyone who has ordered, matched by phone number.</p></div></div>
      <div class="toolbar"><div class="toolbar-row"><label class="search"><span class="visually-hidden">Search customers</span><input type="search" id="customer-search" placeholder="Name, phone or email" value="${escapeHtml(q)}" /></label></div></div>
      <section class="panel"><div class="rows" id="customer-rows"><p class="loading">Loading…</p></div></section>`;
    const rows = document.getElementById("customer-rows");
    let request = 0;

    async function load() {
      const mine = ++request;
      const { customers } = await api(`/customers${q ? `?q=${encodeURIComponent(q)}` : ""}`);
      if (mine !== request || !isCurrent()) return;
      rows.innerHTML = customers.length
        ? customers
            .map(
              (customer) => `<div class="row customer-row">
                <span><strong>${escapeHtml(customer.name)}</strong><small><a href="${whatsappUrl(customer.phone)}" target="_blank" rel="noopener">${escapeHtml(customer.phone)}</a>${customer.email ? ` · ${escapeHtml(customer.email)}` : ""}</small></span>
                <span class="muted small">${customer.orders} order${customer.orders === 1 ? "" : "s"}${customer.lastOrderAt ? ` · last ${formatDay(customer.lastOrderAt)}` : ""}</span>
                ${customer.lastOrderNumber ? `<a class="text-link" href="#/orders/${encodeURIComponent(customer.lastOrderNumber)}">${escapeHtml(customer.lastOrderNumber)}</a>` : "<span></span>"}
                <strong class="row-amount">${formatPrice(customer.totalSpent)}</strong>
              </div>`,
            )
            .join("")
        : `<p class="empty">${q ? "No customers match." : "No customers yet. They’ll appear after their first order."}</p>`;
    }

    let timer;
    document.getElementById("customer-search").addEventListener("input", (event) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        q = event.target.value.trim();
        setQuery("customers", { q });
        load();
      }, 300);
    });
    await load();
  });
})();
