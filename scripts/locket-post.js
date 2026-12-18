const API_BASE = "__BASE_URL__";

(function () {
  const rawBody = $request.body;
  if (!rawBody) {
    $done({});
    return;
  }

  const hasGif = rawBody.includes(".gif") || rawBody.includes("caption:voice_");
  let hasVid = false;
  try {
    const ts = Number((typeof $persistentStore !== "undefined" && $persistentStore.read("locket_pvid_ts")) || 0);
    if (ts > 0 && Date.now() - ts < 300000) hasVid = true;
  } catch (e) {}

  if (!hasGif && !hasVid) {
    $done({});
    return;
  }

  const h = $request.headers || {};
  const auth = h["Authorization"] || h["authorization"] || "";
  const appCheck = h["X-Firebase-AppCheck"] || h["x-firebase-appcheck"] || "";

  $httpClient.post(
    {
      url: `${API_BASE}/api/vid-prepare`,
      timeout: 26,
      headers: {
        "Content-Type": "application/json",
        "X-Locket-Auth": auth,
        "X-Locket-AppCheck": appCheck,
      },
      body: rawBody,
    },
    function (err, resp, data) {
      if (err || !data) {
        $done({});
        return;
      }
      try {
        const j = JSON.parse(data);
        if (j && j.changed && j.body) {
          $done({ body: j.body });
          return;
        }
      } catch (e) {}
      $done({});
    }
  );
})();

