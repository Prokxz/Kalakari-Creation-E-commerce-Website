// Bag page. The bag lives in the browser, so every visit re-checks it against live prices and stock.
// Totals shown here are an estimate; the server recalculates everything when the order is placed.
(() => {
  const { escapeHtml, formatPrice, imageAttributes, productUrl, maxQuantity, lineDetails, bagTotals, checkBag, Bag } = Kalakari;
  const view = document.getElementById("bag-view");
  let productsById = new Map();
  let settings = { deliveryCharge: 0, freeDeliveryThreshold: null };

  /** Most of this line's product the customer can still have, given the other lines in the bag. */
  function lineMax(line, lines = Bag.read()) {
    const product = productsById.get(line.productId);
    if (!product) return line.quantity;
    const others = lines.filter((item) => item.productId === line.productId && item.key !== line.key).reduce((total, item) => total + item.quantity, 0);
    return Math.max(1, maxQuantity(product) - others);
  }

  function lineHtml(line, index, lines) {
    const url = productUrl({ slug: line.slug, id: line.productId });
    const name = escapeHtml(line.name);
    if (line.unavailable) {
      return `<li class="bag-line unavailable">
        <div class="line-image"><img ${imageAttributes(line.image, { sizes: "120px" })} alt="" /></div>
        <div class="line-body"><h2>${name}</h2><p class="stock-note sold-out">No longer available</p></div>
        <button class="text-button" type="button" data-remove="${escapeHtml(line.key)}">Remove</button>
      </li>`;
    }
    const max = lineMax(line, lines);
    return `<li class="bag-line">
      <a class="line-image" href="${url}" tabindex="-1" aria-hidden="true"><img ${imageAttributes(line.image, { sizes: "120px" })} alt="" /></a>
      <div class="line-body">
        <h2><a href="${url}">${name}</a></h2>
        ${lineDetails(line)}
        <p class="muted">${formatPrice(line.price)} each${line.madeToOrder ? " · Made to order" : ""}</p>
        <div class="line-actions">
          <div class="quantity small" role="group" aria-label="Quantity for ${name}">
            <button type="button" data-step="-1" data-key="${escapeHtml(line.key)}" aria-label="Decrease quantity" ${line.quantity <= 1 ? "disabled" : ""}>−</button>
            <span aria-live="polite">${line.quantity}</span>
            <button type="button" data-step="1" data-key="${escapeHtml(line.key)}" aria-label="Increase quantity" ${line.quantity >= max ? "disabled" : ""}>+</button>
          </div>
          <button class="text-button" type="button" data-remove="${escapeHtml(line.key)}">Remove</button>
        </div>
      </div>
      <strong class="line-total">${formatPrice(line.price * line.quantity)}</strong>
    </li>`;
  }

  function summaryHtml(lines) {
    const available = lines.length > 0 && lines.every((line) => !line.unavailable);
    const { subtotal, delivery, total, freeDeliveryGap } = bagTotals(lines, settings);
    const freeHint = freeDeliveryGap ? `<p class="free-hint">Add ${formatPrice(freeDeliveryGap)} more for free delivery.</p>` : "";
    return `<aside class="bag-summary" aria-labelledby="summary-heading">
      <h2 id="summary-heading">Order summary</h2>
      <dl>
        <div><dt>Subtotal</dt><dd>${formatPrice(subtotal)}</dd></div>
        <div><dt>Delivery</dt><dd>${delivery ? formatPrice(delivery) : "Free"}</dd></div>
        <div class="total"><dt>Total</dt><dd>${formatPrice(total)}</dd></div>
      </dl>
      ${freeHint}
      ${available ? `<a class="button button-dark checkout-button" href="/checkout">Checkout <span aria-hidden="true">→</span></a>` : `<button class="button button-dark checkout-button" type="button" disabled>Checkout</button><p class="muted small">Remove unavailable pieces to continue.</p>`}
      <p class="muted small">Cash on delivery available. Questions? <a href="${Kalakari.whatsappUrl("Hi Kalakari Creation, I have a question about my order.")}" rel="noopener">Message us on WhatsApp</a>.</p>
    </aside>`;
  }

  function render(lines, notes = []) {
    if (!lines.length) {
      view.innerHTML = `<div class="empty-state large"><p>Your bag is waiting for something lovely.</p><a class="button button-dark" href="/shop">Explore the collection <span aria-hidden="true">↗</span></a></div>`;
      return;
    }
    const noteHtml = notes.length ? `<div class="notice" role="status">${notes.map((note) => `<p>${escapeHtml(note)}</p>`).join("")}</div>` : "";
    view.innerHTML = `${noteHtml}<div class="bag-layout">
      <div><ul class="bag-lines">${lines.map(lineHtml).join("")}</ul><a class="text-link" href="/shop">Continue shopping <span aria-hidden="true">→</span></a></div>
      ${summaryHtml(lines)}
    </div>`;
  }

  view.addEventListener("click", (event) => {
    const remove = event.target.closest("[data-remove]");
    if (remove) {
      render(Bag.remove(remove.dataset.remove));
      return;
    }
    const step = event.target.closest("[data-step]");
    if (step) {
      const line = Bag.read().find((item) => item.key === step.dataset.key);
      if (!line) return;
      const next = Math.max(1, Math.min(lineMax(line), line.quantity + Number(step.dataset.step)));
      render(Bag.setQuantity(line.key, next));
    }
  });

  async function load() {
    const lines = Bag.read();
    if (!lines.length) return render([]);
    try {
      const result = await checkBag();
      productsById = result.productsById;
      settings = result.settings;
      render(result.lines, result.notes);
    } catch {
      view.innerHTML = '<p class="empty-state">We couldn’t check your bag against the latest prices. Please refresh the page to try again.</p>';
    }
  }

  load();
})();
