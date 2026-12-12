// Categories: add, rename and hide. The shop's category list and filters come from here.
(() => {
  const { api, escapeHtml, route, render, view, toast } = Admin;

  route("categories", async ({ isCurrent }) => {
    const [{ categories }, { products }] = await Promise.all([api("/categories?include=all"), api("/products?include=all")]);
    if (!isCurrent()) return;
    const counts = new Map();
    for (const product of products) counts.set(product.categoryId, (counts.get(product.categoryId) || 0) + 1);

    view().innerHTML = `
      <div class="view-heading"><div><p class="eyebrow">Catalogue</p><h1>Categories</h1><p class="muted">These appear on the home page and as filters in the shop.</p></div></div>
      <div class="editor">
        <section class="panel editor-main">
          <div class="rows">${
            categories.length
              ? categories
                  .map(
                    (category) => `<div class="row category-row">
                      <span><strong>${escapeHtml(category.name)}</strong><small>${escapeHtml(category.description || "No description")}</small></span>
                      <span class="row-badges">${category.active === false ? '<span class="badge status-cancelled">Hidden</span>' : '<span class="badge status-delivered">In shop</span>'}<span class="badge">${counts.get(category.id) || 0} product${counts.get(category.id) === 1 ? "" : "s"}</span></span>
                      <button class="text-button" type="button" data-edit="${escapeHtml(category.id)}">Edit</button>
                    </div>`,
                  )
                  .join("")
              : '<p class="empty">No categories yet. Add your first one.</p>'
          }</div>
        </section>
        <aside class="editor-side">
          <form class="panel" id="category-form" novalidate>
            <h2 id="category-form-title">Add a category</h2>
            <input type="hidden" name="id" />
            <div class="field"><label for="category-name">Name *</label><input id="category-name" name="name" required maxlength="80" placeholder="e.g. Wedding gifting" /></div>
            <div class="field"><label for="category-description">Short description</label><textarea id="category-description" name="description" rows="3" maxlength="300" placeholder="One line shown on the home page"></textarea></div>
            <label class="check"><input type="checkbox" name="active" checked /> <span><strong>Show in the shop</strong><small>Hidden categories disappear from the home page and filters. Their products stay in “Shop all”.</small></span></label>
            <p class="form-message error" id="category-error" role="alert"></p>
            <div class="editor-actions"><button class="button button-dark" type="submit">Add category</button><button class="text-button" type="button" id="category-cancel" hidden>Cancel</button></div>
          </form>
        </aside>
      </div>`;

    const form = document.getElementById("category-form");
    const title = document.getElementById("category-form-title");
    const cancel = document.getElementById("category-cancel");
    const submit = form.querySelector("button[type=submit]");

    const reset = () => {
      form.reset();
      form.id.value = "";
      title.textContent = "Add a category";
      submit.textContent = "Add category";
      cancel.hidden = true;
    };

    view().querySelector(".rows").addEventListener("click", (event) => {
      const button = event.target.closest("[data-edit]");
      if (!button) return;
      const category = categories.find((item) => item.id === button.dataset.edit);
      form.id.value = category.id;
      form.name.value = category.name;
      form.description.value = category.description || "";
      form.active.checked = category.active !== false;
      title.textContent = `Edit “${category.name}”`;
      submit.textContent = "Save changes";
      cancel.hidden = false;
      form.name.focus();
    });
    cancel.addEventListener("click", reset);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const error = document.getElementById("category-error");
      error.textContent = "";
      if (!form.name.value.trim()) return (error.textContent = "Add a name.");
      const body = { name: form.name.value.trim(), description: form.description.value.trim(), active: form.active.checked };
      const id = form.id.value;
      try {
        await api(id ? `/categories/${encodeURIComponent(id)}` : "/categories", { method: id ? "PUT" : "POST", body });
        toast(id ? "Category saved" : "Category added");
        render();
      } catch (caught) {
        error.textContent = caught.message;
      }
    });
  });
})();
