import { BetaAnalyticsDataClient } from "@google-analytics/data";

const propertyId = process.env.GA4_PROPERTY_ID!;

function getClient() {
  const rawJson = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  if (rawJson) {
    let credentials: Record<string, any>;
    try {
      credentials = JSON.parse(rawJson);
    } catch {
      // Repair literal newlines inside JSON string values (common when copy-pasting)
      const repaired = rawJson.replace(/"(?:[^"\\]|\\.)*"/g, m =>
        m.replace(/\r?\n/g, "\\n")
      );
      try {
        credentials = JSON.parse(repaired);
      } catch (e2: any) {
        throw new Error(
          `GOOGLE_APPLICATION_CREDENTIALS_JSON inválido: ${(e2 as Error).message}. ` +
          `Cole o JSON inteiro em uma única linha (use "Minify" em um editor JSON).`
        );
      }
    }
    return new BetaAnalyticsDataClient({ credentials });
  }
  const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (keyFile) {
    return new BetaAnalyticsDataClient({ keyFilename: keyFile });
  }
  throw new Error(
    "Defina GOOGLE_APPLICATION_CREDENTIALS_JSON (Vercel) ou GOOGLE_APPLICATION_CREDENTIALS (local)."
  );
}

type CR = { startDate: string; endDate: string };

function dateRange(days: number, cr?: CR): CR {
  if (cr) return cr;
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const fmt = (d: Date) => d.toISOString().split("T")[0];
  return { startDate: fmt(start), endDate: fmt(end) };
}

type Filter = any;

function campaignFilter(campaign?: string): Filter | undefined {
  if (!campaign) return undefined;
  return {
    filter: {
      fieldName: "sessionCampaignName",
      stringFilter: { value: campaign, matchType: "EXACT" },
    },
  };
}

function mergeFilters(...filters: (Filter | undefined)[]): Filter | undefined {
  const list = filters.filter(Boolean);
  if (list.length === 0) return undefined;
  if (list.length === 1) return list[0];
  return { andGroup: { expressions: list } };
}

function prevDateRange(days: number, cr?: CR): CR {
  const fmtUTC = (ms: number) => new Date(ms).toISOString().split("T")[0];
  if (cr) {
    // Parse as UTC to avoid timezone shifts
    const startMs = Date.parse(cr.startDate + "T00:00:00Z");
    const endMs   = Date.parse(cr.endDate   + "T00:00:00Z");
    const dur     = endMs - startMs;
    const peMs    = startMs - 86400000;          // day before range start
    const psMs    = peMs - dur;
    return { startDate: fmtUTC(psMs), endDate: fmtUTC(peMs) };
  }
  const nowMs   = Date.now();
  const endMs   = nowMs  - days * 86400000;
  const startMs = endMs  - days * 86400000;
  return { startDate: fmtUTC(startMs), endDate: fmtUTC(endMs) };
}

// ── KPI overview ──────────────────────────────────────────────────────────
export async function getKPIs(days: number, cr?: CR, campaign?: string) {
  const ga = getClient();
  const range = dateRange(days, cr);
  const prev  = prevDateRange(days, cr);

  const [res] = await ga.runReport({
    property: `properties/${propertyId}`,
    dateRanges: [range, prev],
    metrics: [
      { name: "totalUsers"            },
      { name: "sessions"              },
      { name: "newUsers"              },
      { name: "engagementRate"        },
      { name: "averageSessionDuration"},
    ],
    dimensionFilter: campaignFilter(campaign),
  });

  const cur = res.rows?.[0]?.metricValues ?? [];
  const prv = res.rows?.[1]?.metricValues ?? [];

  const delta = (c: any, p: any) => {
    const cv = parseFloat(c?.value ?? "0");
    const pv = parseFloat(p?.value ?? "1");
    return pv === 0 ? 0 : ((cv - pv) / pv) * 100;
  };

  return {
    users:              { value: parseInt(cur[0]?.value ?? "0"), delta: delta(cur[0], prv[0]) },
    sessions:           { value: parseInt(cur[1]?.value ?? "0"), delta: delta(cur[1], prv[1]) },
    newUsers:           { value: parseInt(cur[2]?.value ?? "0"), delta: delta(cur[2], prv[2]) },
    engagementRate:     { value: parseFloat(cur[3]?.value ?? "0") * 100, delta: delta(cur[3], prv[3]) },
    avgSessionDuration: { value: parseFloat(cur[4]?.value ?? "0"), delta: delta(cur[4], prv[4]) },
  };
}

