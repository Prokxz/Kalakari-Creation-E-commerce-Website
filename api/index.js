// Vercel serverless entry point. vercel.json rewrites every /api/* request here.
const { handler } = require("./_lib/app");

module.exports = handler;
