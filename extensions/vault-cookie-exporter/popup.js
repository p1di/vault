const domainLabel = document.getElementById("domainLabel");
const countPill = document.getElementById("countPill");
const domainInput = document.getElementById("domainInput");
const searchInput = document.getElementById("searchInput");
const subdomainsToggle = document.getElementById("subdomainsToggle");
const revealToggle = document.getElementById("revealToggle");
const refreshBtn = document.getElementById("refreshBtn");
const cookieList = document.getElementById("cookieList");
const statusMsg = document.getElementById("statusMsg");

const copyHeaderBtn = document.getElementById("copyHeaderBtn");
const copyNetscapeBtn = document.getElementById("copyNetscapeBtn");
const downloadNetscapeBtn = document.getElementById("downloadNetscapeBtn");
const copyJsonBtn = document.getElementById("copyJsonBtn");
const downloadJsonBtn = document.getElementById("downloadJsonBtn");

const actionButtons = [
  copyHeaderBtn,
  copyNetscapeBtn,
  downloadNetscapeBtn,
  copyJsonBtn,
  downloadJsonBtn,
];

let activeTabUrl = "";
let activeHost = "";
let loadedCookies = [];
let statusTimer = null;

function setStatus(text, isError = false) {
  statusMsg.textContent = text;
  statusMsg.classList.toggle("error", isError);
  if (statusTimer) {
    clearTimeout(statusTimer);
  }
  if (text) {
    statusTimer = setTimeout(() => {
      statusMsg.textContent = "";
      statusMsg.classList.remove("error");
    }, 2600);
  }
}

function getBaseDomain(host) {
  const clean = (host || "").trim().toLowerCase().replace(/^\.+/, "");
  if (!clean) return "";
  if (clean === "localhost" || /^\d{1,3}(\.\d{1,3}){3}$/.test(clean) || clean.includes(":")) {
    return clean;
  }
  const parts = clean.split(".");
  if (parts.length <= 2) return clean;
  const twoPartTlds = new Set(["co.uk", "org.uk", "ac.uk", "com.au", "net.au", "co.nz", "co.jp", "com.br", "ts.net"]);
  const tail2 = parts.slice(-2).join(".");
  if (twoPartTlds.has(tail2) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return tail2;
}

function domainMatches(cookieDomain, targetDomain, includeSubdomains) {
  const cDom = (cookieDomain || "").toLowerCase().replace(/^\.+/, "");
  const tDom = (targetDomain || "").toLowerCase().replace(/^\.+/, "");
  if (!cDom || !tDom) return false;
  if (cDom === tDom) return true;
  if (includeSubdomains) {
    return cDom.endsWith("." + tDom) || tDom.endsWith("." + cDom);
  }
  return tDom.endsWith("." + cDom);
}

function normalizeStoreFilter() {
  const query = searchInput.value.trim().toLowerCase();
  if (!query) return loadedCookies;
  return loadedCookies.filter((c) => c.name.toLowerCase().includes(query));
}

function maskValue(val) {
  if (!val) return "(empty)";
  if (val.length <= 8) return "•".repeat(val.length);
  return `${val.slice(0, 4)}••••${val.slice(-4)}`;
}

function renderCookies() {
  const filtered = normalizeStoreFilter();
  countPill.textContent = String(filtered.length);

  for (const btn of actionButtons) {
    btn.disabled = filtered.length === 0;
  }

  cookieList.replaceChildren();
  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = loadedCookies.length === 0
      ? "No cookies found for this domain."
      : "No cookies match your filter.";
    cookieList.appendChild(empty);
    return;
  }

  const showValues = revealToggle.checked;
  const frag = document.createDocumentFragment();

  for (const cookie of filtered) {
    const item = document.createElement("div");
    item.className = "cookie-item";

    const top = document.createElement("div");
    top.className = "cookie-top";

    const name = document.createElement("span");
    name.className = "cookie-name";
    name.textContent = cookie.name;

    const flags = document.createElement("div");
    flags.className = "cookie-flags";

    if (cookie.httpOnly) {
      const f = document.createElement("span");
      f.className = "flag";
      f.textContent = "HttpOnly";
      flags.appendChild(f);
    }
    if (cookie.secure) {
      const f = document.createElement("span");
      f.className = "flag";
      f.textContent = "Secure";
      flags.appendChild(f);
    }

    top.appendChild(name);
    top.appendChild(flags);

    const meta = document.createElement("div");
    meta.className = "cookie-meta";

    const dom = document.createElement("span");
    dom.textContent = cookie.domain;

    const val = document.createElement("span");
    val.className = "cookie-value";
    val.textContent = showValues ? cookie.value : maskValue(cookie.value);

    meta.appendChild(dom);
    meta.appendChild(val);

    item.appendChild(top);
    item.appendChild(meta);
    frag.appendChild(item);
  }

  cookieList.appendChild(frag);
}

