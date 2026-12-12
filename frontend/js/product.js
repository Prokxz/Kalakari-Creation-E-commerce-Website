// Product page: /product/<slug> (or /product?slug=<slug>).
(() => {
  const { api, escapeHtml, imageAttributes, safeImage, productCard, bindQuickAdd, priceHtml, productTag, isSoldOut, maxQuantity, Bag, showToast, whatsappUrl, setWhatsAppMessage } = Kalakari;
  const view = document.getElementById("product-view");
  // Personalisation fields map one-to-one onto the order API's customization keys.
  const LIMITS = { nameText: 60, giftMessage: 250, instructions: 500 };

  function slugFromUrl() {
    const match = window.location.pathname.match(/^\/product\/([^/]+)\/?$/);
    if (match) return decodeURIComponent(match[1]);
    return new URLSearchParams(window.location.search).get("slug") || "";
  }

  function setMeta(product) {
    document.title = `${product.name} | Kalakari Creation`;
    const description = (product.description || `${product.name}, handmade by Kalakari Creation in Jabalpur.`).replace(/\s+/g, " ").slice(0, 155);
    document.querySelector('meta[name="description"]').setAttribute("content", description);
    document.getElementById("crumb-current").textContent = product.name;

    // Structured data so search engines can show price and availability. The server already adds it on /product/<slug>.
    if (document.querySelector("script[data-seo]")) return;
    const data = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: product.name,
      description,
      ...(safeImage(product.image) ? { image: new URL(safeImage(product.image), window.location.origin).toString() } : {}),
      ...(product.sku ? { sku: product.sku } : {}),
      ...(product.category ? { category: product.category } : {}),
      brand: { "@type": "Brand", name: "Kalakari Creation" },
      offers: {
        "@type": "Offer",
        priceCurrency: "INR",
        price: String(product.price),
        availability: isSoldOut(product) ? "https://schema.org/OutOfStock" : product.madeToOrder ? "https://schema.org/PreOrder" : "https://schema.org/InStock",
        url: window.location.href,
      },
    };
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.textContent = JSON.stringify(data);
    document.head.appendChild(script);
  }

  function optionGroup(name, label, values) {
    if (!values.length) return "";
    if (values.length === 1) return `<p class="option-single"><span>${label}</span> ${escapeHtml(values[0])}</p><input type="hidden" name="${name}" value="${escapeHtml(values[0])}" />`;
    return `<fieldset class="option-group">
      <legend>${label}</legend>
      <div class="option-pills">${values
        .map((value, index) => `<label class="pill"><input type="radio" name="${name}" value="${escapeHtml(value)}" ${index === 0 ? "checked" : ""} /><span>${escapeHtml(value)}</span></label>`)
        .join("")}</div>
    </fieldset>`;
  }

  function personalisation() {
    return `<fieldset class="personalise">
      <legend>Make it yours <span class="muted">(optional)</span></legend>
      <label class="field"><span>Name or text to add</span><input name="nameText" maxlength="${LIMITS.nameText}" autocomplete="off" placeholder="e.g. Aanya &amp; Rohan" /></label>
      <label class="field"><span>Gift message</span><textarea name="giftMessage" maxlength="${LIMITS.giftMessage}" rows="3" placeholder="We’ll handwrite it on a card"></textarea><small class="char-count" data-for="giftMessage"></small></label>
      <label class="field"><span>Anything else we should know?</span><textarea name="instructions" maxlength="${LIMITS.instructions}" rows="2" placeholder="Colours, dates, delivery notes"></textarea></label>
    </fieldset>`;
  }

  function stockNote(product) {
    if (isSoldOut(product)) return '<p class="stock-note sold-out">Sold out. <a href="${whatsappUrl(`Hi Kalakari Creation, will ${product.name} be back in stock?`)}" rel="noopener">Ask us on WhatsApp</a> about the next batch.</p>';
    if (product.madeToOrder) return '<p class="stock-note">Made to order for you. We’ll confirm timing after you order.</p>';
    if (product.stock <= 3) return `<p class="stock-note low">Only ${product.stock} left</p>`;
    return '<p class="stock-note">In stock</p>';
  }

  function render(product) {
    const soldOut = isSoldOut(product);
    const max = maxQuantity(product);
    view.innerHTML = `<article class="product-detail">
      <div class="detail-image">${productTag(product)}<img ${imageAttributes(product.image, { eager: true, sizes: "(min-width: 900px) 50vw, 100vw" })} alt="${escapeHtml(product.name)}" /></div>
      <div class="detail-copy">
        ${product.category ? `<p class="eyebrow">${escapeHtml(product.category)}</p>` : ""}
        <h1>${escapeHtml(product.name)}</h1>
        <p class="detail-price">${priceHtml(product)}</p>
        ${stockNote(product)}
        ${product.description ? `<div class="description">${escapeHtml(product.description)}</div>` : ""}
        <form class="buy-form" id="buy-form" novalidate>
          ${optionGroup("colour", "Colour", product.colours || [])}
          ${optionGroup("size", "Size", product.sizes || [])}
          ${product.customizable ? personalisation() : ""}
          <div class="buy-row">
            <div class="quantity" role="group" aria-label="Quantity">
              <button type="button" data-step="-1" aria-label="Decrease quantity" ${soldOut ? "disabled" : ""}>−</button>
              <input name="quantity" type="number" inputmode="numeric" min="1" max="${max || 1}" value="1" aria-label="Quantity" ${soldOut ? "disabled" : ""} />
              <button type="button" data-step="1" aria-label="Increase quantity" ${soldOut ? "disabled" : ""}>+</button>
            </div>
            <button class="button button-dark buy-button" type="submit" name="intent" value="bag" ${soldOut ? "disabled" : ""}>${soldOut ? "Sold out" : "Add to bag"}</button>
          </div>
          ${soldOut ? "" : '<button class="button button-outline buy-now" type="submit" name="intent" value="buy">Buy now <span aria-hidden="true">→</span></button>'}
          <p class="form-message" role="alert"></p>
        </form>
        <ul class="assurances">
          <li>Handmade in Jabalpur</li>
          <li>Prices include all taxes. Delivery is added at checkout.</li>
          <li>Questions? <a href="${whatsappUrl(`Hi Kalakari Creation, I have a question about ${product.name}: ${location.origin}/product/${product.slug}`)}" rel="noopener">Chat on WhatsApp</a></li>
        </ul>
      </div>
    </article>`;
    bindForm(product);
  }

  function bindForm(product) {
    const form = document.getElementById("buy-form");
    const quantity = form.elements.quantity;
    const message = form.querySelector(".form-message");
    const clamp = (value) => Math.max(1, Math.min(maxQuantity(product) || 1, Math.floor(Number(value) || 1)));

    form.addEventListener("click", (event) => {
      const step = event.target.closest("[data-step]");
      if (step) quantity.value = clamp(Number(quantity.value) + Number(step.dataset.step));
    });
    quantity.addEventListener("change", () => {
      quantity.value = clamp(quantity.value);
    });

    const gift = form.elements.giftMessage;
    if (gift) {
      const counter = form.querySelector('[data-for="giftMessage"]');
      const update = () => {
        counter.textContent = `${gift.value.length}/${LIMITS.giftMessage}`;
      };
      gift.addEventListener("input", update);
      update();
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      message.textContent = "";
      if (isSoldOut(product)) return;
      const value = (name) => (form.elements[name] ? String(form.elements[name].value || "").trim() : "");
      const customization = {};
      for (const [field, limit] of Object.entries(LIMITS)) {
        const text = value(field).slice(0, limit);
        if (text) customization[field] = text;
      }
      const result = Bag.add(product, clamp(quantity.value), { colour: value("colour"), size: value("size") }, customization);
      // Buy now: straight to checkout. If the bag already holds all we have, it still goes, since the piece is in the bag.
      if (event.submitter?.value === "buy") {
        window.location.href = "/checkout";
        return;
      }
      if (!result.added) {
        message.textContent = `Your bag already has all ${maxQuantity(product)} we have of this piece.`;
        return;
      }
      const text = result.capped ? `Added ${result.added}: that’s all we have of ${product.name}` : `${product.name} added to your bag`;
      showToast(text, { href: "/cart", label: "View bag" });
      form.querySelectorAll("input[name=nameText], textarea").forEach((field) => {
        field.value = "";
        field.dispatchEvent(new Event("input"));
      });
      quantity.value = 1;
    });
  }

  async function loadRelated(product) {
    try {
      const { products } = await api("/products");
      const related = products.filter((item) => item.id !== product.id && item.categoryId === product.categoryId).slice(0, 3);
      const fill = related.length < 3 ? products.filter((item) => item.id !== product.id && !related.includes(item)).slice(0, 3 - related.length) : [];
      const shown = [...related, ...fill];
      if (!shown.length) return;
      const grid = document.getElementById("related-products");
      grid.innerHTML = shown.map((item) => productCard(item)).join("");
      bindQuickAdd(grid, () => shown);
      document.getElementById("related").hidden = false;
    } catch {
      // Related products are a nice-to-have.
    }
  }

  function notFound() {
    document.title = "Product not found | Kalakari Creation";
    document.getElementById("crumb-current").textContent = "Not found";
    view.innerHTML = `<div class="empty-state large"><h1>We couldn’t find that piece</h1><p>It may have sold out or been renamed.</p><a class="button button-dark" href="/shop">Browse the shop <span aria-hidden="true">→</span></a></div>`;
  }

  async function load() {
    const slug = slugFromUrl();
    if (!slug) return notFound();
    try {
      const { product } = await api(`/products/${encodeURIComponent(slug)}`);
      setMeta(product);
      render(product);
      setWhatsAppMessage(`Hi Kalakari Creation, I have a question about ${product.name}: ${location.origin}/product/${product.slug}`);
      loadRelated(product);
    } catch (caught) {
      if (caught.status === 404) return notFound();
      view.innerHTML = `<p class="empty-state">${escapeHtml(caught.message)} <a href="">Refresh</a></p>`;
    }
  }

  load();
})();
