// Products: catalogue list and the product editor (with photo upload).
(() => {
  const { api, escapeHtml, formatPrice, route, go, setQuery, view, toast } = Admin;
  const MAX_IMAGE_EDGE = 1600;
  const PLACEHOLDER = "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="#f0e9dc"/></svg>');

  // Uploaded photos have a 640 px copy (<name>-sm.<ext>); the list uses it.
  const thumb = (url) => (/(\/product-images\/products\/\d{4}-\d{2}\/|^\/media\/)[0-9a-f-]{36}\.\w+$/i.test(url || "") ? url.replace(/\.(\w+)$/, "-sm.$1") : url);
  const safeImage = (url) => (/^https:\/\//i.test(url || "") || /^\/(?!\/)/.test(url || "") ? url : "");
  const slugify = (value) =>
    String(value || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);
  const list = (value) =>
    String(value || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

  // ---------- list ----------
  route("products", async ({ query, isCurrent }) => {
    const [{ products }, settings] = await Promise.all([api("/products?include=all"), api("/admin/settings").then((result) => result.settings)]);
    if (!isCurrent()) return;
    const filters = { filter: query.get("filter") || "all", q: query.get("q") || "" };
    const low = (product) => !product.madeToOrder && product.stock <= settings.lowStockThreshold;

    view().innerHTML = `
      <div class="view-heading"><div><p class="eyebrow">Catalogue</p><h1>Products</h1></div><a class="button button-dark" href="#/products/new">Add product <span aria-hidden="true">+</span></a></div>
      <div class="toolbar">
        <div class="chips" role="group" aria-label="Show">
          ${[["all", "All"], ["active", "In the shop"], ["hidden", "Hidden"], ["low", "Low stock"]].map(([value, label]) => `<button type="button" class="chip" data-filter="${value}" aria-pressed="${value === filters.filter}">${label}</button>`).join("")}
        </div>
        <div class="toolbar-row"><label class="search"><span class="visually-hidden">Search products</span><input type="search" id="product-search" placeholder="Search by name, category or SKU" value="${escapeHtml(filters.q)}" /></label></div>
      </div>
      <section class="panel"><div class="rows" id="product-rows"></div></section>`;

    const rows = document.getElementById("product-rows");
    function draw() {
      setQuery("products", { filter: filters.filter === "all" ? "" : filters.filter, q: filters.q });
      const q = filters.q.toLowerCase();
      const shown = products.filter((product) => {
        if (filters.filter === "active" && product.active === false) return false;
        if (filters.filter === "hidden" && product.active !== false) return false;
        if (filters.filter === "low" && !low(product)) return false;
        return !q || `${product.name} ${product.category || ""} ${product.sku || ""}`.toLowerCase().includes(q);
      });
      rows.innerHTML = shown.length
        ? shown
            .map(
              (product) => `<a class="row product-row" href="#/products/${encodeURIComponent(product.id)}">
                <img src="${escapeHtml(thumb(safeImage(product.image)) || PLACEHOLDER)}" alt="" loading="lazy" />
                <span><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.category || "No category")}${product.sku ? ` · ${escapeHtml(product.sku)}` : ""}</small></span>
                <span class="row-badges">
                  ${product.active === false ? '<span class="badge status-cancelled">Hidden</span>' : '<span class="badge status-delivered">In shop</span>'}
                  ${product.madeToOrder ? '<span class="badge">Made to order</span>' : `<span class="stock-pill ${product.stock <= 0 ? "out" : low(product) ? "low" : ""}">${product.stock <= 0 ? "Sold out" : `${product.stock} in stock`}</span>`}
                </span>
                <strong class="row-amount">${formatPrice(product.price)}${product.comparePrice ? ` <s class="muted">${formatPrice(product.comparePrice)}</s>` : ""}</strong>
              </a>`,
            )
            .join("")
        : `<p class="empty">${products.length ? "No products match." : 'No products yet. <a href="#/products/new">Add your first product</a>.'}</p>`;
    }

    view().querySelector(".chips").addEventListener("click", (event) => {
      const chip = event.target.closest("[data-filter]");
      if (!chip) return;
      filters.filter = chip.dataset.filter;
      view().querySelectorAll(".chip").forEach((item) => item.setAttribute("aria-pressed", String(item === chip)));
      draw();
    });
    document.getElementById("product-search").addEventListener("input", (event) => {
      filters.q = event.target.value.trim();
      draw();
    });
    draw();
  });

  // ---------- photo upload ----------
  const THUMBNAIL_EDGE = 640;

  /**
   * Shrinks the photo in the browser (phone photos are often 5–10 MB) and converts it to WebP where supported.
   * Returns the full-size photo and a small copy that the shop uses in product grids.
   */
  async function prepareImage(file) {
    if (!/^image\/(jpeg|png|webp|avif|heic|heif)$/i.test(file.type)) throw new Error("Choose a JPEG, PNG or WebP photo.");
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new Error("This photo format can’t be read here. Try a JPEG or PNG (on iPhone, set Camera → Formats → Most Compatible).");
    }
    const encode = async (edge, type) => {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return new Promise((resolve) => canvas.toBlob(resolve, type, 0.85));
    };
    let full = await encode(MAX_IMAGE_EDGE, "image/webp");
    // Older Safari can't encode WebP and quietly returns PNG: use JPEG there instead.
    const type = full && full.type === "image/webp" ? "image/webp" : "image/jpeg";
    if (type === "image/jpeg") full = await encode(MAX_IMAGE_EDGE, type);
    const small = await encode(THUMBNAIL_EDGE, type);
    if (!full || !small) throw new Error("The photo couldn’t be prepared. Please try another one.");
    if (full.size > 5 * 1024 * 1024) throw new Error("This photo is still larger than 5 MB after resizing. Please use a smaller one.");
    return { full, small };
  }

  async function uploadImage(file) {
    const { full, small } = await prepareImage(file);
    const target = await api("/admin/uploads", { method: "POST", body: { contentType: full.type, size: full.size, thumbnail: true } });
    const put = async (destination, blob) => {
      // Uploads to our own API (testing mode) need the admin session; Supabase signed URLs carry their own token.
      const headers = { ...destination.headers, "content-type": blob.type };
      if (destination.uploadUrl.startsWith("/api/")) headers.authorization = `Bearer ${Admin.session()?.token}`;
      const response = await fetch(destination.uploadUrl, { method: destination.method, headers, body: blob });
      if (!response.ok) throw new Error("The photo didn’t upload. Please try again.");
    };
    // Both copies must arrive: the shop expects the small one next to the full-size photo.
    await Promise.all([put(target, full), put(target.thumbnail, small)]);
    return target.publicUrl;
  }

  // ---------- editor ----------
  route("products/:id", async ({ params, isCurrent }) => {
    const isNew = params.id === "new";
    const [{ products }, { categories }] = await Promise.all([api("/products?include=all"), api("/categories?include=all")]);
    if (!isCurrent()) return;
    const product = isNew ? null : products.find((item) => item.id === params.id);
    if (!isNew && !product) {
      view().innerHTML = '<a class="back-link" href="#/products">← Products</a><div class="panel"><h1>Product not found</h1><p>It may have been deleted.</p></div>';
      return;
    }
    const p = product || { active: true, stock: 1, colours: [], sizes: [] };
    // The form shows the regular price and an optional sale price; the API's price is what the customer pays.
    const regular = p.comparePrice || p.price || "";
    const sale = p.comparePrice ? p.price : "";
    const activeCategories = categories.filter((category) => category.active !== false || category.name === p.category);

    view().innerHTML = `
      <a class="back-link" href="#/products">← Products</a>
      <div class="view-heading"><div><p class="eyebrow">${isNew ? "New product" : "Edit product"}</p><h1>${isNew ? "Add a product" : escapeHtml(p.name)}</h1></div>
        ${!isNew && p.active !== false ? `<a class="button button-outline" href="/product/${encodeURIComponent(p.slug)}" target="_blank" rel="noopener">View in shop ↗</a>` : ""}</div>
      <form id="product-form" class="editor" novalidate>
        <div class="editor-main">
          <section class="panel">
            <h2>Basics</h2>
            <div class="field"><label for="product-name">Name *</label><input id="product-name" name="name" required maxlength="200" value="${escapeHtml(p.name || "")}" /></div>
            <div class="field"><label for="product-category">Category *</label>
              <select id="product-category" name="category" required>
                <option value="">Choose a category</option>
                ${activeCategories.map((category) => `<option ${category.name === p.category ? "selected" : ""}>${escapeHtml(category.name)}</option>`).join("")}
              </select>
              <small class="hint">Need a new one? <a href="#/categories">Add a category</a> first.</small>
            </div>
            <div class="field"><label for="product-description">Description</label><textarea id="product-description" name="description" rows="5" maxlength="5000" placeholder="What it is, what it’s made of, size, care">${escapeHtml(p.description || "")}</textarea></div>
            <div class="field"><label for="product-slug">Web address</label>
              <div class="prefixed"><span>/product/</span><input id="product-slug" name="slug" maxlength="80" value="${escapeHtml(p.slug || "")}" placeholder="made from the name" /></div>
              <small class="hint">Changing this breaks links already shared on Instagram or WhatsApp.</small>
            </div>
          </section>

          <section class="panel">
            <h2>Photo</h2>
            <div class="image-field">
              <img id="image-preview" src="${escapeHtml(safeImage(p.image) || PLACEHOLDER)}" alt="" />
              <div class="stack">
                <label class="button button-outline file-button">Upload photo<input type="file" id="image-file" accept="image/*" /></label>
                <p class="hint" id="image-status">Square or portrait photos look best. Large photos are resized automatically.</p>
                <div class="field"><label for="product-image">or paste an image link</label><input id="product-image" name="image" type="url" maxlength="1000" value="${escapeHtml(p.image || "")}" placeholder="https://…" /></div>
              </div>
            </div>
          </section>

          <section class="panel">
            <h2>Options customers choose</h2>
            <div class="field-row">
              <div class="field"><label for="product-colours">Colours</label><input id="product-colours" name="colours" value="${escapeHtml((p.colours || []).join(", "))}" placeholder="Rose, Ivory, Sage" /><small class="hint">Separate with commas. Leave empty if there’s no choice.</small></div>
              <div class="field"><label for="product-sizes">Sizes</label><input id="product-sizes" name="sizes" value="${escapeHtml((p.sizes || []).join(", "))}" placeholder="Small, Medium, Large" /></div>
            </div>
            <label class="check"><input type="checkbox" name="customizable" ${p.customizable ? "checked" : ""} /> <span><strong>Customers can personalise it</strong><small>Shows name, gift message and instructions fields on the product page.</small></span></label>
          </section>
        </div>

        <aside class="editor-side">
          <section class="panel">
            <h2>Price</h2>
            <div class="field"><label for="product-price">Price (₹) *</label><input id="product-price" name="price" type="number" inputmode="decimal" min="0" step="1" required value="${escapeHtml(regular)}" /></div>
            <div class="field"><label for="product-sale">Sale price (₹)</label><input id="product-sale" name="sale" type="number" inputmode="decimal" min="0" step="1" value="${escapeHtml(sale)}" /><small class="hint">Optional. Shown with the price crossed out.</small></div>
          </section>
          <section class="panel">
            <h2>Stock</h2>
            <div class="field"><label for="product-stock">How many in stock *</label><input id="product-stock" name="stock" type="number" inputmode="numeric" min="0" step="1" required value="${escapeHtml(p.stock ?? 0)}" /></div>
            <label class="check"><input type="checkbox" name="madeToOrder" ${p.madeToOrder ? "checked" : ""} /> <span><strong>Made to order</strong><small>Can always be ordered; stock is not counted.</small></span></label>
            <div class="field"><label for="product-sku">SKU</label><input id="product-sku" name="sku" maxlength="60" value="${escapeHtml(p.sku || "")}" placeholder="Your own code, optional" /></div>
          </section>
          <section class="panel">
            <h2>Visibility</h2>
            <label class="check"><input type="checkbox" name="active" ${p.active !== false ? "checked" : ""} /> <span><strong>Show in the shop</strong><small>Untick to hide it without deleting it.</small></span></label>
            <label class="check"><input type="checkbox" name="featured" ${p.featured ? "checked" : ""} /> <span><strong>Feature on the home page</strong></span></label>
          </section>
          <p class="form-message error" id="product-error" role="alert"></p>
          <div class="editor-actions">
            <button class="button button-dark" type="submit">${isNew ? "Add product" : "Save changes"}</button>
            ${isNew ? "" : '<button class="text-button danger" type="button" id="delete-product">Delete product</button>'}
          </div>
        </aside>
      </form>`;

    const form = document.getElementById("product-form");
    const error = document.getElementById("product-error");
    const preview = document.getElementById("image-preview");
    const status = document.getElementById("image-status");
    let slugTouched = Boolean(p.slug);
    let uploading = false;

    form.slug.addEventListener("input", () => {
      slugTouched = true;
    });
    form.name.addEventListener("input", () => {
      if (!slugTouched) form.slug.placeholder = slugify(form.name.value) || "made from the name";
    });
    form.image.addEventListener("change", () => {
      preview.src = safeImage(form.image.value.trim()) || PLACEHOLDER;
    });
    document.getElementById("image-file").addEventListener("change", async (event) => {
      const file = event.target.files[0];
      if (!file) return;
      uploading = true;
      status.textContent = "Uploading…";
      try {
        const url = await uploadImage(file);
        form.image.value = url;
        preview.src = url;
        status.textContent = "Photo uploaded. Remember to save the product.";
      } catch (caught) {
        status.textContent = caught.message;
      } finally {
        uploading = false;
        event.target.value = "";
      }
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      error.textContent = "";
      if (uploading) return (error.textContent = "Wait for the photo to finish uploading.");
      const price = Number(form.price.value);
      const salePrice = form.sale.value === "" ? null : Number(form.sale.value);
      const stock = Number(form.stock.value);
      const problems = [];
      if (!form.name.value.trim()) problems.push("Add a name.");
      if (!form.category.value) problems.push("Choose a category.");
      if (form.price.value === "" || !(price >= 0)) problems.push("Add a price.");
      if (salePrice !== null && !(salePrice >= 0 && salePrice < price)) problems.push("The sale price must be lower than the price.");
      if (!Number.isInteger(stock) || stock < 0) problems.push("Stock must be a whole number (0 or more).");
      if (problems.length) return (error.textContent = problems.join(" "));

      const body = {
        name: form.name.value.trim(),
        category: form.category.value,
        description: form.description.value.trim(),
        slug: form.slug.value.trim().toLowerCase(),
        price: salePrice ?? price,
        comparePrice: salePrice === null ? null : price,
        stock,
        sku: form.sku.value.trim(),
        image: form.image.value.trim(),
        colours: list(form.colours.value),
        sizes: list(form.sizes.value),
        customizable: form.customizable.checked,
        madeToOrder: form.madeToOrder.checked,
        active: form.active.checked,
        featured: form.featured.checked,
      };
      const button = form.querySelector("button[type=submit]");
      button.disabled = true;
      try {
        const result = await api(isNew ? "/products" : `/products/${encodeURIComponent(p.id)}`, { method: isNew ? "POST" : "PUT", body });
        toast(isNew ? "Product added" : "Changes saved");
        go(`products/${encodeURIComponent(result.product.id)}`);
      } catch (caught) {
        error.textContent = caught.message;
        button.disabled = false;
      }
    });

    document.getElementById("delete-product")?.addEventListener("click", async () => {
      if (!window.confirm(`Delete “${p.name}”?\n\nPast orders keep their details. If you might sell it again, untick “Show in the shop” instead.`)) return;
      try {
        await api(`/products/${encodeURIComponent(p.id)}`, { method: "DELETE" });
        toast("Product deleted");
        go("products");
      } catch (caught) {
        error.textContent = caught.message;
      }
    });
  });
})();
