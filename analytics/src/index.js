const EVENT_TYPES = new Set(["page_view", "section_view", "link_click"]);
const LINK_KINDS = new Set(["internal", "external", "email", "phone", "file"]);

function cleanText(value, maxLength = 200) {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return cleaned ? cleaned.slice(0, maxLength) : null;
}

function safePath(value) {
  const path = cleanText(value, 500);
  if (!path || !path.startsWith("/") || path.startsWith("//")) return null;
  return path.split(/[?#]/, 1)[0].slice(0, 300) || "/";
}

function corsHeaders(origin, env) {
  if (!origin || origin !== env.ALLOWED_ORIGIN) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function jsonResponse(data, status, cors) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  };
  if (cors) Object.assign(headers, cors);
  return new Response(JSON.stringify(data), { status, headers });
}

function unauthorized(request, env) {
  const expected = env.ADMIN_TOKEN;
  const actual = request.headers.get("Authorization") || "";
  return !expected || actual !== "Bearer " + expected;
}

async function collect(request, env, cors) {
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > 4096) return jsonResponse({ error: "payload_too_large" }, 413, cors);

  const rawBody = await request.text();
  if (rawBody.length > 4096) return jsonResponse({ error: "payload_too_large" }, 413, cors);

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400, cors);
  }

  if (!payload || !EVENT_TYPES.has(payload.eventType)) {
    return jsonResponse({ error: "invalid_event_type" }, 400, cors);
  }

  const pagePath = safePath(payload.pagePath);
  if (!pagePath) return jsonResponse({ error: "invalid_page_path" }, 400, cors);

  const linkKind = LINK_KINDS.has(payload.linkKind) ? payload.linkKind : null;
  if (payload.eventType === "link_click" && !linkKind) {
    return jsonResponse({ error: "invalid_link_kind" }, 400, cors);
  }

  const cf = request.cf || {};
  const asn = Number.isFinite(Number(cf.asn)) && cf.asn ? Number(cf.asn) : null;

  await env.DB.prepare(
    "INSERT INTO analytics_events (" +
      "occurred_at, event_type, page_path, page_title, referrer_host, " +
      "utm_source, utm_medium, utm_campaign, section_id, section_title, " +
      "link_kind, link_host, link_path, link_label, " +
      "country, region, region_code, city, timezone, asn, as_org" +
    ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    Math.floor(Date.now() / 1000),
    payload.eventType,
    pagePath,
    cleanText(payload.pageTitle, 180),
    cleanText(payload.referrerHost, 160),
    cleanText(payload.utmSource, 100),
    cleanText(payload.utmMedium, 100),
    cleanText(payload.utmCampaign, 120),
    cleanText(payload.sectionId, 100),
    cleanText(payload.sectionTitle, 180),
    linkKind,
    cleanText(payload.linkHost, 180),
    safePath(payload.linkPath),
    cleanText(payload.linkLabel, 120),
    cleanText(cf.country, 8),
    cleanText(cf.region, 100),
    cleanText(cf.regionCode, 16),
    cleanText(cf.city, 100),
    cleanText(cf.timezone, 80),
    asn,
    cleanText(cf.asOrganization, 180)
  ).run();

  return new Response(null, {
    status: 204,
    headers: {
      ...cors,
      "Cache-Control": "no-store"
    }
  });
}

