// Order confirmation. Shows the order the checkout just placed (kept in sessionStorage for this tab only).
(() => {
  const { escapeHtml, formatPrice } = Kalakari;
  const ORDER_KEY = "kalakari-last-order";
  const view = document.getElementById("order-view");
  const UPI_ID_PATTERN = /^[\w.-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

  function saved() {
    try {
      return JSON.parse(sessionStorage.getItem(ORDER_KEY) || "null");
    } catch {
      return null;
    }
  }

  const whatsappLink = (text) => Kalakari.whatsappUrl(text);

  /** upi:// link that opens the customer's UPI app with the amount and order number filled in. */
  function upiLink(upiId, order) {
    const params = [
      ["pa", upiId],
      ["pn", "Kalakari Creation"],
      ["am", Number(order.total).toFixed(2)],
      ["cu", "INR"],
      ["tn", `Order ${order.orderNumber}`],
    ];
    // UPI apps expect the "@" in the payee ID as-is.
    return `upi://pay?${params.map(([key, value]) => `${key}=${encodeURIComponent(value).replace(/%40/g, "@")}`).join("&")}`;
  }

  function nextSteps(order, upiId) {
    if (order.paymentMethod === "upi" && upiId && UPI_ID_PATTERN.test(upiId)) {
      const message = `Hi Kalakari Creation, I've paid ${formatPrice(order.total)} by UPI for order ${order.orderNumber}. Screenshot attached.`;
      return `<section class="pay-box" aria-labelledby="pay-heading">
        <h2 id="pay-heading">Pay ${formatPrice(order.total)} by UPI</h2>
        <ol class="steps">
          <li>Pay with any UPI app (Google Pay, PhonePe, Paytm…). On your phone, tap the button. Otherwise, pay to the UPI ID below.</li>
          <li>Add your order number <strong>${escapeHtml(order.orderNumber)}</strong> in the payment note.</li>
          <li>Send us the payment screenshot on WhatsApp so we can start making your order.</li>
        </ol>
        <a class="button button-dark upi-button" href="${escapeHtml(upiLink(upiId, order))}">Pay with UPI app</a>
        <div class="upi-id"><span>UPI ID</span><code>${escapeHtml(upiId)}</code><button type="button" class="text-button" data-copy="${escapeHtml(upiId)}">Copy</button></div>
        <a class="button button-outline" href="${escapeHtml(whatsappLink(message))}" rel="noopener">Send screenshot on WhatsApp <span aria-hidden="true">↗</span></a>
        <p class="muted small">Your order is reserved. We start making it once your payment is confirmed.</p>
      </section>`;
    }
    const message = `Hi Kalakari Creation, I just placed order ${order.orderNumber}.`;
    return `<section class="pay-box" aria-labelledby="pay-heading">
      <h2 id="pay-heading">What happens next</h2>
      <ol class="steps">
        <li>We’ll call or WhatsApp you on <strong>${escapeHtml(order.customer?.phone || "your number")}</strong> to confirm your order and delivery date.</li>
        <li>We make and pack your order by hand.</li>
        <li>Pay <strong>${formatPrice(order.total)}</strong> in cash when it arrives.</li>
      </ol>
      <a class="button button-outline" href="${escapeHtml(whatsappLink(message))}" rel="noopener">Questions? WhatsApp us <span aria-hidden="true">↗</span></a>
    </section>`;
  }

  function itemDetails(item) {
    const custom = item.customization || {};
    const labels = { colour: "Colour", size: "Size", nameText: "Name", giftMessage: "Gift message", instructions: "Note" };
    const details = Object.entries(labels)
      .filter(([key]) => custom[key])
      .map(([key, label]) => `<li>${label}: ${escapeHtml(custom[key])}</li>`);
    return details.length ? `<ul class="line-details">${details.join("")}</ul>` : "";
  }

  function render({ order, upiId }) {
    const firstName = String(order.customer?.name || "").split(/\s+/)[0];
    const shipping = order.shipping || {};
    document.title = `Order ${order.orderNumber} | Kalakari Creation`;
    view.innerHTML = `<div class="order-heading">
        <p class="eyebrow">Order placed</p>
        <h1>Thank you${firstName ? `, ${escapeHtml(firstName)}` : ""}.</h1>
        <p class="order-number">Your order number is <strong>${escapeHtml(order.orderNumber)}</strong></p>
        <p class="muted small">Please keep this number. We’ll use it in every message about your order.</p>
      </div>
      <div class="order-layout">
        ${nextSteps(order, upiId)}
        <aside class="bag-summary" aria-labelledby="order-summary-heading">
          <h2 id="order-summary-heading">Order summary</h2>
          <ul class="summary-lines plain">${(order.items || [])
            .map((item) => `<li><div><strong>${escapeHtml(item.productName)}</strong> × ${item.quantity}${itemDetails(item)}</div><span>${formatPrice(item.subtotal)}</span></li>`)
            .join("")}</ul>
          <dl>
            <div><dt>Subtotal</dt><dd>${formatPrice(order.subtotal)}</dd></div>
            <div><dt>Delivery</dt><dd>${Number(order.deliveryCharge) ? formatPrice(order.deliveryCharge) : "Free"}</dd></div>
            <div class="total"><dt>Total</dt><dd>${formatPrice(order.total)}</dd></div>
            <div><dt>Payment</dt><dd>${order.paymentMethod === "upi" ? "UPI" : "Cash on delivery"}</dd></div>
          </dl>
          <h3>Delivering to</h3>
          <p class="address">${escapeHtml(shipping.name || order.customer?.name || "")}<br />${escapeHtml(shipping.address || "")}<br />${escapeHtml([shipping.city, shipping.state].filter(Boolean).join(", "))} ${escapeHtml(shipping.pincode || "")}</p>
        </aside>
      </div>
      <a class="text-link" href="/shop">Continue shopping <span aria-hidden="true">→</span></a>`;
  }

  view.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-copy]");
    if (!button) return;
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select and copy the ID";
    }
  });

  const data = saved();
  if (data?.order?.orderNumber) render(data);
  else
    view.innerHTML = `<div class="empty-state large"><h1>No recent order here</h1><p>If you placed an order, we’ll contact you on the phone number you gave us. Need help? <a href="${whatsappLink("Hi Kalakari Creation, I have a question about my order.")}" rel="noopener">Message us</a>.</p><a class="button button-dark" href="/shop">Browse the shop <span aria-hidden="true">→</span></a></div>`;
})();
