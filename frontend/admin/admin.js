const STORAGE_KEY = "kalakari-testing-products";
const AUTH_KEY = "kalakari-testing-admin";
const TOKEN_KEY = "kalakari-testing-token";
const API_BASE = "http://localhost:4174/api";
const defaultProducts = [
  { id: "forever-bloom-box", name: "Forever Bloom Box", category: "Preserved flowers", price: 1499, stock: 8, label: "Bestseller", image: "https://images.unsplash.com/photo-1526047932273-341f2a7631f9?auto=format&fit=crop&w=700&q=85", active: true, colours: ["Rose", "Ivory"], sizes: ["Medium"] },
  { id: "celebration-hamper", name: "The Celebration Hamper", category: "Curated hampers", price: 1999, stock: 5, image: "https://images.unsplash.com/photo-1607344645866-009c320b63e0?auto=format&fit=crop&w=700&q=85", active: true, colours: ["Natural"], sizes: [] },
  { id: "petal-letter", name: "The Petal Letter", category: "Personalised keepsakes", price: 899, stock: 4, label: "Made to order", image: "https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=700&q=85", active: true, customizable: true, colours: ["Pink", "White"], sizes: [] },
];
let products = [];
const $ = (id) => document.getElementById(id);
const loginView = $("login-view");
const adminView = $("admin-view");
const toast = $("admin-toast");
let toastTimer;

function showToast(message) { toast.textContent = message; toast.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("show"), 2200); }
function persist() { localStorage.setItem(STORAGE_KEY, JSON.stringify(products)); }
function listValues(value) { return value.split(",").map((item) => item.trim()).filter(Boolean); }
function productImage(product) { return product.image || "https://images.unsplash.com/photo-1512909006721-3d6018887383?auto=format&fit=crop&w=200&q=80"; }
async function apiRequest(route, options = {}) {
  const response = await fetch(`${API_BASE}${route}`, { ...options, headers: { "content-type": "application/json", ...(sessionStorage.getItem(TOKEN_KEY) ? { authorization: `Bearer ${sessionStorage.getItem(TOKEN_KEY)}` } : {}), ...(options.headers || {}) } });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message || "The local API request failed.");
  return result;
}
async function loadProducts() {
  const result = await apiRequest("/products");
  products = result.products;
  if (!products.length) {
    const localProducts = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    for (const product of localProducts || defaultProducts) await apiRequest("/products", { method: "POST", body: JSON.stringify(product) });
    products = (await apiRequest("/products")).products;
  }
  persist();
}

function renderList() {
  const filter = $("product-filter").value;
  const visible = products.filter((product) => filter === "all" || (filter === "active" ? product.active !== false : product.active === false));
  $("product-list").innerHTML = visible.length ? visible.map((product) => `<article class="product-row"><img src="${productImage(product)}" alt="" /><div><h3>${product.name}</h3><p><span class="status-dot ${product.active !== false ? "status-active" : "status-inactive"}"></span>${product.active !== false ? "Active" : "Hidden"} · ${product.stock} in stock</p></div><div><strong>₹${Number(product.price).toLocaleString("en-IN")}</strong><button data-edit="${product.id}">Edit</button></div></article>`).join("") : "<p class='empty-state'>No products match this filter.</p>";
  document.querySelectorAll("[data-edit]").forEach((button) => button.addEventListener("click", () => loadEditor(button.dataset.edit)));
  $("total-products").textContent = products.length;
  $("active-products").textContent = products.filter((product) => product.active !== false).length;
  $("low-stock-products").textContent = products.filter((product) => product.stock < 5).length;
}