async function loadCookies() {
  const inputHost = domainInput.value.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0].split(":")[0];
  const includeSubdomains = subdomainsToggle.checked;

  if (!inputHost) {
    loadedCookies = [];
    domainLabel.textContent = "No active web domain";
    renderCookies();
    return;
  }

  const lookupDomain = includeSubdomains ? getBaseDomain(inputHost) : inputHost;
  domainLabel.textContent = includeSubdomains ? `*.${lookupDomain}` : lookupDomain;

  try {
    const collected = new Map();

    // Fetch exact URL cookies if input matches active tab host
    if (activeTabUrl && inputHost === activeHost) {
      const urlCookies = await chrome.cookies.getAll({ url: activeTabUrl });
      for (const c of urlCookies) {
        collected.set(`${c.storeId}|${c.domain}|${c.path}|${c.name}`, c);
      }
    }

    // Fetch domain/subdomain cookies
    const allCookies = await chrome.cookies.getAll({});
    for (const c of allCookies) {
      if (domainMatches(c.domain, lookupDomain, includeSubdomains)) {
        collected.set(`${c.storeId}|${c.domain}|${c.path}|${c.name}`, c);
      }
    }

    loadedCookies = Array.from(collected.values()).sort((a, b) => a.name.localeCompare(b.name));
    renderCookies();
  } catch (err) {
    loadedCookies = [];
    renderCookies();
    setStatus("Failed to read cookies", true);
  }
}

function toCookieHeader(cookies) {
  // Prefer most specific path / longest value dedupe isn't needed if distinct; keep exact name=value pairs
  return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
}

function toNetscapeTxt(cookies) {
  const lines = [
    "# Netscape HTTP Cookie File",
    "# https://curl.se/docs/http-cookies.html",
    "# Exported locally by Vault Cookie Exporter",
    "",
  ];
  for (const c of cookies) {
    const domain = c.hostOnly ? c.domain : (c.domain.startsWith(".") ? c.domain : `.${c.domain}`);
    const includeSubdomains = c.hostOnly ? "FALSE" : "TRUE";
    const path = c.path || "/";
    const secure = c.secure ? "TRUE" : "FALSE";
    const expiry = c.expirationDate ? Math.floor(c.expirationDate) : 0;
    const value = (c.value || "").replace(/[\r\n\t]/g, " ");
    lines.push([domain, includeSubdomains, path, secure, expiry, c.name, value].join("\t"));
  }
  return lines.join("\n") + "\n";
}

function toJsonString(cookies) {
  return JSON.stringify(cookies, null, 2);
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    setStatus(`Copied ${label}`);
  } catch {
    setStatus("Clipboard blocked", true);
  }
}

function downloadFile(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus(`Saved ${filename}`);
}

function getSafeFilenameBase() {
  const raw = domainInput.value.trim() || activeHost || "cookies";
  return raw.replace(/[^a-z0-9._-]+/gi, "_");
}

copyHeaderBtn.addEventListener("click", () => {
  const cookies = normalizeStoreFilter();
  if (!cookies.length) return;
  copyText(toCookieHeader(cookies), "Cookie header");
});

copyNetscapeBtn.addEventListener("click", () => {
  const cookies = normalizeStoreFilter();
  if (!cookies.length) return;
  copyText(toNetscapeTxt(cookies), "cookies.txt");
});

downloadNetscapeBtn.addEventListener("click", () => {
  const cookies = normalizeStoreFilter();
  if (!cookies.length) return;
  downloadFile(toNetscapeTxt(cookies), `${getSafeFilenameBase()}-cookies.txt`, "text/plain;charset=utf-8");
});

copyJsonBtn.addEventListener("click", () => {
  const cookies = normalizeStoreFilter();
  if (!cookies.length) return;
  copyText(toJsonString(cookies), "JSON");
});

downloadJsonBtn.addEventListener("click", () => {
  const cookies = normalizeStoreFilter();
  if (!cookies.length) return;
  downloadFile(toJsonString(cookies), `${getSafeFilenameBase()}-cookies.json`, "application/json;charset=utf-8");
});

refreshBtn.addEventListener("click", () => {
  loadCookies().then(() => setStatus("Refreshed"));
});

domainInput.addEventListener("input", () => {
  loadCookies();
});

subdomainsToggle.addEventListener("change", () => {
  loadCookies();
});

searchInput.addEventListener("input", () => {
  renderCookies();
});

revealToggle.addEventListener("change", () => {
  renderCookies();
});

async function init() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.url && /^https?:\/\//i.test(tab.url)) {
      const parsed = new URL(tab.url);
      activeTabUrl = tab.url;
      activeHost = parsed.hostname.toLowerCase();
      domainInput.value = activeHost;
    } else {
      domainInput.value = "";
    }
  } catch {
    domainInput.value = "";
  }
  await loadCookies();
}

init();
