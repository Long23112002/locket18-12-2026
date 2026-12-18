const MIN_VER = 2026121804300;

function reply(obj) {
  $done({
    response: {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(obj),
    },
  });
}

try {
  const raw = typeof $request !== "undefined" && $request && $request.body ? String($request.body) : "{}";
  const body = JSON.parse(raw);
  const currentVer = Number(body.lastKnownTemplateVersion || body.last_known_template_version || 0);

  if (currentVer < MIN_VER) {
    reply({ latestTemplateVersionNumber: String(MIN_VER) });
  } else {
    reply({ retryIntervalSeconds: 180 });
  }
} catch (e) {
  reply({ retryIntervalSeconds: 180 });
}
