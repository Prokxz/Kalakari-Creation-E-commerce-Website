// Starts the local server (frontend + API) on a free port with a throwaway JSON data file.
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

async function startServer() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "kalakari-test-"));
  process.env.KALAKARI_DATA_FILE = path.join(dir, "data.json");
  process.env.DATA_BACKEND = "json";
  const { resetStore } = require("../api/_lib/store");
  resetStore();
  const { createServer } = require("../scripts/dev-server");
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function request(method, route, payload, token) {
    const response = await fetch(`${baseUrl}${route}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const type = response.headers.get("content-type") || "";
    return { status: response.status, body: type.includes("json") ? await response.json() : await response.text(), headers: response.headers };
  }

  async function stop() {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  }

  /** Changes stored settings directly (the testing store re-reads its file on every request). */
  async function setSettings(changes) {
    const file = process.env.KALAKARI_DATA_FILE;
    await request("GET", "/api/settings"); // make sure the data file exists
    const data = JSON.parse(await fs.readFile(file, "utf8"));
    data.settings = { ...data.settings, ...changes };
    await fs.writeFile(file, JSON.stringify(data));
  }

  return { baseUrl, request, stop, setSettings };
}

const ADMIN = { identifier: "owner@kalakari.test", password: "kalakari-test" };

const ORDER_CONTACT = {
  customer: { name: "Test Customer", phone: "+91 87705 54290", email: "test@example.com" },
  shipping: { address: "12 Market Road", city: "Jabalpur", state: "Madhya Pradesh", pincode: "483225" },
};

module.exports = { startServer, ADMIN, ORDER_CONTACT };
