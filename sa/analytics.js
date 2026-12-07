(() => {
  "use strict";

  // Replace YOUR-SUBDOMAIN after deploying the Cloudflare Worker.
  const COLLECT_URL = "https://portfolio-analytics.YOUR-SUBDOMAIN.workers.dev/collect";
  const BEACON_TOKEN = "398ec853226b4fb196411924008f6543";
  const CONSENT_KEY = "portfolio-analytics-consent";

  if (COLLECT_URL.includes("YOUR-SUBDOMAIN")) return;

  const doNotTrack = navigator.doNotTrack === "1" ||
    navigator.globalPrivacyControl === true;

  function getConsent() {
    try {
      return localStorage.getItem(CONSENT_KEY);
    } catch {
      return null;
    }
  }

  function setConsent(value) {
    try {
      localStorage.setItem(CONSENT_KEY, value);
    } catch {
      // If the preference cannot be stored, do not enable analytics.
    }
    window.location.reload();
  }

  function showConsentBanner() {
    if (document.getElementById("analytics-consent-banner")) return;

    const style = document.createElement("style");
    style.textContent = [
      ".analytics-consent{position:fixed;z-index:1000;left:20px;right:20px;bottom:20px;max-width:760px;margin:auto;padding:20px 22px;border:1px solid var(--line,#d5dce4);border-radius:16px;background:var(--surface,#fff);color:var(--text,#192638);box-shadow:0 18px 60px rgba(0,0,0,.18);font:13px/1.6 Inter,system-ui,sans-serif}",
      ".analytics-consent h2{margin:0 0 7px;font-size:16px;color:inherit}",
      ".analytics-consent p{margin:0;color:var(--muted,#536276)}",
      ".analytics-consent-actions{display:flex;flex-wrap:wrap;gap:9px;margin-top:14px}",
      ".analytics-consent button{border:1px solid var(--line,#d5dce4);border-radius:9px;padding:9px 13px;background:transparent;color:inherit;font:inherit;font-weight:700;cursor:pointer}",
      ".analytics-consent button.primary{background:var(--accent,#176f9f);border-color:var(--accent,#176f9f);color:#fff}",
      ".analytics-consent a{color:var(--accent,#176f9f)}",
      "@media(max-width:600px){.analytics-consent{left:10px;right:10px;bottom:10px;padding:16px}}"
    ].join("");
    document.head.appendChild(style);

    const banner = document.createElement("aside");
    banner.id = "analytics-consent-banner";
    banner.className = "analytics-consent";
    banner.setAttribute("role", "dialog");
    banner.setAttribute("aria-labelledby", "analytics-consent-title");
    banner.innerHTML =
      '<h2 id="analytics-consent-title">Website analytics</h2>' +
      '<p>This site can collect page views, viewed sections, link clicks, referral source, and approximate location (country, region and city) plus network operator. Raw IP addresses and persistent visitor IDs are not stored. Events are deleted after 180 days. Read the <a href="/sa/privacy.html">privacy notice</a>.</p>' +
      '<div class="analytics-consent-actions">' +
      '<button class="primary" type="button" data-consent="accept">Accept analytics</button>' +
      '<button type="button" data-consent="decline">Decline</button>' +
      '</div>';
    banner.addEventListener("click", event => {
      const button = event.target.closest("button[data-consent]");
      if (button) setConsent(button.dataset.consent === "accept" ? "yes" : "no");
    });
    document.body.appendChild(banner);
  }

  function loadCloudflareBeacon() {
    if (document.querySelector("script[data-portfolio-beacon]")) return;
    const script = document.createElement("script");
    script.type = "module";
    script.src = "https://static.cloudflareinsights.com/beacon.min.js";
    script.setAttribute("data-cf-beacon", JSON.stringify({ token: BEACON_TOKEN }));
    script.setAttribute("data-portfolio-beacon", "true");
    document.body.appendChild(script);
  }

  function sendEvent(eventType, extra = {}) {
    if (getConsent() !== "yes" || doNotTrack) return;

    const referrerHost = (() => {
      try {
        return document.referrer ? new URL(document.referrer).hostname : null;
      } catch {
        return null;
      }
    })();
    const params = new URLSearchParams(window.location.search);
    const payload = {
      eventType,
      pagePath: window.location.pathname,
      pageTitle: document.title,
      referrerHost,
      utmSource: params.get("utm_source"),
      utmMedium: params.get("utm_medium"),
      utmCampaign: params.get("utm_campaign"),
      ...extra
    };
    const body = JSON.stringify(payload);

    try {
      const queued = navigator.sendBeacon
        ? navigator.sendBeacon(COLLECT_URL, new Blob([body], { type: "text/plain;charset=UTF-8" }))
        : false;
      if (!queued) {
        fetch(COLLECT_URL, {
          method: "POST",
          mode: "cors",
          credentials: "omit",
          keepalive: true,
          headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body
        }).catch(() => {});
      }
    } catch {
      // Analytics must never interrupt the portfolio experience.
    }
  }

  function startTracking() {
    if (doNotTrack || getConsent() !== "yes") return;
    loadCloudflareBeacon();

    sendEvent("page_view");

    if ("IntersectionObserver" in window) {
      const seen = new Set();
      const observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const section = entry.target;
          if (seen.has(section.id)) continue;
          seen.add(section.id);
          sendEvent("section_view", {
            sectionId: section.id,
            sectionTitle: (section.querySelector("h2")?.textContent || section.id).trim()
          });
          observer.unobserve(section);
        }
      }, { threshold: 0.45 });

      document.querySelectorAll("main section[id]").forEach(section => observer.observe(section));
    }

    document.addEventListener("click", event => {
      const target = event.target instanceof Element ? event.target : event.target.parentElement;
      const link = target && target.closest("a[href]");
      if (!link) return;

      const href = link.getAttribute("href") || "";
      let url;
      try {
        url = new URL(href, window.location.href);
      } catch {
        return;
      }

      let linkKind = "external";
      let linkHost = url.hostname || null;
      let linkPath = url.pathname || null;

      if (url.protocol === "mailto:") {
        linkKind = "email";
        linkHost = "mailto";
        linkPath = null; // Never collect the email address from a mailto URL.
      } else if (url.protocol === "tel:") {
        linkKind = "phone";
        linkHost = "tel";
        linkPath = null;
      } else if (/\.(pdf|docx?|xlsx?|pptx?|zip)$/i.test(url.pathname) || link.hasAttribute("download")) {
        linkKind = "file";
      } else if (url.origin === window.location.origin) {
        linkKind = "internal";
      }

      const label = (link.getAttribute("aria-label") || link.textContent || "Unlabelled link")
        .replace(/\s+/g, " ").trim().slice(0, 120);

      sendEvent("link_click", {
        linkKind,
        linkHost,
        linkPath,
        linkLabel: label,
        sectionId: url.hash ? url.hash.slice(1, 100) : null
      });
    }, true);
  }

  const settings = document.getElementById("analytics-settings");
  if (settings) {
    settings.addEventListener("click", event => {
      event.preventDefault();
      try {
        localStorage.removeItem(CONSENT_KEY);
      } catch {}
      window.location.reload();
    });
  }

  if (doNotTrack) return;
  const consent = getConsent();
  if (consent === "yes") {
    startTracking();
  } else if (consent === "no") {
    return;
  } else {
    showConsentBanner();
  }
})();
