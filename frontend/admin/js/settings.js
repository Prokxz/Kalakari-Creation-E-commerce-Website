// Settings: delivery charges, UPI ID and the low-stock alert level.
(() => {
  const { api, escapeHtml, route, view, toast } = Admin;

  route("settings", async ({ isCurrent }) => {
    const { settings } = await api("/admin/settings");
    if (!isCurrent()) return;
    view().innerHTML = `
      <div class="view-heading"><div><p class="eyebrow">Shop</p><h1>Settings</h1></div></div>
      <form id="settings-form" class="settings" novalidate>
        <section class="panel">
          <h2>Delivery</h2>
          <div class="field-row">
            <div class="field"><label for="delivery-charge">Delivery charge (₹)</label><input id="delivery-charge" name="deliveryCharge" type="number" inputmode="decimal" min="0" step="1" required value="${escapeHtml(settings.deliveryCharge)}" /><small class="hint">Added to every order. Use 0 for free delivery.</small></div>
            <div class="field"><label for="free-threshold">Free delivery from (₹)</label><input id="free-threshold" name="freeDeliveryThreshold" type="number" inputmode="decimal" min="1" step="1" value="${escapeHtml(settings.freeDeliveryThreshold ?? "")}" placeholder="No free delivery" /><small class="hint">Orders of this amount or more ship free. Leave empty to always charge.</small></div>
          </div>
        </section>
        <section class="panel">
          <h2>UPI payments</h2>
          <div class="field"><label for="upi-id">Your UPI ID</label><input id="upi-id" name="upiId" autocomplete="off" spellcheck="false" value="${escapeHtml(settings.upiId || "")}" placeholder="e.g. kalakari@okaxis" /><small class="hint">When set, customers can choose UPI at checkout and pay to this ID. Leave empty to offer cash on delivery only. Double-check it: payments go straight to this ID.</small></div>
        </section>
        <section class="panel">
          <h2>Stock alerts</h2>
          <div class="field"><label for="low-stock">Warn me when stock is at or below</label><input id="low-stock" name="lowStockThreshold" type="number" inputmode="numeric" min="0" step="1" value="${escapeHtml(settings.lowStockThreshold)}" /><small class="hint">Products at this level show on the dashboard.</small></div>
        </section>
        <p class="form-message error" id="settings-error" role="alert"></p>
        <button class="button button-dark" type="submit">Save settings</button>
      </form>`;

    const form = document.getElementById("settings-form");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const error = document.getElementById("settings-error");
      error.textContent = "";
      const upiId = form.upiId.value.trim();
      if (upiId && upiId !== (settings.upiId || "") && !window.confirm(`Customers will pay to “${upiId}”.\n\nIs this UPI ID exactly right?`)) return;
      const button = form.querySelector("button[type=submit]");
      button.disabled = true;
      try {
        const result = await api("/admin/settings", {
          method: "PUT",
          body: { deliveryCharge: form.deliveryCharge.value, freeDeliveryThreshold: form.freeDeliveryThreshold.value, upiId, lowStockThreshold: form.lowStockThreshold.value },
        });
        Object.assign(settings, result.settings);
        toast("Settings saved");
      } catch (caught) {
        error.textContent = caught.message;
      } finally {
        button.disabled = false;
      }
    });
  });
})();
