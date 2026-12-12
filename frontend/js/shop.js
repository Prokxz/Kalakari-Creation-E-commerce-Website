// Shop page: every active product, filtered by category and search, kept in the URL so views can be shared.
(() => {
  const { api, escapeHtml, productCard, skeletonCards, bindQuickAdd } = Kalakari;
  const grid = document.getElementById("shop-products");
  const chips = document.getElementById("category-filters");
  const search = document.getElementById("search");
  const sort = document.getElementById("sort");
  const count = document.getElementById("result-count");

  const state = { products: [], categories: [], category: "", q: "", sort: "featured" };
  let shown = [];

  function readUrl() {
    const params = new URLSearchParams(window.location.search);
    state.category = params.get("category") || "";
    state.q = params.get("q") || "";
    state.sort = ["featured", "newest", "price-asc", "price-desc"].includes(params.get("sort")) ? params.get("sort") : "featured";
    search.value = state.q;
    sort.value = state.sort;
  }

  function writeUrl() {
    const params = new URLSearchParams();
    if (state.category) params.set("category", state.category);
    if (state.q) params.set("q", state.q);
    if (state.sort !== "featured") params.set("sort", state.sort);
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }

  const categoryFor = (slug) => state.categories.find((category) => category.slug === slug);

  function matches(product) {
    if (state.category) {
      const category = categoryFor(state.category);
      if (!category || (product.categoryId !== category.id && product.category !== category.name)) return false;
    }
    if (state.q) {
      const haystack = `${product.name} ${product.category || ""} ${product.description || ""}`.toLowerCase();
      if (!state.q.toLowerCase().split(/\s+/).filter(Boolean).every((word) => haystack.includes(word))) return false;
    }
    return true;
  }

  const sorters = {
    featured: (a, b) => Number(b.featured) - Number(a.featured) || String(b.createdAt).localeCompare(String(a.createdAt)),
    newest: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)),
    "price-asc": (a, b) => a.price - b.price,
    "price-desc": (a, b) => b.price - a.price,
  };

  function renderHeading() {
    const category = categoryFor(state.category);
    document.getElementById("shop-title").textContent = category ? category.name : "Shop all";
    document.getElementById("shop-intro").textContent = category?.description || "Every piece is handmade in Jabalpur. Pick a feeling, then make it yours.";
    document.title = `${category ? category.name : "Shop all"} | Kalakari Creation`;
    if (category?.description) document.querySelector('meta[name="description"]').setAttribute("content", category.description);
    // Each category is its own page for search engines; searches and sort orders are not.
    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = new URL(category ? `/shop?category=${encodeURIComponent(category.slug)}` : "/shop", window.location.origin).toString();
    chips.querySelectorAll(".chip").forEach((chip) => chip.setAttribute("aria-pressed", String(chip.dataset.category === (category ? state.category : ""))));
  }

  function render() {
    renderHeading();
    shown = state.products.filter(matches).sort(sorters[state.sort]);
    count.textContent = `${shown.length} piece${shown.length === 1 ? "" : "s"}`;
    if (shown.length) {
      grid.innerHTML = shown.map((product, index) => productCard(product, { eager: index < 3 })).join("");
      return;
    }
    const clear = state.q || state.category ? ' <button type="button" class="text-button" data-clear>Clear filters</button>' : "";
    grid.innerHTML = `<p class="empty-state">${state.q ? `Nothing matches “${escapeHtml(state.q)}”.` : "No pieces here yet. New ones are on their way."}${clear}</p>`;
  }

  function renderChips() {
    chips.innerHTML =
      '<button type="button" class="chip" data-category="">All</button>' +
      state.categories.map((category) => `<button type="button" class="chip" data-category="${escapeHtml(category.slug)}">${escapeHtml(category.name)}</button>`).join("");
  }

  chips.addEventListener("click", (event) => {
    const chip = event.target.closest(".chip");
    if (!chip) return;
    state.category = chip.dataset.category;
    writeUrl();
    render();
  });

  let searchTimer;
  search.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      state.q = search.value.trim();
      writeUrl();
      render();
    }, 200);
  });

  sort.addEventListener("change", () => {
    state.sort = sort.value;
    writeUrl();
    render();
  });

  document.getElementById("shop-filters").addEventListener("submit", (event) => event.preventDefault());

  grid.addEventListener("click", (event) => {
    if (!event.target.closest("[data-clear]")) return;
    state.category = "";
    state.q = "";
    search.value = "";
    writeUrl();
    render();
  });

  bindQuickAdd(grid, () => shown);

  async function load() {
    readUrl();
    if (window.location.hash === "#search") search.focus();
    grid.innerHTML = skeletonCards(6);
    try {
      const [{ products }, { categories }] = await Promise.all([api("/products"), api("/categories")]);
      state.products = products;
      state.categories = categories;
      renderChips();
      render();
    } catch {
      count.textContent = "";
      grid.innerHTML = '<p class="empty-state">We couldn’t load the collection just now. Please refresh the page to try again.</p>';
    }
  }

  load();
})();
