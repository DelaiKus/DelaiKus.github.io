# Portfolio Analytics

A privacy-conscious, first-party analytics collector for the GitHub Pages portfolio.

## What it records

- Page views, section views and link clicks.
- Referrer hostname and UTM source / medium / campaign.
- Link category (internal, external, email, phone, file), host, path and visible label.
- Country, region, region code, city, timezone, ASN and ASN organization from Cloudflare request metadata.
- Event timestamps.

It does NOT store raw IP addresses, full referrer URLs, query strings, email addresses from mailto links, cookies, browser fingerprints, or a persistent visitor ID. Do Not Track and Global Privacy Control are respected by the browser collector. Events are retained for 180 days and then automatically deleted by a daily Cron Trigger.

Because no visitor identifier is stored, the dashboard reports aggregate activity. It cannot reconstruct an individual visitor's click journey or identify a person or their employer. ASN organization means the network operator, not necessarily the visitor's employer.

## Prerequisites

- A Cloudflare account with Workers and D1 enabled.
- Node.js 22+ and npm.
- Wrangler CLI (run through npx wrangler).

## Deploy

From this directory:

1. Authenticate Wrangler:

   npx wrangler login

2. Create the D1 database:

   npx wrangler d1 create portfolio-analytics

3. Copy the returned database UUID into wrangler.toml, replacing REPLACE_WITH_D1_DATABASE_ID.

4. Apply the schema:

   npx wrangler d1 execute portfolio-analytics --remote --file=./schema.sql

5. Create a strong dashboard password:

   openssl rand -hex 32

   Copy the generated value, then run:

   npx wrangler secret put ADMIN_TOKEN

   Paste the value when Wrangler asks. Do not commit this secret or send it in chat.

6. Deploy:

   npx wrangler deploy

Wrangler prints a URL similar to https://portfolio-analytics.<your-workers-subdomain>.workers.dev. Keep this URL; the website collector and dashboard need it.

## Connect the portfolio

After deployment, set the Worker URL in both:
- ../sa/analytics.js as the collector endpoint, ending in /collect.
- ../sa/analytics-dashboard.html as the API base, without a trailing slash.

Then add the collector script to ../sa/index.html and publish the privacy notice / consent controls. These website changes are intentionally left inactive until the Worker URL is known.

## Dashboard

Open https://delaikus.github.io/sa/analytics-dashboard.html, enter the ADMIN_TOKEN secret, and choose a 7-, 30-, or 90-day range. The token is held only in page memory and is not saved to localStorage.

## Free-tier note

The Cloudflare Workers Free plan currently includes 100,000 Worker requests per day. D1 Free currently includes 5 million rows read per day, 100,000 rows written per day, and 5 GB of total storage. Check current usage in Cloudflare; free-tier limits can change.

## Privacy / legal note

The collector intentionally minimizes data and stores no raw IP or stable visitor identifier. However, approximate location and network metadata are derived from connection metadata and may still constitute personal data in context. Before enabling collection, publish an appropriate privacy notice and confirm the applicable legal basis and transparency requirements for your audience.
