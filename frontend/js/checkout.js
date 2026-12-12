// Checkout: collects contact, address and payment, then places the order with POST /api/orders.
// The browser sends only product ids, quantities and personalisation; the server prices the order.
(() => {
  const { api, escapeHtml, formatPrice, imageAttributes, lineDetails, bagTotals, checkBag, Bag } = Kalakari;
  const ORDER_KEY = "kalakari-last-order";
  const REFERENCE_KEY = "kalakari-order-reference";
  const form = document.getElementById("checkout-form");
  const view = document.getElementById("checkout-view");
  const notice = document.getElementById("checkout-notice");
  const summary = document.getElementById("checkout-summary");
  const formError = document.getElementById("form-error");
  const submit = document.getElementById("place-order");
  let state = { lines: [], settings: { deliveryCharge: 0, freeDeliveryThreshold: null, upiId: null } };
  let submitting = false;

  // ---------- validation (mirrors api/_lib/validation.js orderInput) ----------
  const digits = (value) => String(value || "").replace(/\D/g, "");
  const phoneDigits = (value) => digits(value).replace(/^(?:91|0)(\d{10})$/, "$1");

  const rules = {
    name: (value) => (value.trim() ? "" : "Please enter your name."),
    phone: (value) => (/^\d{10}$/.test(phoneDigits(value)) ? "" : "Please enter a 10-digit mobile number."),
    email: (value) => (!value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? "" : "Please check your email address, or leave it blank."),
    address: (value) => (value.trim().length >= 8 ? "" : "Please enter your full address, including house number and area."),
    city: (value) => (value.trim() ? "" : "Please enter your city."),
    pincode: (value) => (/^\d{6}$/.test(digits(value)) ? "" : "Please enter a 6-digit PIN code."),
    state: (value) => (value ? "" : "Please choose your state."),
  };

  function setFieldError(name, message) {
    const field = form.elements[name];
    const error = document.getElementById(`${name}-error`);
    if (message) field.setAttribute("aria-invalid", "true");
    else field.removeAttribute("aria-invalid");
    error.textContent = message;
  }

  function validate() {
    let first = null;
    for (const [name, rule] of Object.entries(rules)) {
      const message = rule(form.elements[name].value);
      setFieldError(name, message);
      if (message && !first) first = form.elements[name];
    }
    return first;
  }

  // Re-check a field once the customer leaves it, and clear its error as soon as it is fixed.
  for (const name of Object.keys(rules)) {
    const field = form.elements[name];
    field.addEventListener("blur", () => {
      if (field.value || field.hasAttribute("aria-invalid")) setFieldError(name, rules[name](field.value));
    });
    field.addEventListener("input", () => {
      if (field.hasAttribute("aria-invalid") && !rules[name](field.value)) setFieldError(name, "");
    });
  }
  form.elements.pincode.addEventListener("input", (event) => {
    event.target.value = digits(event.target.value).slice(0, 6);
  });

  // ---------- rendering ----------
  function showNotice(html) {
    notice.innerHTML = html ? `<div class="notice" role="status">${html}</div>` : "";
  }

  function renderPayment() {
    const options = document.getElementById("payment-options");
    if (!state.settings.upiId || options.querySelector('[value="upi"]')) return;
    options.insertAdjacentHTML(
      "beforeend",
      '<label class="payment-option"><input type="radio" name="paymentMethod" value="upi" /><span><strong>UPI</strong><small>Pay with any UPI app right after you place the order.</small></span></label>',
    );
  }

  function renderSummary() {
    const { subtotal, delivery, total } = bagTotals(state.lines, state.settings);
    const count = state.lines.reduce((total, line) => total + line.quantity, 0);
    // On small screens the item list starts folded so the form is near the top; it is always open on wide screens.
    const open = window.matchMedia("(min-width: 900px)").matches ? "open" : "";
    summary.innerHTML = `<h2 id="summary-heading">Your order</h2>
      <details class="summary-details" ${open}>
      <summary><span><span class="show-label">Show</span><span class="hide-label">Hide</span> ${count} item${count === 1 ? "" : "s"}</span><span>${formatPrice(total)}</span></summary>
      <ul class="summary-lines">${state.lines
        .map(
          (line) => `<li>
            <div class="summary-image"><img ${imageAttributes(line.image, { sizes: "64px" })} alt="" /><span class="summary-qty" aria-label="Quantity ${line.quantity}">${line.quantity}</span></div>
            <div><strong>${escapeHtml(line.name)}</strong>${lineDetails(line)}</div>
            <span>${formatPrice(line.price * line.quantity)}</span>
          </li>`,
        )
        .join("")}</ul>
      </details>
      <dl>
        <div><dt>Subtotal</dt><dd>${formatPrice(subtotal)}</dd></div>
        <div><dt>Delivery</dt><dd>${delivery ? formatPrice(delivery) : "Free"}</dd></div>
        <div class="total"><dt>Total</dt><dd>${formatPrice(total)}</dd></div>
      </dl>
      <a class="text-link" href="/cart">Edit bag</a>`;
    submit.textContent = `Place order · ${formatPrice(total)}`;
  }

  function showFormError(message, link) {
    formError.innerHTML = `<p>${escapeHtml(message)}</p>${link ? `<a href="${link.href}">${escapeHtml(link.label)}</a>` : ""}`;
    formError.hidden = false;
    formError.focus();
  }

  function setSubmitting(value) {
    submitting = value;
    submit.disabled = value;
    submit.setAttribute("aria-busy", String(value));
    if (value) submit.textContent = "Placing your order…";
    else renderSummary();
  }

  // ---------- placing the order ----------
  /**
   * One reference per bag: if the connection drops after the server placed the order, pressing the button
   * again returns that same order instead of placing a second one. A different bag gets a new reference.
   */
  function orderReference(items) {
    const key = JSON.stringify(items);
    try {
      const saved = JSON.parse(sessionStorage.getItem(REFERENCE_KEY) || "null");
      if (saved?.key === key) return saved.reference;
    } catch {
      // fall through to a new reference
    }
    const reference = crypto.randomUUID();
    try {
      sessionStorage.setItem(REFERENCE_KEY, JSON.stringify({ key, reference }));
    } catch {
      // Without storage a retry just gets a new reference.
    }
    return reference;
  }

  async function placeOrder(payload) {
    const response = await fetch("/api/orders", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(payload) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(body?.error?.message || "We couldn’t place your order. Please try again.");
      error.status = response.status;
      throw error;
    }
    return body.order;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting) return;
    formError.hidden = true;
    const invalid = validate();
    if (invalid) {
      invalid.focus();
      return;
    }
    const value = (name) => form.elements[name].value.trim();
    const paymentMethod = form.elements.paymentMethod.value || "cod";
    const payload = {
      customer: { name: value("name"), phone: phoneDigits(value("phone")), email: value("email") },
      shipping: { address: value("address"), city: value("city"), state: value("state"), pincode: digits(value("pincode")) },
      paymentMethod,
      notes: value("notes"),
      kc_check: form.elements.kc_check?.value || "",
      items: Bag.toOrderItems(state.lines),
    };
    payload.clientReference = orderReference(payload.items);

    setSubmitting(true);
    try {
      const order = await placeOrder(payload);
      // Kept for this browser tab only, so the confirmation page can show it. Nothing personal is stored long-term.
      sessionStorage.setItem(ORDER_KEY, JSON.stringify({ order, upiId: paymentMethod === "upi" ? state.settings.upiId : null }));
      Bag.write([]);
      sessionStorage.removeItem(REFERENCE_KEY);
      window.location.replace("/order-confirmed");
    } catch (caught) {
      setSubmitting(false);
      if (caught.status === 400 && /stock|unavailable/i.test(caught.message)) {
        showFormError(`${caught.message} Your bag has been updated, please check it before ordering.`, { href: "/cart", label: "Review your bag" });
        load();
      } else if (caught.status === 400) {
        showFormError(caught.message);
      } else {
        // Network failure or server error: the order was most likely not placed, and the form keeps everything typed.
        showFormError("We couldn’t reach our shop just now. Your details are still here, so please try again in a moment.");
      }
    }
  });

  // ---------- loading ----------
  async function load() {
    if (!Bag.read().length) {
      view.hidden = true;
      notice.innerHTML = '<div class="empty-state large"><p>Your bag is empty, so there’s nothing to check out yet.</p><a class="button button-dark" href="/shop">Explore the collection <span aria-hidden="true">↗</span></a></div>';
      return;
    }
    try {
      const result = await checkBag();
      state = { lines: result.lines, settings: result.settings };
      if (result.lines.some((line) => line.unavailable)) {
        view.hidden = true;
        showNotice('Some pieces in your bag are no longer available. <a href="/cart">Review your bag</a> to continue.');
        return;
      }
      if (!result.lines.length) return load();
      showNotice(result.notes.map((note) => `<p>${escapeHtml(note)}</p>`).join(""));
      renderPayment();
      renderSummary();
      view.hidden = false;
    } catch {
      view.hidden = true;
      showNotice('We couldn’t load your bag just now. <a href="">Refresh the page</a> to try again.');
    }
  }

  load();
})();
