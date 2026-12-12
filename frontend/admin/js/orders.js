// Orders: list with filters, and the order page where the owner confirms, ships and marks payments.
(() => {
  const { api, escapeHtml, formatPrice, formatDate, statusBadge, paymentBadge, whatsappUrl, route, go, setQuery, view, toast, STATUSES, PAYMENT_STATUSES, PAYMENT_LABELS, METHOD_LABELS } = Admin;
  const PAGE_SIZE = 30;
  const NEXT_STEP = { Pending: "Confirmed", Confirmed: "Processing", Processing: "Packed", Packed: "Shipped", Shipped: "Delivered" };
  const CUSTOM_LABELS = { colour: "Colour", size: "Size", nameText: "Name / text", giftMessage: "Gift message", instructions: "Instructions" };

  // ---------- list ----------
  const orderRow = (order) => `<a class="row order-row" href="#/orders/${encodeURIComponent(order.id)}">
      <span><strong>${escapeHtml(order.orderNumber)}</strong><small>${escapeHtml(order.customerName)} · ${escapeHtml(order.customerPhone)}</small></span>
      <span class="muted small">${formatDate(order.createdAt)} · ${order.itemCount} item${order.itemCount === 1 ? "" : "s"}</span>
      <span class="row-badges">${statusBadge(order.status)}${paymentBadge(order)}</span>
      <strong class="row-amount">${formatPrice(order.total)}</strong>
    </a>`;

  route("orders", async ({ query, isCurrent }) => {
    const filters = { status: query.get("status") || "", payment: query.get("payment") || "", q: query.get("q") || "" };
    view().innerHTML = `
      <div class="view-heading"><div><p class="eyebrow">Orders</p><h1>Orders</h1></div></div>
      <div class="toolbar">
        <div class="chips" role="group" aria-label="Order status">
          ${["", ...STATUSES].map((status) => `<button type="button" class="chip" data-status="${status}" aria-pressed="${status === filters.status}">${status || "All"}</button>`).join("")}
        </div>
        <div class="toolbar-row">
          <label class="search"><span class="visually-hidden">Search orders</span><input type="search" id="order-search" placeholder="Order number, name or phone" value="${escapeHtml(filters.q)}" /></label>
          <label><span class="visually-hidden">Payment</span><select id="payment-filter">
            <option value="">Any payment</option>
            ${PAYMENT_STATUSES.map((status) => `<option value="${status}" ${status === filters.payment ? "selected" : ""}>${PAYMENT_LABELS[status]}</option>`).join("")}
          </select></label>
        </div>
      </div>
      <section class="panel"><div class="rows" id="order-rows"><p class="loading">Loading…</p></div><button class="button button-outline load-more" id="load-more" type="button" hidden>Show more</button></section>`;

    const rows = document.getElementById("order-rows");
    const more = document.getElementById("load-more");
    let offset = 0;
    let request = 0;

    async function load(append = false) {
      const mine = ++request;
      const params = new URLSearchParams({ limit: PAGE_SIZE, offset });
      if (filters.status) params.set("status", filters.status);
      if (filters.payment) params.set("payment", filters.payment);
      if (filters.q) params.set("q", filters.q);
      const { orders, hasMore } = await api(`/orders?${params}`);
      if (mine !== request || !isCurrent()) return;
      const html = orders.map(orderRow).join("");
      if (append) rows.insertAdjacentHTML("beforeend", html);
      else rows.innerHTML = html || `<p class="empty">${filters.q || filters.status || filters.payment ? "No orders match these filters." : "No orders yet. They’ll appear here as soon as a customer checks out."}</p>`;
      more.hidden = !hasMore;
    }

    const refresh = () => {
      setQuery("orders", filters);
      offset = 0;
      load().catch((caught) => toast(caught.message, "error"));
    };

    view().querySelector(".chips").addEventListener("click", (event) => {
      const chip = event.target.closest("[data-status]");
      if (!chip) return;
      filters.status = chip.dataset.status;
      view().querySelectorAll(".chip").forEach((item) => item.setAttribute("aria-pressed", String(item === chip)));
      refresh();
    });
    document.getElementById("payment-filter").addEventListener("change", (event) => {
      filters.payment = event.target.value;
      refresh();
    });
    let timer;
    document.getElementById("order-search").addEventListener("input", (event) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        filters.q = event.target.value.trim();
        refresh();
      }, 300);
    });
    more.addEventListener("click", () => {
      offset += PAGE_SIZE;
      load(true).catch((caught) => toast(caught.message, "error"));
    });
    await load();
  });

  // ---------- order page ----------
  function itemHtml(item) {
    const custom = item.customization || {};
    const details = Object.entries(CUSTOM_LABELS)
      .filter(([key]) => custom[key])
      .map(([key, label]) => `<div class="${key === "giftMessage" || key === "nameText" || key === "instructions" ? "personal" : ""}"><dt>${label}</dt><dd>${escapeHtml(custom[key])}</dd></div>`)
      .join("");
    return `<li class="order-item">
      <div class="item-main"><strong>${escapeHtml(item.productName)}</strong><span class="muted">${item.quantity} × ${formatPrice(item.price)}</span></div>
      <strong>${formatPrice(item.subtotal)}</strong>
      ${details ? `<dl class="item-details">${details}</dl>` : ""}
    </li>`;
  }

  function historyHtml(history = []) {
    if (!history.length) return '<p class="empty">No changes recorded yet.</p>';
    return `<ol class="timeline">${[...history]
      .reverse()
      .map((entry) => `<li><strong>${escapeHtml(entry.status)}</strong><span class="muted small">${formatDate(entry.at)}${entry.by && !/^[0-9a-f-]{36}$/.test(entry.by) ? ` · ${escapeHtml(entry.by)}` : ""}</span>${entry.note ? `<p>${escapeHtml(entry.note)}</p>` : ""}</li>`)
      .join("")}</ol>`;
  }

  function addressText(order) {
    const shipping = order.shipping || {};
    return [shipping.name, shipping.address, `${[shipping.city, shipping.state].filter(Boolean).join(", ")} ${shipping.pincode || ""}`.trim(), shipping.phone].filter(Boolean).join("\n");
  }

  function renderOrder(order) {
    const cancelled = order.status === "Cancelled";
    const next = NEXT_STEP[order.status];
    const customer = order.customer || {};
    const phone = customer.phone || order.shipping?.phone || "";
    const hasPersonalisation = (order.items || []).some((item) => ["giftMessage", "nameText", "instructions"].some((key) => item.customization?.[key]));
    const message = `Hi ${String(customer.name || "").split(/\s+/)[0] || "there"}, this is Kalakari Creation about your order ${order.orderNumber}.`;

    view().innerHTML = `
      <a class="back-link" href="#/orders">← Orders</a>
      <div class="view-heading">
        <div>
          <p class="eyebrow">Placed ${formatDate(order.createdAt)}</p>
          <h1>${escapeHtml(order.orderNumber)}</h1>
          <div class="row-badges">${statusBadge(order.status)}${paymentBadge(order)}</div>
        </div>
        <div class="heading-actions no-print">
          <a class="button button-outline" href="${whatsappUrl(phone, message)}" target="_blank" rel="noopener">WhatsApp</a>
          <a class="button button-outline" href="tel:+91${escapeHtml(phone)}">Call</a>
          <button class="button button-outline" type="button" id="print-order">Print</button>
        </div>
      </div>

      <div class="order-grid">
        <div class="order-main">
          ${hasPersonalisation ? '<p class="callout">This order has personalisation. Check the details below before making it.</p>' : ""}
          <section class="panel">
            <h2>Items</h2>
            <ul class="order-items">${(order.items || []).map(itemHtml).join("")}</ul>
            <dl class="totals">
              <div><dt>Subtotal</dt><dd>${formatPrice(order.subtotal)}</dd></div>
              <div><dt>Delivery</dt><dd>${Number(order.deliveryCharge) ? formatPrice(order.deliveryCharge) : "Free"}</dd></div>
              <div class="total"><dt>Total</dt><dd>${formatPrice(order.total)}</dd></div>
              <div><dt>Payment</dt><dd>${escapeHtml(METHOD_LABELS[order.paymentMethod] || order.paymentMethod)} · ${escapeHtml(PAYMENT_LABELS[order.paymentStatus] || order.paymentStatus)}</dd></div>
            </dl>
          </section>
          ${order.notes ? `<section class="panel"><h2>Customer’s note</h2><p class="customer-note">${escapeHtml(order.notes)}</p></section>` : ""}
          <section class="panel">
            <h2>Deliver to</h2>
            <p class="address">${escapeHtml(addressText(order)).replace(/\n/g, "<br />")}</p>
            <button class="text-button no-print" type="button" id="copy-address">Copy address</button>
          </section>
        </div>

        <aside class="order-side">
          <section class="panel no-print">
            <h2>Update order</h2>
            ${
              cancelled
                ? '<p class="muted">This order was cancelled and its stock was returned. Cancelled orders can’t be reopened.</p>'
                : next
                  ? `<button class="button button-dark next-step" type="button" data-next="${next}">Mark as ${next}</button>`
                  : ""
            }
            <form id="order-form" class="stack">
              <div class="field"><label for="order-status">Order status</label>
                <select id="order-status" name="status" ${cancelled ? "disabled" : ""}>${STATUSES.map((status) => `<option ${status === order.status ? "selected" : ""}>${status}</option>`).join("")}</select>
              </div>
              <div class="field"><label for="payment-status">Payment</label>
                <select id="payment-status" name="paymentStatus">${PAYMENT_STATUSES.map((status) => `<option value="${status}" ${status === order.paymentStatus ? "selected" : ""}>${PAYMENT_LABELS[status]}</option>`).join("")}</select>
                ${order.paymentMethod === "upi" && order.paymentStatus === "pending" ? '<small class="hint">Check the customer’s UPI screenshot against your bank app before marking it paid.</small>' : ""}
              </div>
              <div class="field"><label for="order-note">Note <span class="muted">(only you see this)</span></label><textarea id="order-note" name="note" rows="2" maxlength="500" placeholder="e.g. Shipped with Delhivery, AWB 1234"></textarea></div>
              <button class="button button-outline" type="submit">Save changes</button>
            </form>
          </section>
          <section class="panel">
            <h2>Customer</h2>
            <p><strong>${escapeHtml(customer.name || order.shipping?.name || "")}</strong></p>
            <p><a href="tel:+91${escapeHtml(phone)}">${escapeHtml(phone)}</a>${customer.email ? `<br /><a href="mailto:${escapeHtml(customer.email)}">${escapeHtml(customer.email)}</a>` : ""}</p>
            <a class="text-link no-print" href="#/customers?q=${encodeURIComponent(phone)}">Their order history</a>
          </section>
          <section class="panel">
            <h2>History</h2>
            ${historyHtml(order.history)}
          </section>
        </aside>
      </div>`;
  }

  async function save(order, changes) {
    if (changes.status === "Cancelled" && order.status !== "Cancelled") {
      if (!window.confirm(`Cancel order ${order.orderNumber}?\n\nIts items go back into stock. A cancelled order can’t be reopened.`)) return null;
    }
    const { order: updated } = await api(`/orders/${encodeURIComponent(order.id)}`, { method: "PATCH", body: changes });
    toast("Order updated");
    return updated;
  }

  route("orders/:id", async ({ params, isCurrent }) => {
    let { order } = await api(`/orders/${encodeURIComponent(params.id)}`);
    if (!isCurrent()) return;

    const bind = () => {
      document.getElementById("print-order").addEventListener("click", () => window.print());
      document.getElementById("copy-address").addEventListener("click", async (event) => {
        try {
          await navigator.clipboard.writeText(addressText(order));
          event.target.textContent = "Copied";
        } catch {
          event.target.textContent = "Select the address to copy it";
        }
      });
      const nextButton = view().querySelector("[data-next]");
      nextButton?.addEventListener("click", async () => {
        nextButton.disabled = true;
        try {
          const updated = await save(order, { status: nextButton.dataset.next });
          if (updated) order = updated;
        } catch (caught) {
          toast(caught.message, "error");
        }
        renderOrder(order);
        bind();
      });
      document.getElementById("order-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.target;
        const changes = {};
        if (!form.status.disabled && form.status.value !== order.status) changes.status = form.status.value;
        if (form.paymentStatus.value !== order.paymentStatus) changes.paymentStatus = form.paymentStatus.value;
        if (form.note.value.trim()) changes.note = form.note.value.trim();
        if (!Object.keys(changes).length) return toast("Nothing has changed");
        const button = form.querySelector("button[type=submit]");
        button.disabled = true;
        try {
          const updated = await save(order, changes);
          if (updated) order = updated;
          renderOrder(order);
          bind();
        } catch (caught) {
          toast(caught.message, "error");
          button.disabled = false;
        }
      });
    };

    renderOrder(order);
    bind();
  });

  // Lets other screens open an order by number (e.g. the customers list).
  Admin.openOrder = (idOrNumber) => go(`orders/${encodeURIComponent(idOrNumber)}`);
})();