async function getSummary(env, days) {
  const cutoff = Math.floor(Date.now() / 1000) - days * 24 * 60 * 60;
  const base = "FROM analytics_events WHERE occurred_at >= ?";
  const query = (select, suffix = "") =>
    env.DB.prepare(select + " " + base + suffix).bind(cutoff);
  const observe = (label, promise) => promise.catch(error => {
    console.error("[portfolio-analytics] SQL query failed:", label, error);
    throw error;
  });

  const [
    totals, locations, sources, pages, sections, links, networks, daily, recent
  ] = await Promise.all([
    observe("totals", query(
      "SELECT COUNT(*) AS total_events, " +
      "COALESCE(SUM(CASE WHEN event_type = 'page_view' THEN 1 ELSE 0 END), 0) AS page_views, " +
      "COALESCE(SUM(CASE WHEN event_type = 'section_view' THEN 1 ELSE 0 END), 0) AS section_views, " +
      "COALESCE(SUM(CASE WHEN event_type = 'link_click' THEN 1 ELSE 0 END), 0) AS link_clicks"
    ).first()),
    observe("locations", query(
      "SELECT country, region, city, COUNT(*) AS events " +
      "GROUP BY country, region, city ORDER BY events DESC LIMIT 20"
    ).all()),
    observe("sources", query(
      "SELECT COALESCE(NULLIF(utm_source, ''), NULLIF(referrer_host, ''), 'Direct') AS source, " +
      "COALESCE(NULLIF(utm_medium, ''), '') AS medium, " +
      "COALESCE(NULLIF(utm_campaign, ''), '') AS campaign, COUNT(*) AS events " +
      "AND event_type = 'page_view' GROUP BY source, medium, campaign " +
      "ORDER BY events DESC LIMIT 20"
    ).all()),
    observe("pages", query(
      "SELECT page_path, COUNT(*) AS views " +
      "AND event_type = 'page_view' GROUP BY page_path ORDER BY views DESC LIMIT 20"
    ).all()),
    observe("sections", query(
      "SELECT section_id, section_title, COUNT(*) AS views " +
      "AND event_type = 'section_view' GROUP BY section_id, section_title " +
      "ORDER BY views DESC LIMIT 20"
    ).all()),
    observe("links", query(
      "SELECT link_kind, link_host, link_path, link_label, COUNT(*) AS clicks " +
      "AND event_type = 'link_click' " +
      "GROUP BY link_kind, link_host, link_path, link_label ORDER BY clicks DESC LIMIT 30"
    ).all()),
    observe("networks", query(
      "SELECT asn, as_org, country, COUNT(*) AS events " +
      "AND asn IS NOT NULL GROUP BY asn, as_org, country ORDER BY events DESC LIMIT 20"
    ).all()),
    observe("daily", query(
      "SELECT date(occurred_at, 'unixepoch') AS day, " +
      "SUM(CASE WHEN event_type = 'page_view' THEN 1 ELSE 0 END) AS page_views, " +
      "SUM(CASE WHEN event_type = 'link_click' THEN 1 ELSE 0 END) AS link_clicks " +
      "GROUP BY day ORDER BY day ASC"
    ).all()),
    observe("recent", query(
      "SELECT datetime(occurred_at, 'unixepoch') AS at, event_type, page_path, " +
      "country, region, city, section_title, link_kind, link_host, link_path, link_label " +
      "ORDER BY occurred_at DESC LIMIT 50"
    ).all())
  ]);

  const rows = result => result && Array.isArray(result.results) ? result.results : [];
  return {
    range_days: days,
    totals: totals || { total_events: 0, page_views: 0, section_views: 0, link_clicks: 0 },
    locations: rows(locations),
    sources: rows(sources),
    pages: rows(pages),
    sections: rows(sections),
    links: rows(links),
    networks: rows(networks),
    daily: rows(daily),
    recent: rows(recent)
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const cors = corsHeaders(origin, env);

    if (request.method === "OPTIONS") {
      if (!cors) return new Response("Forbidden", { status: 403 });
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return jsonResponse({ ok: true, service: "portfolio-analytics" }, 200, cors);
    }

    if (url.pathname === "/collect" && request.method === "POST") {
      if (!cors) return new Response("Forbidden", { status: 403 });
      try {
        return await collect(request, env, cors);
      } catch {
        return jsonResponse({ error: "collection_failed" }, 500, cors);
      }
    }

    if (url.pathname === "/api/summary" && request.method === "GET") {
      if (!cors) return new Response("Forbidden", { status: 403 });
      if (unauthorized(request, env)) {
        return jsonResponse({ error: "unauthorized" }, 401, cors);
      }
      const requestedDays = Number(url.searchParams.get("days") || 30);
      const days = [7, 30, 90].includes(requestedDays) ? requestedDays : 30;
      try {
        return jsonResponse(await getSummary(env, days), 200, cors);
      } catch (error) {
        console.error("[portfolio-analytics] Summary endpoint failed:", error);
        return jsonResponse({ error: "query_failed" }, 500, cors);
      }
    }

    return jsonResponse({ error: "not_found" }, 404, cors);
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      env.DB.prepare(
        "DELETE FROM analytics_events WHERE occurred_at < unixepoch('now', '-180 days')"
      ).run()
    );
  }
};
