const RC_URL = "__BASE_URL__/api/raw-rc.json?v=19";
const CACHE_KEY = "locket_rc_cache_v19";
const TS_KEY = "locket_rc_ts_v19";
const CACHE_TTL_MS = 43200000;

(function () {
  const origBody = typeof $response !== "undefined" && $response ? $response.body : "";
  if (!origBody) {
    $done({});
    return;
  }

  function applyRcPatch(dataStr) {
    try {
      const orig = JSON.parse(origBody);
      const patch = JSON.parse(dataStr);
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
        for (const ok in orig.entries) {
          if (ok.indexOf("widget_frame") >= 0 || ok.indexOf("holiday_widget") >= 0) {
            delete orig.entries[ok];
          }
        }
      }
      for (const k in pe) {
        if (k === "feature_gates" || k === "camera") deepMergeJsonKey(k);
        else orig.entries[k] = pe[k];
      }
      delete orig.entries.feature_discovery_popup_config;
      $done({ body: JSON.stringify(orig) });
      return true;
    } catch (e) {
      return false;
    }
  }

  let cachedRc = "";
  let cachedTs = 0;
  try {
    if (typeof $persistentStore !== "undefined") {
      cachedRc = $persistentStore.read(CACHE_KEY) || "";
      cachedTs = Number($persistentStore.read(TS_KEY) || 0);
    }
  } catch (e) {}

  if (cachedRc && cachedTs > 0 && Date.now() - cachedTs < CACHE_TTL_MS) {
    if (applyRcPatch(cachedRc)) return;
  }

  $httpClient.get({ url: RC_URL, timeout: 10 }, function (err, resp, data) {
    if (err || !data) {
      if (cachedRc && applyRcPatch(cachedRc)) return;
      $done({});
      return;
    }
    try {
      if (typeof $persistentStore !== "undefined" && data.length > 200) {
        $persistentStore.write(data, CACHE_KEY);
        $persistentStore.write(String(Date.now()), TS_KEY);
      }
    } catch (e) {}
    if (!applyRcPatch(data)) $done({});
  });
})();