// ── Timeline (daily users) ────────────────────────────────────────────────
export async function getTimeline(days: number, cr?: CR, campaign?: string) {
  const ga       = getClient();
  const curRange = dateRange(days, cr);
  const prvRange = prevDateRange(days, cr);

  // Two parallel calls so dates from each period never mix in the same result set
  const [[curRes], [prvRes]] = await Promise.all([
    ga.runReport({
      property:   `properties/${propertyId}`,
      dateRanges: [curRange],
      dimensions: [{ name: "date" }],
      metrics:    [{ name: "totalUsers" }],
      dimensionFilter: campaignFilter(campaign),
      orderBys:   [{ dimension: { dimensionName: "date" }, desc: false }],
    }),
    ga.runReport({
      property:   `properties/${propertyId}`,
      dateRanges: [prvRange],
      dimensions: [{ name: "date" }],
      metrics:    [{ name: "totalUsers" }],
      dimensionFilter: campaignFilter(campaign),
      orderBys:   [{ dimension: { dimensionName: "date" }, desc: false }],
    }),
  ]);

  const labels:   string[] = [];
  const current:  number[] = [];
  const previous: number[] = [];

  curRes.rows?.forEach((row) => {
    const date = row.dimensionValues?.[0]?.value ?? "";
    labels.push(`${date.slice(6,8)}/${date.slice(4,6)}`);
    current.push(parseInt(row.metricValues?.[0]?.value ?? "0"));
  });

  prvRes.rows?.forEach((row) => {
    previous.push(parseInt(row.metricValues?.[0]?.value ?? "0"));
  });

  // Align lengths (previous period may have fewer days)
  while (previous.length < current.length) previous.push(0);

  return { labels, current, previous: previous.slice(0, current.length) };
}

// ── Product breakdown (replaces funnel) ──────────────────────────────────
export async function getProductBreakdown(days: number, cr?: CR, campaign?: string) {
  const ga = getClient();
  const [res] = await ga.runReport({
    property: `properties/${propertyId}`,
    dateRanges: [dateRange(days, cr)],
    dimensions: [{ name: "pagePath" }],
    metrics:    [{ name: "sessions" }, { name: "totalUsers" }],
    dimensionFilter: mergeFilters(
      {
        filter: {
          fieldName: "pagePath",
          stringFilter: { value: "/consorcio/", matchType: "CONTAINS" },
        },
      },
      campaignFilter(campaign)
    ),
    orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
    limit: 20,
  });

  const products: Record<string, { sessions: number; users: number }> = {
    Celular: { sessions: 0, users: 0 },
    Auto:    { sessions: 0, users: 0 },
    Imóvel:  { sessions: 0, users: 0 },
    Outros:  { sessions: 0, users: 0 },
  };

  res.rows?.forEach((row) => {
    const path     = (row.dimensionValues?.[0]?.value ?? "").toLowerCase();
    const sessions = parseInt(row.metricValues?.[0]?.value ?? "0");
    const users    = parseInt(row.metricValues?.[1]?.value ?? "0");
    let key: keyof typeof products = "Outros";
    if (path.includes("celular") || path.includes("smartphone"))                             key = "Celular";
    else if (path.includes("auto") || path.includes("carro") || path.includes("veiculo"))    key = "Auto";
    else if (path.includes("imovel") || path.includes("imóvel") || path.includes("casa"))    key = "Imóvel";
    products[key].sessions += sessions;
    products[key].users    += users;
  });

  const total = Object.values(products).reduce((s, p) => s + p.sessions, 0) || 1;

  return Object.entries(products)
    .filter(([, p]) => p.sessions > 0)
    .sort(([, a], [, b]) => b.sessions - a.sessions)
    .map(([label, { sessions, users }]) => ({
      label,
      sessions,
      users,
      pct: parseFloat(((sessions / total) * 100).toFixed(1)),
    }));
}

// ── Channels ──────────────────────────────────────────────────────────────
export async function getChannels(days: number, cr?: CR, campaign?: string) {
  const ga = getClient();
  const [res] = await ga.runReport({
    property: `properties/${propertyId}`,
    dateRanges: [dateRange(days, cr)],
    dimensions: [{ name: "sessionDefaultChannelGroup" }],
    metrics:    [{ name: "totalUsers" }, { name: "sessions" }],
    dimensionFilter: campaignFilter(campaign),
    orderBys:   [{ metric: { metricName: "totalUsers" }, desc: true }],
    limit: 8,
  });

  const channelColors: Record<string, string> = {
    "Paid Social":    "#FDBA45",
    "Paid Search":    "#FF9E2C",
    "Direct":         "#2ECC71",
    "Organic Search": "#4A90D9",
    "Organic Social": "#9B59B6",
    "Referral":       "#555",
    "Unassigned":     "#3A3A3A",
  };

  const total = res.rows?.reduce((s, r) => s + parseInt(r.metricValues?.[0]?.value ?? "0"), 0) ?? 1;
  const labels: string[] = [];
  const values: number[] = [];
  const users:  number[] = [];
  const colors: string[] = [];

  res.rows?.forEach((row) => {
    const ch = row.dimensionValues?.[0]?.value ?? "Outro";
    const u  = parseInt(row.metricValues?.[0]?.value ?? "0");
    labels.push(ch);
    values.push(parseFloat(((u / total) * 100).toFixed(1)));
    users.push(u);
    colors.push(channelColors[ch] ?? "#2A2A2A");
  });

  return { labels, values, users, colors };
}

