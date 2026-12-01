"use strict";

const ALLOWED_HEADERS = new Set([
  "authorization",
  "content-type",
  "http-referer",
  "x-title",
]);
const MAX_BODY_BYTES = 160000;
const requestTimes = [];

function underRateLimit() {
  const now = Date.now();
  while (requestTimes.length && now - requestTimes[0] > 60000) requestTimes.shift();
  if (requestTimes.length >= 12) return false;
  requestTimes.push(now);
  return true;
}

function isCourseUrl(value) {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      (url.hostname === "sflep.com" || url.hostname.endsWith(".sflep.com"));
  } catch {
    return false;
  }
}

function isAllowedEndpoint(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ||
      (url.protocol === "http:" && /^(?:localhost|127\.0\.0\.1)$/.test(url.hostname));
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "WL_AI_CHAT") return false;
  if (!isCourseUrl(sender.tab?.url || "") || !isAllowedEndpoint(message.payload?.endpoint)) {
    sendResponse({ ok: false, status: 0, text: "请求来源或接口地址不受支持" });
    return false;
  }
  if (!underRateLimit()) {
    sendResponse({ ok: false, status: 429, text: "AI 请求过于频繁，请稍后再试" });
    return false;
  }
  const body = String(message.payload.body || "");
  if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) {
    sendResponse({ ok: false, status: 413, text: "AI 请求内容过大" });
    return false;
  }

  const headers = {};
  for (const [name, value] of Object.entries(message.payload.headers || {})) {
    if (ALLOWED_HEADERS.has(name.toLowerCase()) && typeof value === "string") headers[name] = value;
  }

  fetch(message.payload.endpoint, {
    method: "POST",
    headers,
    body,
  }).then(async (response) => {
    sendResponse({ ok: response.ok, status: response.status, text: await response.text() });
  }).catch((error) => {
    sendResponse({ ok: false, status: 0, text: error.message || String(error) });
  });
  return true;
});
