// Home page: categories and featured products from the API.
(() => {
  const { api, escapeHtml, productCard, skeletonCards, bindQuickAdd } = Kalakari;
  const CARD_COLOURS = ["pink", "yellow", "green"];

  async function loadCategories() {
    const list = document.getElementById("category-list");
    try {
      const { categories } = await api("/categories");
      if (!categories.length) return;
      list.innerHTML = categories
        .map(
          (category, index) => `<a href="/shop?category=${encodeURIComponent(category.slug)}" class="category-card category-card-${CARD_COLOURS[index % CARD_COLOURS.length]}">
            <span class="category-number">${String(index + 1).padStart(2, "0")}</span><strong>${escapeHtml(category.name)}</strong><small>${escapeHtml(category.description || "")}</small><span class="arrow" aria-hidden="true">↗</span>
          </a>`,
        )
        .join("");
    } catch {
      // Keep the "Shop all" card that is in the page markup.
    }
  }

  async function loadFeatured() {
    const grid = document.getElementById("featured-products");
    grid.innerHTML = skeletonCards(3);
    try {
      const { products } = await api("/products");
      // Featured pieces first, then the newest, six at most.
      const ordered = [...products].sort((a, b) => Number(b.featured) - Number(a.featured) || String(b.createdAt).localeCompare(String(a.createdAt)));
      const shown = ordered.slice(0, 6);
      grid.innerHTML = shown.length ? shown.map((product) => productCard(product)).join("") : '<p class="empty-state">New pieces are on their way. Check back soon.</p>';
      bindQuickAdd(grid, () => shown);
    } catch {
      grid.innerHTML = '<p class="empty-state">We couldn’t load the collection just now. <a href="/shop">Try the shop page</a>.</p>';
    }
  }

  loadCategories();
  loadFeatured();
})();
