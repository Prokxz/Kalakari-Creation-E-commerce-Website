class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(response, status, body, extraHeaders = {}) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders };
  if (process.env.CORS_ORIGIN) headers["access-control-allow-origin"] = process.env.CORS_ORIGIN;
  response.writeHead(status, headers);
  response.end(JSON.stringify(body));
}

function sendError(response, status, message) {
  send(response, status, { error: { message } });
}

async function readBody(request) {
  // Vercel's Node runtime parses JSON bodies onto request.body; the local server does not.
  if (request.body !== undefined) {
    if (typeof request.body === "string") return parseJson(request.body);
    if (Buffer.isBuffer(request.body)) return parseJson(request.body.toString("utf8"));
    return request.body || {};
  }
  let raw = "";
  for await (const chunk of request) {
    raw += chunk;
    if (raw.length > 100_000) throw new HttpError(413, "Request body is too large.");
  }
  return parseJson(raw);
}

function parseJson(raw) {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
}

function bearerToken(request) {
  const header = request.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

module.exports = { HttpError, send, sendError, readBody, bearerToken };