function resetEditor() { $("product-form").reset(); $("product-id").value = ""; $("product-active").checked = true; $("editor-title").textContent = "Add a product"; $("delete-button").classList.add("hidden"); $("form-error").textContent = ""; }
function loadEditor(id) {
  const product = products.find((item) => item.id === id);
  if (!product) return;
  $("product-id").value = product.id; $("product-name").value = product.name; $("product-category").value = product.category; $("product-description").value = product.description || ""; $("product-price").value = product.price; $("product-compare-price").value = product.comparePrice || ""; $("product-stock").value = product.stock; $("product-colours").value = (product.colours || []).join(", "); $("product-sizes").value = (product.sizes || []).join(", "); $("product-sku").value = product.sku || ""; $("product-image").value = product.image || ""; $("product-active").checked = product.active !== false; $("product-featured").checked = Boolean(product.featured); $("product-customizable").checked = Boolean(product.customizable); $("product-made-to-order").checked = Boolean(product.madeToOrder); $("editor-title").textContent = "Edit product"; $("delete-button").classList.remove("hidden"); $("form-error").textContent = ""; window.scrollTo({ top: 0, behavior: "smooth" });
}
async function setAuthenticated(value) { sessionStorage.setItem(AUTH_KEY, value ? "true" : "false"); loginView.classList.toggle("hidden", value); adminView.classList.toggle("hidden", !value); $("logout-button").classList.toggle("hidden", !value); if (value) { await loadProducts(); renderList(); resetEditor(); } }

$("login-form").addEventListener("submit", async (event) => { event.preventDefault(); try { const result = await apiRequest("/auth/login", { method: "POST", body: JSON.stringify({ identifier: $("login-identifier").value, password: $("login-password").value }) }); sessionStorage.setItem(TOKEN_KEY, result.token); $("login-error").textContent = ""; await setAuthenticated(true); } catch (caught) { $("login-error").textContent = caught.message; } });
$("logout-button").addEventListener("click", async () => { try { await apiRequest("/auth/logout", { method: "POST" }); } finally { sessionStorage.removeItem(TOKEN_KEY); setAuthenticated(false); } });
$("reset-request-button").addEventListener("click", async () => { try { const result = await apiRequest("/auth/reset/request", { method: "POST", body: JSON.stringify({ identifier: $("login-identifier").value }) }); $("reset-message").textContent = result.resetToken ? `Testing reset token: ${result.resetToken}` : result.message; } catch (caught) { $("login-error").textContent = caught.message; } });
$("new-product-button").addEventListener("click", resetEditor);
$("cancel-button").addEventListener("click", resetEditor);
$("product-filter").addEventListener("change", renderList);
$("product-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = $("product-name").value.trim();
  const price = Number($("product-price").value);
  const stock = Number($("product-stock").value);
  if (!name || !price || price < 0 || !Number.isInteger(stock) || stock < 0) { $("form-error").textContent = "Add a product name, a valid price, and a whole-number stock quantity."; return; }
  const id = $("product-id").value || `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`;
  const product = { id, name, category: $("product-category").value.trim(), description: $("product-description").value.trim(), price, comparePrice: Number($("product-compare-price").value) || null, stock, colours: listValues($("product-colours").value), sizes: listValues($("product-sizes").value), sku: $("product-sku").value.trim(), image: $("product-image").value.trim(), active: $("product-active").checked, featured: $("product-featured").checked, customizable: $("product-customizable").checked, madeToOrder: $("product-made-to-order").checked, label: $("product-made-to-order").checked ? "Made to order" : $("product-featured").checked ? "Featured" : "" };
  const existingIndex = products.findIndex((item) => item.id === id);
  try {
    const result = await apiRequest(existingIndex === -1 ? "/products" : `/products/${id}`, { method: existingIndex === -1 ? "POST" : "PUT", body: JSON.stringify(product) });
    if (existingIndex === -1) products.push(result.product); else products[existingIndex] = result.product;
    persist(); renderList(); loadEditor(id); showToast(existingIndex === -1 ? "Product added to your testing catalogue" : "Product updated");
  } catch (caught) { $("form-error").textContent = caught.message; }
});
$("delete-button").addEventListener("click", async () => { const id = $("product-id").value; if (!id || !confirm("Remove this product from the testing catalogue?")) return; try { await apiRequest(`/products/${id}`, { method: "DELETE" }); products = products.filter((product) => product.id !== id); persist(); renderList(); resetEditor(); showToast("Product removed"); } catch (caught) { $("form-error").textContent = caught.message; } });
if (sessionStorage.getItem(AUTH_KEY) === "true" && sessionStorage.getItem(TOKEN_KEY)) setAuthenticated(true).catch((caught) => { sessionStorage.clear(); setAuthenticated(false); $("login-error").textContent = caught.message; });
