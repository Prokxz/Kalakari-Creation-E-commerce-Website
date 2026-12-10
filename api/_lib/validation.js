const { HttpError } = require("./http");

const PAYMENT_METHODS = ["cod", "upi"];
const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"];
const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" };
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UPI_ID_PATTERN = /^[\w.-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
const ORDER_STATUSES = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "Delivered", "Cancelled"];
const CUSTOMIZATION_FIELDS = ["giftMessage", "nameText", "colour", "size", "instructions"];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function slugify(value) {
  return String(value).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "item";
}

function text(value, max = 2000) {
  return String(value ?? "").trim().slice(0, max);
}

function stringList(value) {
  return Array.isArray(value) ? value.map((item) => text(item, 60)).filter(Boolean).slice(0, 20) : [];
}

function validateProduct(input) {
  if (!input || !text(input.name) || !text(input.category)) return "Product name and category are required.";
  if (!Number.isFinite(Number(input.price)) || Number(input.price) < 0) return "Product price must be a non-negative number.";
  if (!Number.isInteger(Number(input.stock)) || Number(input.stock) < 0) return "Product stock must be a non-negative whole number.";
  if (input.comparePrice !== undefined && input.comparePrice !== null && input.comparePrice !== "") {
    const compare = Number(input.comparePrice);
    if (!Number.isFinite(compare) || compare <= Number(input.price)) return "Compare price must be higher than the selling price.";
  }
  if (input.colours !== undefined && !Array.isArray(input.colours)) return "Colours must be an array.";
  if (input.sizes !== undefined && !Array.isArray(input.sizes)) return "Sizes must be an array.";
  return null;
}

/** Normalises admin product input into the shape both stores accept. */
function productInput(input) {
  const error = validateProduct(input);
  if (error) throw new HttpError(400, error);
  const compare = input.comparePrice === undefined || input.comparePrice === null || input.comparePrice === "" ? null : Number(input.comparePrice);
  return {
    name: text(input.name, 200),
    category: text(input.category, 120),
    description: text(input.description, 5000),
    price: Number(input.price),
    comparePrice: compare,
    stock: Number(input.stock),
    colours: stringList(input.colours),
    sizes: stringList(input.sizes),
    sku: text(input.sku, 60),
    image: text(input.image, 1000),
    active: input.active !== false,
    featured: Boolean(input.featured),
    customizable: Boolean(input.customizable),
    madeToOrder: Boolean(input.madeToOrder),
    // Optional: the admin may set the web address. Empty means "make one from the name".
    slug: productSlug(input.slug),
  };
}

function productSlug(value) {
  const slug = text(value, 80).toLowerCase();
  if (!slug) return "";
  if (!SLUG_PATTERN.test(slug)) throw new HttpError(400, "The web address (slug) may only use lowercase letters, numbers and single hyphens, e.g. forever-bloom-box.");
  return slug;
}

function categoryInput(input) {
  const name = text(input?.name, 80);
  if (!name) throw new HttpError(400, "Category name is required.");
  return { name, description: text(input?.description, 300), active: input?.active !== false };
}

function optionalNumber(value) {
  return value === undefined || value === null || value === "" ? null : Number(value);
}

/** Business settings the owner edits in the admin panel. */
function settingsInput(input) {
  const deliveryCharge = Number(input?.deliveryCharge);
  if (!Number.isFinite(deliveryCharge) || deliveryCharge < 0 || deliveryCharge > 100000) throw new HttpError(400, "Delivery charge must be a number from 0 to 100000.");
  const freeDeliveryThreshold = optionalNumber(input?.freeDeliveryThreshold);
  if (freeDeliveryThreshold !== null && (!Number.isFinite(freeDeliveryThreshold) || freeDeliveryThreshold <= 0)) throw new HttpError(400, "Free delivery threshold must be a positive amount, or empty for no free delivery.");
  const upiId = text(input?.upiId, 300) || null;
  if (upiId && !UPI_ID_PATTERN.test(upiId)) throw new HttpError(400, "That doesn't look like a UPI ID. It should look like name@bank, e.g. kalakari@okaxis.");
  const lowStockThreshold = input?.lowStockThreshold === undefined || input?.lowStockThreshold === "" ? 3 : Number(input.lowStockThreshold);
  if (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0 || lowStockThreshold > 1000) throw new HttpError(400, "Low-stock alert level must be a whole number from 0 to 1000.");
  return { deliveryCharge, freeDeliveryThreshold, upiId, lowStockThreshold };
}

