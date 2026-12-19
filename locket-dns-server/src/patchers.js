const PRODUCT_ID = "locket_1600_1y";

const ENTITLEMENT_KEYS = [
  "Gold", "gold", "pro", "locket_gold", "Locket Gold", "holiday_effects",
  "camera_filters", "camera_filter", "holiday_filter", "holidays",
  "effects", "filters", "filter", "ai_filters", "ai_filter",
  "locket_gold_yearly", "gold_yearly",
];

const SUBSCRIPTION_KEYS = [
  PRODUCT_ID, "Gold", "gold", "pro", "locket_gold", "Locket Gold",
  "holiday_effects", "camera_filters", "camera_filter", "filters",
  "filter", "ai_filters", "ai_filter", "locket_gold_yearly", "gold_yearly",
];

export function patchGold(bodyText, { purchaseDate, expiresDate }) {
  try {
    const obj = JSON.parse(bodyText);
    const sub = obj.subscriber || {};
    sub.original_purchase_date = purchaseDate;
    sub.first_seen = purchaseDate;
    sub.entitlements = sub.entitlements || {};
    sub.subscriptions = sub.subscriptions || {};

    for (const key of ENTITLEMENT_KEYS) {
      sub.entitlements[key] = {
        expires_date: expiresDate,
        grace_period_expires_date: null,
        original_purchase_date: purchaseDate,
        ownership_type: "PURCHASED",
        product_identifier: PRODUCT_ID,
        product_plan_identifier: PRODUCT_ID,
        purchase_date: purchaseDate,
        store: "app_store",
        is_sandbox: false,
        unsubscribe_detected_at: null,
        billing_issues_detected_at: null,
      };
    }

    for (const key of SUBSCRIPTION_KEYS) {
      sub.subscriptions[key] = {
        auto_resume_date: null,
        billing_issues_detected_at: null,
        display_name: PRODUCT_ID,
        expires_date: expiresDate,
        grace_period_expires_date: null,
        is_sandbox: false,
        original_purchase_date: purchaseDate,
        ownership_type: "PURCHASED",
        period_type: "normal",
        purchase_date: purchaseDate,
        refunded_at: null,
        store: "app_store",
        store_transaction_id: "2000001108724193",
        unsubscribe_detected_at: null,
      };
    }

    obj.subscriber = sub;
    return JSON.stringify(obj);
  } catch (e) {
    return bodyText;
  }
}

export function patchBadge(bodyText, reqUrl, selfNick = "") {
  try {
    const obj = JSON.parse(bodyText);
    const isSelfReq = String(reqUrl || "").includes("getAccountInfo");
    const nick = String(selfNick || "").replace(/^@+/, "").trim().toLowerCase();

    function applyBadge(node) {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        node.forEach(applyBadge);
        return;
      }
      if ("username" in node) {
        const username = String(node.username || "").replace(/^@+/, "").trim().toLowerCase();
        if ((nick && username === nick) || (isSelfReq && !nick)) {
          node.badge = "locket_gold";
        }
      } else if (isSelfReq && !nick && ("uid" in node || "badge" in node)) {
        node.badge = "locket_gold";
      }
      if (node.result && typeof node.result === "object") applyBadge(node.result);
      if (node.data && typeof node.data === "object") applyBadge(node.data);
      if (node.user && typeof node.user === "object") applyBadge(node.user);
    }

    applyBadge(obj);
    return JSON.stringify(obj);
  } catch (e) {
    return bodyText;
  }
}

let cachedRcPatch = null;
let cachedRcAt = 0;
const RC_CACHE_TTL_MS = 10 * 60 * 1000;

export function clearRcCache() {
  cachedRcPatch = null;
  cachedRcAt = 0;
}

export async function getRcPatch(workerBaseUrl) {
  if (cachedRcPatch && Date.now() - cachedRcAt < RC_CACHE_TTL_MS) {
    return cachedRcPatch;
  }
  const url = `${workerBaseUrl.replace(/\/+$/, "")}/api/raw-rc.json`;
  const resp = await fetch(url, { headers: { Accept: "application/json" } });
  if (!resp.ok) throw new Error(`Failed to fetch RC from ${url}: HTTP ${resp.status}`);
  const parsed = await resp.json();
  cachedRcPatch = parsed;
  cachedRcAt = Date.now();
  return parsed;
}

export async function patchRemoteConfig(bodyText, workerBaseUrl) {
  try {
    const orig = JSON.parse(bodyText);
    const patch = await getRcPatch(workerBaseUrl);
    orig.state = "UPDATE";
    if (patch.templateVersion) {
      orig.templateVersion = String(patch.templateVersion);
      orig.templateVersionNumber = String(patch.templateVersion);
    }
    orig.entries = orig.entries || {};
    const pe = patch.entries || {};

    function deepMergeJsonKey(key) {
      if (!pe[key]) return;
      try {
        const baseObj = orig.entries[key] ? JSON.parse(orig.entries[key]) : {};
        const patchObj = JSON.parse(pe[key]);
        if (baseObj && typeof baseObj === "object" && patchObj && typeof patchObj === "object") {
          orig.entries[key] = JSON.stringify(Object.assign({}, baseObj, patchObj));
          return;
        }
      } catch (e) {}
      orig.entries[key] = pe[key];
    }

    if (pe.widget_frame_event) {
      for (const ok of Object.keys(orig.entries)) {
        if (ok.includes("widget_frame") || ok.includes("holiday_widget")) {
          delete orig.entries[ok];
        }
      }
    }

    for (const k of Object.keys(pe)) {
      if (k === "feature_gates" || k === "upsell_features" || k === "camera" || k === "camera_roll") {
        deepMergeJsonKey(k);
      } else {
        orig.entries[k] = pe[k];
      }
    }

    delete orig.entries.feature_discovery_popup_config;
    return JSON.stringify(orig);
  } catch (e) {
    return bodyText;
  }
}

export function handleRcrt(reqBodyText, minVer = 2026121913400) {
  try {
    const body = JSON.parse(reqBodyText || "{}");
    const currentVer = Number(body.lastKnownTemplateVersion || body.last_known_template_version || 0);
    if (currentVer < minVer) {
      return JSON.stringify({ latestTemplateVersionNumber: String(minVer) });
    }
  } catch (e) {}
  return JSON.stringify({ retryIntervalSeconds: 180 });
}
