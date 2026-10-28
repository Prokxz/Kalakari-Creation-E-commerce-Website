const STORAGE_KEY = "kalakari-testing-products";
const API_BASE = "http://localhost:4174/api";
const defaultProducts = [
  { id: "forever-bloom-box", name: "Forever Bloom Box", category: "Preserved flowers", price: 1499, stock: 8, label: "Bestseller", image: "https://images.unsplash.com/photo-1526047932273-341f2a7631f9?auto=format&fit=crop&w=700&q=85" },
  { id: "celebration-hamper", name: "The Celebration Hamper", category: "Curated hampers", price: 1999, stock: 5, image: "https://images.unsplash.com/photo-1607344645866-009c320b63e0?auto=format&fit=crop&w=700&q=85" },
  { id: "petal-letter", name: "The Petal Letter", category: "Personalised keepsakes", price: 899, stock: 4, label: "Made to order", image: "https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=700&q=85" },
];

let products = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") || defaultProducts;
const cartCount = document.querySelector(".cart-count");
const toast = document.querySelector(".toast");
let cartItems = 0;
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2200);
}

function productCard(product) {
  return `<article class="product-card">
    <div class="product-image">${product.label ? `<span class="tag ${product.label === "Made to order" ? "tag-dark" : ""}">${product.label}</span>` : ""}
      <button aria-label="Save ${product.name}" class="heart">♡</button>
      <img src="${product.image || "https://images.unsplash.com/photo-1512909006721-3d6018887383?auto=format&fit=crop&w=700&q=85"}" alt="${product.name}" />
    </div>
    <div class="product-info"><div><h3>${product.name}</h3><p>${product.category}</p></div><strong>₹${Number(product.price).toLocaleString("en-IN")}</strong></div>
    <button class="add-button" data-product="${product.name}">Add to bag <span>+</span></button>
  </article>`;
}

function renderProducts() {
  const grid = document.querySelector(".product-grid");
  if (grid) grid.innerHTML = products.filter((product) => product.active !== false).map(productCard).join("");
}

async function loadApiProducts() {
  try {
    const response = await fetch(`${API_BASE}/products`);
    if (!response.ok) return;
    const result = await response.json();
    if (result.products.length) {
      products = result.products;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
      renderProducts();
      bindProductActions();
    }
  } catch {
    // The local API is optional while the static storefront is being previewed.
  }
}

function bindProductActions() {
  document.querySelectorAll(".add-button").forEach((button) => {
    button.addEventListener("click", () => {
      cartItems += 1;
      cartCount.textContent = cartItems;
      showToast(`${button.dataset.product} added to your bag`);
    });
  });
  document.querySelectorAll(".heart").forEach((button) => {
    button.addEventListener("click", () => {
      button.classList.toggle("saved");
      button.textContent = button.classList.contains("saved") ? "♥" : "♡";
    });
  });
}

renderProducts();
bindProductActions();
loadApiProducts();
document.querySelector('[data-action="cart"]').addEventListener("click", () => showToast(cartItems ? `${cartItems} item${cartItems > 1 ? "s" : ""} in your bag` : "Your bag is waiting for something lovely"));
document.querySelector('[data-action="search"]').addEventListener("click", () => showToast("Search will be connected in the shop experience"));
document.querySelector('[data-action="menu"]').addEventListener("click", () => showToast("Menu navigation will be connected in the next frontend pass"));