/** Admin changes to an order: status, payment status and/or a note. */
function orderUpdateInput(input) {
  const status = input?.status ? text(input.status, 20) : null;
  const paymentStatus = input?.paymentStatus ? text(input.paymentStatus, 20).toLowerCase() : null;
  const note = text(input?.note, 500) || null;
  if (status && !ORDER_STATUSES.includes(status)) throw new HttpError(400, `Order status must be one of: ${ORDER_STATUSES.join(", ")}.`);
  if (paymentStatus && !PAYMENT_STATUSES.includes(paymentStatus)) throw new HttpError(400, `Payment status must be one of: ${PAYMENT_STATUSES.join(", ")}.`);
  if (!status && !paymentStatus && !note) throw new HttpError(400, "Nothing to update.");
  return { status, paymentStatus, note };
}

function uploadInput(input) {
  const contentType = text(input?.contentType, 40).toLowerCase();
  const size = Number(input?.size);
  if (!IMAGE_TYPES[contentType]) throw new HttpError(400, "Images must be JPEG, PNG, WebP or AVIF.");
  if (!Number.isInteger(size) || size <= 0 || size > MAX_IMAGE_BYTES) throw new HttpError(400, "Images must be smaller than 5 MB.");
  // thumbnail: also return an upload target for a small copy (<name>-sm.<ext>) used in product grids.
  return { contentType, size, extension: IMAGE_TYPES[contentType], thumbnail: input?.thumbnail === true };
}

function digits(value) {
  return String(value ?? "").replace(/\D/g, "");
}

/** Validates a checkout payload. Prices and totals are never taken from the client. */
function orderInput(input) {
  const customer = input?.customer || {};
  const shipping = input?.shipping || {};
  const name = text(customer.name, 120);
  const phone = digits(customer.phone).replace(/^(91)(\d{10})$/, "$2");
  if (!name) throw new HttpError(400, "Customer name is required.");
  if (!/^\d{10}$/.test(phone)) throw new HttpError(400, "A 10-digit phone number is required.");
  const email = text(customer.email, 200).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Email address is not valid.");
  const address = text(shipping.address, 500);
  const city = text(shipping.city, 100);
  const state = text(shipping.state, 100);
  const pincode = digits(shipping.pincode);
  if (!address || !city || !state) throw new HttpError(400, "Shipping address, city and state are required.");
  if (!/^\d{6}$/.test(pincode)) throw new HttpError(400, "A 6-digit PIN code is required.");
  const paymentMethod = input.paymentMethod ? text(input.paymentMethod, 20).toLowerCase() : "cod";
  if (!PAYMENT_METHODS.includes(paymentMethod)) throw new HttpError(400, `Payment method must be one of: ${PAYMENT_METHODS.join(", ")}.`);
  if (!Array.isArray(input.items) || input.items.length === 0) throw new HttpError(400, "At least one order item is required.");
  if (input.items.length > 50) throw new HttpError(400, "An order can contain at most 50 items.");
  const items = input.items.map((item) => {
    const quantity = Number(item?.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new HttpError(400, "Each item quantity must be a whole number from 1 to 99.");
    const customization = {};
    for (const field of CUSTOMIZATION_FIELDS) {
      const value = text(item?.customization?.[field], 500);
      if (value) customization[field] = value;
    }
    return { productId: text(item?.productId, 100), quantity, customization };
  });
  // Sent by checkout so a retried request returns the same order instead of placing a second one.
  // Spam trap: a hidden checkout field that only bots fill in.
  if (text(input.kc_check, 200)) throw new HttpError(400, "Your order could not be placed. Please contact us on WhatsApp.");
  const clientReference = text(input.clientReference, 60);
  if (clientReference && !UUID_PATTERN.test(clientReference)) throw new HttpError(400, "Order reference is not valid.");
  return {
    customer: { name, phone, email: email || null },
    shipping: {
      name: text(shipping.name, 120) || name,
      phone: digits(shipping.phone).replace(/^(91)(\d{10})$/, "$2") || phone,
      address,
      city,
      state,
      pincode,
    },
    items,
    paymentMethod,
    notes: text(input.notes, 1000) || null,
    clientReference: clientReference ? clientReference.toLowerCase() : null,
  };
}

function deliveryCharge(subtotal, settings) {
  const threshold = settings.freeDeliveryThreshold;
  if (threshold !== null && threshold !== undefined && subtotal >= Number(threshold)) return 0;
  return Number(settings.deliveryCharge || 0);
}

function orderNumberDate(date = new Date()) {
  // Order numbers follow the business's local date (India Standard Time).
  return new Date(date.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10).replaceAll("-", "");
}

module.exports = {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  ORDER_STATUSES,
  IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  UPI_ID_PATTERN,
  categoryInput,
  settingsInput,
  orderUpdateInput,
  uploadInput,
  UUID_PATTERN,
  slugify,
  validateProduct,
  productInput,
  orderInput,
  deliveryCharge,
  orderNumberDate,
};
