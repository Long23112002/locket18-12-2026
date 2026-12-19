const EXPIRES_DATE = "2099-12-31T23:59:59Z";
const PURCHASE_DATE = "2001-09-08T00:00:00Z";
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

(function () {
  const body = $response.body;
  if (!body) {
    $done({});
    return;
  }

  try {
    const obj = JSON.parse(body);
    const sub = obj.subscriber || {};
    sub.original_purchase_date = PURCHASE_DATE;
    sub.first_seen = PURCHASE_DATE;
    sub.entitlements = sub.entitlements || {};
    sub.subscriptions = sub.subscriptions || {};

    for (const key of ENTITLEMENT_KEYS) {
      sub.entitlements[key] = {
        expires_date: EXPIRES_DATE,
        grace_period_expires_date: null,
        original_purchase_date: PURCHASE_DATE,
        ownership_type: "PURCHASED",
        product_identifier: PRODUCT_ID,
        product_plan_identifier: PRODUCT_ID,
        purchase_date: PURCHASE_DATE,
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
        expires_date: EXPIRES_DATE,
        grace_period_expires_date: null,
        is_sandbox: false,
        original_purchase_date: PURCHASE_DATE,
        ownership_type: "PURCHASED",
        period_type: "normal",
        purchase_date: PURCHASE_DATE,
        refunded_at: null,
        store: "app_store",
        store_transaction_id: "2000001108724193",
        unsubscribe_detected_at: null,
      };
    }

    obj.subscriber = sub;
    $done({ body: JSON.stringify(obj) });
  } catch (e) {
    $done({});
  }
})();
