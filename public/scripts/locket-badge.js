const SELF_NICK = "";

(function () {
  const body = $response.body;
  if (!body) {
    $done({});
    return;
  }

  try {
    const obj = JSON.parse(body);
    const reqUrl = String(($request && $request.url) || "");
    const isSelfReq = reqUrl.includes("getAccountInfo");

    function applyBadge(node) {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        node.forEach(applyBadge);
        return;
      }

      if ("username" in node) {
        const username = String(node.username || "").replace(/^@+/, "").trim().toLowerCase();
        if (username === SELF_NICK || (isSelfReq && !SELF_NICK)) {
          node.badge = "locket_gold";
        }
      } else if (isSelfReq && !SELF_NICK && ("uid" in node || "badge" in node)) {
        node.badge = "locket_gold";
      }

      if (node.result && typeof node.result === "object") applyBadge(node.result);
      if (node.data && typeof node.data === "object") applyBadge(node.data);
      if (node.user && typeof node.user === "object") applyBadge(node.user);
    }

    applyBadge(obj);
    $done({ body: JSON.stringify(obj) });
  } catch (e) {
    $done({});
  }
})();