// ── Devices ───────────────────────────────────────────────────────────────
export async function getDevices(days: number, cr?: CR, campaign?: string) {
  const ga = getClient();
  const [res] = await ga.runReport({
    property: `properties/${propertyId}`,
    dateRanges: [dateRange(days, cr)],
    dimensions: [{ name: "deviceCategory" }],
    metrics:    [{ name: "totalUsers" }],
    dimensionFilter: campaignFilter(campaign),
    orderBys:   [{ metric: { metricName: "totalUsers" }, desc: true }],
  });

  const total = res.rows?.reduce((s, r) => s + parseInt(r.metricValues?.[0]?.value ?? "0"), 0) ?? 1;
  const labels: string[] = [];
  const values: number[] = [];
  const users:  number[] = [];

  res.rows?.forEach((row) => {
    const dev   = row.dimensionValues?.[0]?.value ?? "";
    const label = dev.charAt(0).toUpperCase() + dev.slice(1);
    const u     = parseInt(row.metricValues?.[0]?.value ?? "0");
    labels.push(label);
    values.push(parseFloat(((u / total) * 100).toFixed(1)));
    users.push(u);
  });

  return { labels, values, users };
}

// ── Pages ─────────────────────────────────────────────────────────────────
export async function getPages(days: number, cr?: CR, campaign?: string) {
  const ga = getClient();
  const [res] = await ga.runReport({
    property: `properties/${propertyId}`,
    dateRanges: [dateRange(days, cr)],
    dimensions: [{ name: "pagePath" }],
    metrics:    [
      { name: "totalUsers"             },
      { name: "sessions"               },
      { name: "engagementRate"         },
      { name: "averageSessionDuration" },
    ],
    dimensionFilter: campaignFilter(campaign),
    orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }],
    limit: 8,
  });

  const fmtTime = (s: number) =>
    s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${Math.round(s)}s`;

  return res.rows?.map((row) => ({
    path:       row.dimensionValues?.[0]?.value ?? "/",
    users:      parseInt(row.metricValues?.[0]?.value ?? "0"),
    sessions:   parseInt(row.metricValues?.[1]?.value ?? "0"),
    engagement: (parseFloat(row.metricValues?.[2]?.value ?? "0") * 100).toFixed(1) + "%",
    avgTime:    fmtTime(parseFloat(row.metricValues?.[3]?.value ?? "0")),
  })) ?? [];
}

// ── Cities ────────────────────────────────────────────────────────────────
export async function getCities(days: number, cr?: CR, campaign?: string) {
  const ga = getClient();
  const [res] = await ga.runReport({
    property: `properties/${propertyId}`,
    dateRanges: [dateRange(days, cr)],
    dimensions: [{ name: "city" }],
    metrics:    [{ name: "totalUsers" }],
    dimensionFilter: mergeFilters(
      {
        notExpression: {
          filter: {
            fieldName: "city",
            stringFilter: { value: "(not set)" },
          },
        },
      },
      campaignFilter(campaign)
    ),
    orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }],
    limit: 5,
  });

  return res.rows?.map((row) => ({
    name:  row.dimensionValues?.[0]?.value ?? "—",
    users: parseInt(row.metricValues?.[0]?.value ?? "0"),
  })) ?? [];
}

// ── Campaigns (for the campaign filter dropdown) ─────────────────────────
export async function getCampaigns(days: number, cr?: CR) {
  const ga = getClient();
  const [res] = await ga.runReport({
    property: `properties/${propertyId}`,
    dateRanges: [dateRange(days, cr)],
    dimensions: [{ name: "sessionCampaignName" }],
    metrics:    [{ name: "totalUsers" }],
    dimensionFilter: {
      notExpression: {
        filter: {
          fieldName: "sessionCampaignName",
          stringFilter: { value: "(not set)" },
        },
      },
    },
    orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }],
    limit: 25,
  });

  return res.rows?.map((row) => ({
    name:  row.dimensionValues?.[0]?.value ?? "",
    users: parseInt(row.metricValues?.[0]?.value ?? "0"),
  })) ?? [];
}

// ── Events ────────────────────────────────────────────────────────────────
const ALLOWED_EVENTS = ["page_view", "scroll", "start_simulation", "complete_simulation", "purchase"];

// scroll % breakdown uses GA4's built-in "percentScrolled" dimension, auto-populated
// by Enhanced Measurement (not a registered custom dimension) — degrade gracefully
// if it's unavailable for any reason
async function getScrollDetail(days: number, cr?: CR, campaign?: string) {
  try {
    const ga = getClient();
    const [res] = await ga.runReport({
      property: `properties/${propertyId}`,
      dateRanges: [dateRange(days, cr)],
      dimensions: [{ name: "percentScrolled" }],
      metrics:    [{ name: "eventCount" }, { name: "totalUsers" }],
      dimensionFilter: mergeFilters(
        { filter: { fieldName: "eventName", stringFilter: { value: "scroll", matchType: "EXACT" } } },
        campaignFilter(campaign)
      ),
      orderBys: [{ dimension: { dimensionName: "percentScrolled" }, desc: false }],
      limit: 10,
    });

    return res.rows?.map((row) => ({
      pct:   row.dimensionValues?.[0]?.value ?? "",
      count: parseInt(row.metricValues?.[0]?.value ?? "0"),
      users: parseInt(row.metricValues?.[1]?.value ?? "0"),
    })).filter(r => r.pct) ?? [];
  } catch (err: any) {
    console.error("[GA4] scroll % detail unavailable:", err?.message ?? err);
    return [];
  }
}

export async function getEvents(days: number, cr?: CR, campaign?: string) {
  const ga = getClient();
  const [res] = await ga.runReport({
    property: `properties/${propertyId}`,
    dateRanges: [dateRange(days, cr)],
    dimensions: [{ name: "eventName"  }],
    metrics:    [{ name: "eventCount" }, { name: "totalUsers" }],
    dimensionFilter: mergeFilters(
      { filter: { fieldName: "eventName", inListFilter: { values: ALLOWED_EVENTS } } },
      campaignFilter(campaign)
    ),
    orderBys:   [{ metric: { metricName: "eventCount" }, desc: true }],
    limit: ALLOWED_EVENTS.length,
  });

  const byName = new Map(
    (res.rows ?? []).map((row) => [
      row.dimensionValues?.[0]?.value ?? "",
      {
        count: parseInt(row.metricValues?.[0]?.value ?? "0"),
        users: parseInt(row.metricValues?.[1]?.value ?? "0"),
      },
    ])
  );

  const scrollDetail = await getScrollDetail(days, cr, campaign);

  return ALLOWED_EVENTS.map((name) => ({
    name,
    count:  byName.get(name)?.count ?? 0,
    users:  byName.get(name)?.users ?? 0,
    ...(name === "scroll" && scrollDetail.length > 0 ? { detail: scrollDetail } : {}),
  }));
}

// ── Full overview (all in parallel) ──────────────────────────────────────
export async function getOverview(days: number, cr?: CR, campaign?: string) {
  // Parse ISO date strings as UTC to avoid local-timezone off-by-one
  const fmtISO = (iso: string) => {
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  };
  const range = dateRange(days, cr);
  const startDisplay = fmtISO(range.startDate);
  const endDisplay   = fmtISO(range.endDate);

  const [kpis, timeline, products, channels, devices, pages, cities, events, campaigns] =
    await Promise.all([
      getKPIs(days, cr, campaign),
      getTimeline(days, cr, campaign),
      getProductBreakdown(days, cr, campaign),
      getChannels(days, cr, campaign),
      getDevices(days, cr, campaign),
      getPages(days, cr, campaign),
      getCities(days, cr, campaign),
      getEvents(days, cr, campaign),
      getCampaigns(days, cr), // unfiltered — always lists all campaigns for the dropdown
    ]);

  // Calculate paid traffic from channels data
  const paidLabels = ["Paid Social", "Paid Search"];
  const paidUsers  = channels.labels.reduce(
    (sum, label, i) => (paidLabels.includes(label) ? sum + channels.users[i] : sum), 0
  );
  const totalChUsers = channels.users.reduce((s, u) => s + u, 0) || 1;
  const paidTraffic  = {
    value: parseFloat(((paidUsers / totalChUsers) * 100).toFixed(1)),
    users: paidUsers,
    delta: 0,
  };

  return {
    period: {
      start:  startDisplay,
      end:    endDisplay,
      ga4Url: `https://analytics.google.com/analytics/web/#/p${propertyId}/`,
    },
    kpis: { ...kpis, paidTraffic },
    timeline,
    products,
    channels,
    devices,
    pages,
    cities,
    events,
    campaigns,
  };
}
