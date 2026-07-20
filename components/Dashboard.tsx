"use client";

import { useEffect, useRef, useState, useCallback } from "react";

/* ── Types ───────────────────────────────────────────────────────────────── */
interface KPI    { value: number; delta: number; }
interface PaidKPI { value: number; users: number; delta: number; }

interface DashboardData {
  period:   { start: string; end: string; ga4Url: string };
  kpis:     {
    users:              KPI;
    sessions:           KPI;
    newUsers:           KPI;
    engagementRate:     KPI;
    avgSessionDuration: KPI;
    paidTraffic:        PaidKPI;
  };
  timeline: { labels: string[]; current: number[]; previous: number[] };
  products: { label: string; sessions: number; users: number; pct: number }[];
  channels: { labels: string[]; values: number[]; users: number[]; colors: string[] };
  devices:  { labels: string[]; values: number[]; users: number[] };
  pages:    { path: string; users: number; sessions: number; engagement: string; avgTime: string }[];
  cities:   { name: string; users: number }[];
  events:   { name: string; count: number; users: number; detail?: { pct: string; count: number; users: number }[] }[];
  campaigns: { name: string; users: number }[];
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */
const fmtN = (n: number) =>
  n >= 1e6 ? (n/1e6).toFixed(1)+"M" : n >= 1000 ? (n/1000).toFixed(1)+"k" : n.toLocaleString("pt-BR");
const fmtD   = (d: number) => (d >= 0 ? "↑ " : "↓ ") + Math.abs(d).toFixed(1) + "%";
const dColor = (d: number) => d >= 0 ? "#2ECC71" : "#FF5D5D";
const fmtDur = (s: number) =>
  s >= 3600 ? `${Math.floor(s/3600)}h ${Math.floor((s%3600)/60)}m`
  : s >= 60  ? `${Math.floor(s/60)}m ${Math.round(s%60)}s`
  : `${Math.round(s)}s`;
const isoDate = (d: Date) => d.toISOString().split("T")[0];

function aggregateTimeline(
  labels: string[], current: number[], previous: number[],
  g: "daily"|"weekly"|"monthly"
) {
  if (g === "daily") return { labels, current, previous };
  const size = g === "weekly" ? 7 : 30;
  const al: string[] = [], ac: number[] = [], ap: number[] = [];
  for (let i = 0; i < current.length; i += size) {
    al.push(labels[i] ?? labels[labels.length - 1]);
    ac.push(current.slice(i, i+size).reduce((s,v) => s+v, 0));
    ap.push(previous.slice(i, i+size).reduce((s,v) => s+v, 0));
  }
  return { labels: al, current: ac, previous: ap };
}

function exportCSV(data: DashboardData, days: number, campaign?: string) {
  const rows: string[][] = [
    ["Klubi - Dashboard GA4"],
    [`Período: ${data.period.start} — ${data.period.end}`, `Janela: ${days} dias`],
    [`Campanha: ${campaign || "Todas"}`],
    [],
    ["INDICADORES PRINCIPAIS"],
    ["Métrica","Valor"],
    ["Usuários Totais",         String(data.kpis.users.value)],
    ["Sessões",                 String(data.kpis.sessions.value)],
    ["Novos Usuários",          String(data.kpis.newUsers.value)],
    ["Taxa de Engajamento (%)", data.kpis.engagementRate.value.toFixed(1)],
    ["Tempo Médio de Sessão",   fmtDur(data.kpis.avgSessionDuration.value)],
    ["Tráfego Pago (%)",        String(data.kpis.paidTraffic.value)],
    [],
    ["CANAIS"],
    ["Canal","% Tráfego","Usuários"],
    ...data.channels.labels.map((l, i) => [l, String(data.channels.values[i]), String(data.channels.users[i])]),
    [],
    ["MIX DE PRODUTOS"],
    ["Produto","Sessões","Usuários","% Total"],
    ...data.products.map(p => [p.label, String(p.sessions), String(p.users), String(p.pct)]),
    [],
    ["TOP PÁGINAS"],
    ["Página","Usuários","Sessões","Engajamento","Tempo Médio"],
    ...data.pages.map(p => [p.path, String(p.users), String(p.sessions), p.engagement, p.avgTime]),
  ];
  const csv = "﻿" + rows.map(r => r.map(v => `"${v.replace(/"/g,'""')}"`).join(",")).join("\r\n");
  const blob = new Blob([csv], { type:"text/csv;charset=utf-8;" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href = url; a.download = `klubi-ga4-${days}d.csv`; a.click();
  URL.revokeObjectURL(url);
}

/* ── Mock ────────────────────────────────────────────────────────────────── */
function getMock(days: number): DashboardData {
  const today = new Date();
  const labels = Array.from({ length: days }, (_, i) => {
    const d = new Date(today); d.setDate(d.getDate() - (days - 1 - i));
    return d.toLocaleDateString("pt-BR", { day:"2-digit", month:"2-digit" });
  });
  return {
    period: {
      start:  new Date(today.getTime()-days*86400000).toLocaleDateString("pt-BR"),
      end:    today.toLocaleDateString("pt-BR"),
      ga4Url: "https://analytics.google.com/analytics/web/",
    },
    kpis: {
      users:              { value:56238,  delta:12.4  },
      sessions:           { value:72495,  delta:9.7   },
      newUsers:           { value:38122,  delta:5.8   },
      engagementRate:     { value:67.3,   delta:6.2   },
      avgSessionDuration: { value:142,    delta:-4.1  },
      paidTraffic:        { value:82.0,   users:46323, delta:0 },
    },
    timeline: {
      labels,
      current:  labels.map(() => Math.floor(Math.random()*1600+1200)),
      previous: labels.map(() => Math.floor(Math.random()*1200+900)),
    },
    products: [
      { label:"Celular", sessions:284000, users:250000, pct:61.8 },
      { label:"Auto",    sessions:120000, users:106000, pct:26.1 },
      { label:"Imóvel",  sessions:58000,  users:51000,  pct:12.6 },
      { label:"Outros",  sessions:8000,   users:7000,   pct:1.7  },
    ],
    channels: {
      labels: ["Paid Social","Paid Search","Direct","Organic Search","Referral","Unassigned"],
      values: [62.0, 20.2, 10.0, 1.2, 1.2, 5.4],
      users:  [353000, 115000, 57000, 7000, 7000, 31000],
      colors: ["#FDBA45","#FF9E2C","#2ECC71","#4A90D9","#9B59B6","#3A3A3A"],
    },
    devices: {
      labels: ["Mobile","Desktop","Tablet"],
      values: [96.4, 3.2, 0.4],
      users:  [580000, 19200, 2400],
    },
    pages: [
      { path:"/consorcio/celular", users:284000, sessions:320000, engagement:"26.4%", avgTime:"27s" },
      { path:"/consorcio/auto",    users:120000, sessions:138000, engagement:"22.7%", avgTime:"21s" },
      { path:"/consorcio/imovel",  users:58000,  sessions:68000,  engagement:"20.9%", avgTime:"30s" },
      { path:"/",                  users:38000,  sessions:45000,  engagement:"18.2%", avgTime:"15s" },
    ],
    cities: [
      { name:"São Paulo",      users:65000 },
      { name:"Rio de Janeiro", users:30000 },
      { name:"Belo Horizonte", users:15000 },
      { name:"Fortaleza",      users:14000 },
      { name:"Salvador",       users:12000 },
    ],
    events: [
      { name:"page_view",           count:177174, users:125470 },
      { name:"scroll",              count:6334,   users:5512,
        detail:[
          { pct:"25", count:3400, users:3100 },
          { pct:"50", count:1800, users:1650 },
          { pct:"75", count:820,  users:760  },
          { pct:"90", count:314,  users:290  },
        ] },
      { name:"start_simulation",    count:2140,   users:1980  },
      { name:"complete_simulation", count:860,    users:810   },
      { name:"purchase",            count:214,    users:210   },
    ],
    campaigns: [
      { name:"(not set)",           users:31000 },
      { name:"black-friday-2026",   users:18500 },
      { name:"institucional-brand", users:9200  },
      { name:"remarketing-geral",   users:5400  },
    ],
  };
}

/* ── SVG Icons ───────────────────────────────────────────────────────────── */
const Icon = {
  grid:    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>,
  help:    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
  chevR:   <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6"/></svg>,
  cal:     <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>,
  download:<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>,
  refresh: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#484848" strokeWidth="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>,
  x:       <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>,
  // KPI icons
  usrs:    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FDBA45" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>,
  activ:   <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FDBA45" strokeWidth="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>,
  uplus:   <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FDBA45" strokeWidth="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>,
  zap:     <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FDBA45" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>,
  clock:   <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FDBA45" strokeWidth="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
  paid:    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FDBA45" strokeWidth="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>,
  mobile:  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FF9E2C" strokeWidth="2"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>,
};

/* ── Tooltip ─────────────────────────────────────────────────────────────── */
function Tip({ text, children }: { text: string; children: React.ReactNode }) {
  const [show, setShow] = useState(false);
  return (
    <span
      style={{ position:"relative", display:"inline-flex", alignItems:"center", cursor:"help" }}
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}
    >
      {children}
      {show && (
        <span style={{
          position:"absolute", top:"calc(100% + 7px)", left:"50%", transform:"translateX(-50%)",
          background:"#1C1C1C", border:"1px solid rgba(255,255,255,0.1)", borderRadius:9,
          padding:"7px 11px", fontSize:11, color:"#999", lineHeight:1.45,
          whiteSpace:"normal", maxWidth:190, textAlign:"center",
          boxShadow:"0 10px 30px rgba(0,0,0,0.55)", zIndex:400, pointerEvents:"none",
        }}>
          <span style={{ position:"absolute", bottom:"100%", left:"50%", transform:"translateX(-50%)", width:0, height:0, borderLeft:"5px solid transparent", borderRight:"5px solid transparent", borderBottom:"5px solid rgba(255,255,255,0.1)" }}/>
          {text}
        </span>
      )}
    </span>
  );
}

/* ── ProgressRing ────────────────────────────────────────────────────────── */
function ProgressRing({ value, max, color, size = 44, stroke = 4 }: { value: number; max: number; color: string; size?: number; stroke?: number }) {
  const r   = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const pct  = Math.min(value / max, 1);
  return (
    <svg width={size} height={size} style={{ transform:"rotate(-90deg)", flexShrink:0 }}>
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth={stroke}/>
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={stroke}
        strokeDasharray={circ} strokeDashoffset={circ * (1 - pct)}
        strokeLinecap="round" style={{ transition:"stroke-dashoffset 0.8s ease" }}
      />
    </svg>
  );
}

/* ── Main Component ──────────────────────────────────────────────────────── */
export default function Dashboard() {
  const [data, setData]           = useState<DashboardData | null>(null);
  const [spinning, setSpinning]   = useState(false);
  const [granularity, setGranularity] = useState<"daily"|"weekly"|"monthly">("daily");
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [customStart, setCustomStart] = useState("");
  const [customEnd,   setCustomEnd]   = useState("");
  const [apiError, setApiError]       = useState<string | null>(null);

  // Single source of truth for what to fetch — changing this object triggers the load
  type FP = { days: number; start: string; end: string; campaign: string };
  const [fp, setFp] = useState<FP>({ days: 30, start: "", end: "", campaign: "" });

  // Derived helpers for UI
  const days        = fp.days;
  const appliedRange = fp.start && fp.end ? { start: fp.start, end: fp.end } : null;

  const timelineRef   = useRef<HTMLDivElement>(null);
  const productRef    = useRef<HTMLDivElement>(null);
  const channelsRef   = useRef<HTMLDivElement>(null);
  const citiesRef     = useRef<HTMLDivElement>(null);
  const datePickerRef = useRef<HTMLDivElement>(null);
  const charts        = useRef<{[k:string]: any}>({});

  // ── Load data — fp is in deps so the closure is never stale ─────────────
  useEffect(() => {
    const { days: d, start, end, campaign } = fp;
    let url = start && end
      ? `/api/ga4/overview?days=${d}&startDate=${start}&endDate=${end}`
      : `/api/ga4/overview?days=${d}`;
    if (campaign) url += `&campaign=${encodeURIComponent(campaign)}`;
    let cancelled = false;
    setSpinning(true);
    setApiError(null);
    fetch(url, { cache: "no-store", signal: AbortSignal.timeout(25000) })
      .then(async r => {
        if (r.ok) return r.json();
        const body = await r.json().catch(() => ({}));
        throw new Error(body.detail ?? body.error ?? `HTTP ${r.status}`);
      })
      .then(json => { if (!cancelled) { setData(json); setApiError(null); } })
      .catch((err: any) => {
        if (!cancelled) {
          setApiError(err?.message ?? String(err));
          setData(prev => prev ?? getMock(d));
        }
      })
      .finally(() => { if (!cancelled) setSpinning(false); });
    return () => { cancelled = true; };
  }, [fp]);

  // Close date picker on outside click
  useEffect(() => {
    if (!showDatePicker) return;
    const handler = (e: MouseEvent) => {
      if (datePickerRef.current && !datePickerRef.current.contains(e.target as Node))
        setShowDatePicker(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showDatePicker]);

  const openDatePicker = () => {
    if (!showDatePicker) {
      if (fp.start && fp.end) {
        setCustomStart(fp.start);
        setCustomEnd(fp.end);
      } else {
        const today = new Date();
        setCustomEnd(isoDate(today));
        setCustomStart(isoDate(new Date(today.getTime() - fp.days * 86400000)));
      }
    }
    setShowDatePicker(v => !v);
  };

  const applyCustomRange = () => {
    if (!customStart || !customEnd || customEnd < customStart) return;
    const [sy, sm, sd] = customStart.split("-").map(Number);
    const [ey, em, ed] = customEnd.split("-").map(Number);
    const d = Math.max(1, Math.ceil(
      (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000
    ));
    // New object reference guarantees the useEffect fires
    setFp(p => ({ ...p, days: d, start: customStart, end: customEnd }));
    setShowDatePicker(false);
  };

  // ── Render charts ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!data || typeof window === "undefined") return;
    (async () => {
      const ApexCharts = (await import("apexcharts")).default;
      Object.values(charts.current).forEach((c: any) => { try { c.destroy(); } catch {} });
      charts.current = {};

      // Timeline
      if (timelineRef.current) {
        const tl = aggregateTimeline(
          data.timeline.labels, data.timeline.current, data.timeline.previous, granularity
        );
        const c = new ApexCharts(timelineRef.current, {
          series: [
            { name:"Usuários",          data: tl.current  },
            { name:"Período anterior",  data: tl.previous },
          ],
          chart: { type:"area", height:320, toolbar:{ show:false }, zoom:{ enabled:false }, fontFamily:"Inter,sans-serif", background:"transparent" },
          colors: ["#FDBA45","#333"],
          stroke: { curve:"smooth", width:[2,1.5], dashArray:[0,4] },
          fill:   { type:"gradient", gradient:{ shadeIntensity:1, opacityFrom:[0.2,0.07], opacityTo:[0,0], stops:[0,100] } },
          xaxis:  { categories:tl.labels, axisBorder:{ show:false }, axisTicks:{ show:false }, tickAmount:6, labels:{ style:{ colors:"#444" } } },
          yaxis:  { labels:{ style:{ colors:"#444" }, formatter:(v:number) => fmtN(v) } },
          grid:   { borderColor:"rgba(255,255,255,0.04)" },
          dataLabels: { enabled:false },
          legend:     { show:false },
          tooltip:    { theme:"dark", x:{ show:true }, y:{ formatter:(v:number) => v.toLocaleString("pt-BR") } },
          theme:      { mode:"dark" },
        });
        await c.render(); charts.current.timeline = c;
      }

      // Product mix donut
      if (productRef.current && data.products.length > 0) {
        const prodColors: Record<string,string> = { "Celular":"#FDBA45","Auto":"#FF9E2C","Imóvel":"#2ECC71","Outros":"#3A3A3A" };
        const c = new ApexCharts(productRef.current, {
          series: data.products.map(p => p.pct),
          labels: data.products.map(p => p.label),
          chart:  { type:"donut", height:170, fontFamily:"Inter,sans-serif", background:"transparent" },
          colors: data.products.map(p => prodColors[p.label] ?? "#3A3A3A"),
          dataLabels: { enabled:false },
          legend:     { show:false },
          plotOptions: { pie:{ donut:{ size:"64%" } } },
          stroke:  { width:0 },
          tooltip: { theme:"dark", y:{ formatter:(v:number) => v.toFixed(1)+"%" } },
          theme:   { mode:"dark" },
        });
        await c.render(); charts.current.product = c;
      }

      // Channels horizontal bar
      if (channelsRef.current) {
        const c = new ApexCharts(channelsRef.current, {
          series: [{ name:"Usuários", data: data.channels.users }],
          chart:  { type:"bar", height:210, toolbar:{ show:false }, fontFamily:"Inter,sans-serif", background:"transparent" },
          colors: data.channels.colors,
          plotOptions: { bar:{ borderRadius:5, horizontal:true, barHeight:"55%", distributed:true } },
          xaxis:  { categories:data.channels.labels, labels:{ style:{ colors:"#555", fontSize:"11px" }, formatter:(v:number|string) => fmtN(Number(v)) } },
          yaxis:  { labels:{ style:{ colors:"#777", fontSize:"11px" } } },
          grid:   { borderColor:"rgba(255,255,255,0.04)" },
          dataLabels: { enabled:false },
          legend:     { show:false },
          tooltip:    { theme:"dark", y:{ formatter:(v:number) => v.toLocaleString("pt-BR")+" usuários" } },
          theme:      { mode:"dark" },
        });
        await c.render(); charts.current.channels = c;
      }

      // Cities horizontal bar
      if (citiesRef.current) {
        const c = new ApexCharts(citiesRef.current, {
          series: [{ name:"Usuários", data: data.cities.map(c => c.users) }],
          chart:  { type:"bar", height:190, toolbar:{ show:false }, fontFamily:"Inter,sans-serif", background:"transparent" },
          colors: ["#FDBA45"],
          plotOptions: { bar:{ borderRadius:5, horizontal:true, barHeight:"60%", distributed:false } },
          xaxis:  { categories: data.cities.map(c => c.name), labels:{ style:{ colors:"#555", fontSize:"11px" }, formatter:(v:number|string) => fmtN(Number(v)) } },
          yaxis:  { labels:{ style:{ colors:"#bbb", fontSize:"11px" } } },
          grid:   { borderColor:"rgba(255,255,255,0.04)" },
          dataLabels: { enabled:false },
          legend:     { show:false },
          tooltip:    { theme:"dark", y:{ formatter:(v:number) => v.toLocaleString("pt-BR")+" usuários" } },
          theme:      { mode:"dark" },
        });
        await c.render(); charts.current.cities = c;
      }
    })();
  }, [data, granularity]);

  if (!data) {
    return (
      <div style={{ display:"flex", height:"100vh", alignItems:"center", justifyContent:"center", background:"#121212" }}>
        <div style={{ width:28, height:28, border:"2px solid rgba(253,186,69,0.2)", borderTopColor:"#FDBA45", borderRadius:"50%", animation:"spin 0.8s linear infinite" }}/>
      </div>
    );
  }

  const devColors  = ["#FDBA45","#3A3A3A","#242424"];
  const mobileVal  = data.devices.values[data.devices.labels.findIndex(l => l.toLowerCase().includes("mobile"))] ?? 0;
  const totalEvts  = data.events.reduce((s, e) => s + e.count, 0) || 1;

  const kpiCards = [
    { id:"users", label:"Usuários",      icon:Icon.usrs,  value:fmtN(data.kpis.users.value),                    delta:data.kpis.users.delta,              suffix:"", tip:"Usuários únicos que visitaram o site no período" },
    { id:"sess",  label:"Sessões",        icon:Icon.activ, value:fmtN(data.kpis.sessions.value),                 delta:data.kpis.sessions.delta,           suffix:"", tip:"Total de sessões iniciadas (um usuário pode ter várias)" },
    { id:"new",   label:"Novos Usuários", icon:Icon.uplus, value:fmtN(data.kpis.newUsers.value),                delta:data.kpis.newUsers.delta,           suffix:"", tip:"Usuários que acessaram o site pela primeira vez" },
    { id:"eng",   label:"Engajamento",    icon:Icon.zap,   value:data.kpis.engagementRate.value.toFixed(1)+"%", delta:data.kpis.engagementRate.delta,     suffix:"", tip:"% de sessões com mais de 10s ou interação ativa" },
    { id:"dur",   label:"Tempo Médio",    icon:Icon.clock, value:fmtDur(data.kpis.avgSessionDuration.value),    delta:data.kpis.avgSessionDuration.delta, suffix:"", tip:"Duração média de cada sessão no site" },
    { id:"paid",  label:"Tráfego Pago",   icon:Icon.paid,  value:data.kpis.paidTraffic.value.toFixed(1)+"%",   delta:0,                                  suffix:`${fmtN(data.kpis.paidTraffic.users)} pagos`, tip:"% de usuários vindos de Paid Social + Paid Search" },
  ];

  // ── JSX ──────────────────────────────────────────────────────────────────
  return (
    <div style={{ display:"flex", height:"100vh", overflow:"hidden", background:"#121212" }}>

      {/* ═══ SIDEBAR ═══ */}
      <nav style={{ width:268, minWidth:268, background:"#161616", borderRight:"1px solid rgba(255,255,255,0.06)", display:"flex", flexDirection:"column", overflow:"hidden" }}>

        <div style={{ padding:"26px 22px 18px", flexShrink:0 }}>
          <div style={{ display:"flex", alignItems:"baseline", gap:3, lineHeight:1 }}>
            <span style={{ fontSize:32, fontWeight:800, color:"#fff", letterSpacing:-2 }}>klubi</span>
            <span style={{ width:8, height:8, borderRadius:"50%", background:"#FDBA45", display:"inline-block", marginBottom:15, flexShrink:0 }}/>
          </div>
          <span style={{ fontSize:10.5, color:"#3C3C3C", display:"block", marginTop:3, letterSpacing:0.4 }}>Consórcio Analytics</span>
        </div>

        <div style={{ height:1, background:"rgba(255,255,255,0.05)", margin:"0 14px 10px", flexShrink:0 }}/>
        <div style={{ padding:"0 22px 8px", flexShrink:0 }}>
          <span style={{ fontSize:10, fontWeight:600, color:"#333", letterSpacing:1.1, textTransform:"uppercase" }}>Analytics</span>
        </div>

        <div style={{ flex:1, overflowY:"auto", padding:"0 10px 10px" }}>
          {/* Single nav item – Visão Geral */}
          <div className="nav-item" style={{ background:"rgba(253,186,69,0.08)", cursor:"default" }}>
            <span style={{ color:"#FDBA45", flexShrink:0, display:"flex" }}>{Icon.grid}</span>
            <span style={{ fontSize:13, fontWeight:600, color:"#FDBA45", flex:1 }}>Visão Geral</span>
            <span style={{ width:5, height:5, borderRadius:"50%", background:"#FDBA45", flexShrink:0 }}/>
          </div>

          {/* ── Destaques do período ── */}
          <div style={{ marginTop:18, padding:"0 4px" }}>
            <span style={{ fontSize:9.5, fontWeight:700, color:"#2A2A2A", letterSpacing:1.2, textTransform:"uppercase", display:"block", marginBottom:10 }}>Destaques</span>

            {/* Filtro por campanha */}
            <div style={{ marginBottom:10 }}>
              <label style={{ fontSize:9.5, color:"#3A3A3A", fontWeight:600, letterSpacing:0.4, display:"block", marginBottom:5 }}>CAMPANHA</label>
              <select
                value={fp.campaign}
                onChange={e => setFp(p => ({ ...p, campaign: e.target.value }))}
                style={{
                  width:"100%", boxSizing:"border-box", background:"#1A1A1A",
                  border:`1px solid ${fp.campaign ? "rgba(253,186,69,0.35)" : "rgba(255,255,255,0.07)"}`,
                  borderRadius:9, padding:"7px 10px", color: fp.campaign ? "#FDBA45" : "#888",
                  fontSize:11.5, fontWeight:500, fontFamily:"Inter,sans-serif", outline:"none", cursor:"pointer",
                }}
              >
                <option value="">Todas as campanhas</option>
                {data.campaigns.map(c => (
                  <option key={c.name} value={c.name}>{c.name} · {fmtN(c.users)}</option>
                ))}
              </select>
            </div>

            {/* Top canal */}
            <Tip text="Canal com maior volume de tráfego no período selecionado">
              <div style={{ background:"#1A1A1A", border:"1px solid rgba(255,255,255,0.05)", borderRadius:10, padding:"10px 12px", marginBottom:6, width:"100%", textAlign:"left" }}>
                <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:5 }}>
                  <span style={{ fontSize:9.5, color:"#3A3A3A", fontWeight:600, letterSpacing:0.4 }}>TOP CANAL</span>
                  <span style={{ fontSize:10, fontWeight:700, color:"#FDBA45", background:"rgba(253,186,69,0.1)", padding:"2px 6px", borderRadius:4 }}>{data.channels.values[0]}%</span>
                </div>
                <span style={{ fontSize:12.5, fontWeight:600, color:"#ddd", display:"block" }}>{data.channels.labels[0]}</span>
                <span style={{ fontSize:10, color:"#444", marginTop:1, display:"block" }}>{fmtN(data.channels.users[0])} usuários</span>
              </div>
            </Tip>

            {/* Audiência mobile */}
            <div style={{ background:"#1A1A1A", border:"1px solid rgba(255,255,255,0.05)", borderRadius:10, padding:"10px 12px", marginBottom:6, display:"flex", alignItems:"center", gap:10 }}>
              <ProgressRing value={data.devices.values[0]} max={100} color="#FF9E2C" size={40} stroke={3.5}/>
              <div style={{ flex:1, minWidth:0 }}>
                <span style={{ fontSize:9.5, color:"#3A3A3A", fontWeight:600, letterSpacing:0.4, display:"block", marginBottom:3 }}>AUDIÊNCIA MOBILE</span>
                <span style={{ fontSize:14, fontWeight:700, color:"#FF9E2C", display:"block", lineHeight:1 }}>{data.devices.values[0]}%</span>
                <span style={{ fontSize:9.5, color:"#404040", display:"block", marginTop:2 }}>mobile-first</span>
              </div>
            </div>

            {/* Top cidade */}
            <Tip text="Cidade com mais usuários únicos no período">
              <div style={{ background:"#1A1A1A", border:"1px solid rgba(255,255,255,0.05)", borderRadius:10, padding:"10px 12px", width:"100%" }}>
                <span style={{ fontSize:9.5, color:"#3A3A3A", fontWeight:600, letterSpacing:0.4, display:"block", marginBottom:5 }}>TOP CIDADE</span>
                <span style={{ fontSize:12.5, fontWeight:600, color:"#ddd", display:"block" }}>{data.cities[0]?.name ?? "—"}</span>
                <div style={{ display:"flex", alignItems:"center", gap:6, marginTop:4 }}>
                  <div style={{ flex:1, background:"rgba(255,255,255,0.04)", height:3, borderRadius:3, overflow:"hidden" }}>
                    <div style={{ width:`${((data.cities[0]?.users ?? 0) / (data.cities.reduce((s,c) => s+c.users,0) || 1) * 100).toFixed(0)}%`, height:"100%", background:"#FDBA45", borderRadius:3 }}/>
                  </div>
                  <span style={{ fontSize:10, color:"#444", flexShrink:0 }}>{fmtN(data.cities[0]?.users ?? 0)}</span>
                </div>
              </div>
            </Tip>
          </div>
        </div>

        <div style={{ height:1, background:"rgba(255,255,255,0.05)", margin:"0 14px", flexShrink:0 }}/>

        {/* Tráfego Pago metric */}
        <div style={{ padding:"14px 10px 18px", flexShrink:0 }}>
          <div style={{ background:"#1D1D1D", border:"1px solid rgba(255,255,255,0.06)", borderRadius:12, padding:14 }}>
            <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:10 }}>
              <div style={{ width:26, height:26, background:"rgba(253,186,69,0.1)", borderRadius:7, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                {Icon.paid}
              </div>
              <span style={{ fontSize:10.5, fontWeight:500, color:"#555" }}>Tráfego Pago</span>
            </div>
            <div style={{ fontSize:10.5, color:"#484848", marginBottom:3 }}>Paid Social + Paid Search</div>
            <div style={{ display:"flex", alignItems:"baseline", gap:8 }}>
              <span style={{ fontSize:21, fontWeight:700, color:"#fff", letterSpacing:-0.8 }}>{data.kpis.paidTraffic.value.toFixed(1)}%</span>
              <span style={{ fontSize:11, fontWeight:500, color:"#555" }}>{fmtN(data.kpis.paidTraffic.users)}</span>
            </div>
            <div style={{ fontSize:10, color:"#404040", marginTop:2 }}>usuários via mídia paga</div>
          </div>
        </div>
      </nav>

      {/* ═══ MAIN ═══ */}
      <div style={{ flex:1, display:"flex", flexDirection:"column", overflow:"hidden", minWidth:0, position:"relative" }}>

        {/* Header */}
        <header style={{ height:68, minHeight:68, background:"#121212", borderBottom:"1px solid rgba(255,255,255,0.06)", display:"flex", alignItems:"center", justifyContent:"space-between", padding:"0 26px", flexShrink:0, gap:14 }}>
          <div>
            <h1 style={{ fontSize:17, fontWeight:600, color:"#fff", letterSpacing:-0.3, lineHeight:1.2, margin:0 }}>Dashboard Google Analytics</h1>
            <p style={{ fontSize:11, color:"#444", margin:"3px 0 0", lineHeight:1 }}></p>
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:7, flexShrink:0 }}>
            <div style={{ display:"flex", alignItems:"center", gap:5, marginRight:2 }}>
              <div style={{ width:6, height:6, background:"#2ECC71", borderRadius:"50%", animation:"pdot 2.4s ease-in-out infinite" }}/>
              <span style={{ fontSize:10.5, color:"#424242" }}>ao vivo</span>
            </div>

            {/* Period selector */}
            <div style={{ display:"flex", alignItems:"center", gap:2, background:"#1A1A1A", border:"1px solid rgba(255,255,255,0.07)", borderRadius:9, padding:3 }}>
              {(["7","30","90"] as const).map((d) => (
                <button
                  key={d}
                  onClick={() => setFp(p => ({ ...p, days: Number(d), start: "", end: "" }))}
                  className="period-btn"
                  style={{ background:days===Number(d) ? "#FDBA45":"transparent", color:days===Number(d) ? "#121212":"#484848", fontWeight:days===Number(d) ? 600:400, padding:"5px 10px", borderRadius:7, border:"none", cursor:"pointer", fontSize:11, fontFamily:"Inter,sans-serif", transition:"all 110ms" }}
                >
                  {d}d
                </button>
              ))}
            </div>

            {/* Date range picker */}
            <div ref={datePickerRef} style={{ position:"relative" }}>
              <button
                onClick={openDatePicker}
                className="hdr-btn"
                style={{ display:"flex", alignItems:"center", gap:6, padding:"7px 12px", background: showDatePicker ? "#1E1E1E" : "#1A1A1A", border:`1px solid ${showDatePicker ? "rgba(253,186,69,0.3)" : "rgba(255,255,255,0.07)"}`, borderRadius:9, cursor:"pointer", color:"#888", fontSize:11, fontWeight:500, fontFamily:"Inter,sans-serif", transition:"all 110ms" }}
              >
                <span style={{ color:"#FDBA45" }}>{Icon.cal}</span>
                <span style={{ color:"#666" }}>{data.period.start} – {data.period.end}</span>
                <span style={{ color:"#3C3C3C" }}>{Icon.chevR}</span>
              </button>

              {showDatePicker && (
                <div style={{ position:"absolute", top:"calc(100% + 8px)", right:0, background:"#1C1C1C", border:"1px solid rgba(255,255,255,0.1)", borderRadius:12, padding:18, zIndex:200, minWidth:260, boxShadow:"0 12px 40px rgba(0,0,0,0.5)" }}>
                  <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:14 }}>
                    <span style={{ fontSize:12, fontWeight:600, color:"#888" }}>Período personalizado</span>
                    <button onClick={() => setShowDatePicker(false)} style={{ background:"transparent", border:"none", cursor:"pointer", color:"#555", display:"flex", padding:2 }}>{Icon.x}</button>
                  </div>
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:14 }}>
                    <div>
                      <label style={{ fontSize:10.5, color:"#555", display:"block", marginBottom:5 }}>De</label>
                      <input
                        type="date"
                        value={customStart}
                        onChange={e => setCustomStart(e.target.value)}
                        style={{ width:"100%", boxSizing:"border-box", background:"#252525", border:"1px solid rgba(255,255,255,0.08)", borderRadius:8, padding:"7px 10px", color:"#ccc", fontSize:12, fontFamily:"Inter,sans-serif", outline:"none", colorScheme:"dark" }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize:10.5, color:"#555", display:"block", marginBottom:5 }}>Até</label>
                      <input
                        type="date"
                        value={customEnd}
                        onChange={e => setCustomEnd(e.target.value)}
                        style={{ width:"100%", boxSizing:"border-box", background:"#252525", border:"1px solid rgba(255,255,255,0.08)", borderRadius:8, padding:"7px 10px", color:"#ccc", fontSize:12, fontFamily:"Inter,sans-serif", outline:"none", colorScheme:"dark" }}
                      />
                    </div>
                  </div>
                  <div style={{ display:"flex", gap:8 }}>
                    <button
                      onClick={() => setShowDatePicker(false)}
                      style={{ flex:1, padding:"8px 0", background:"transparent", border:"1px solid rgba(255,255,255,0.08)", borderRadius:8, color:"#555", fontSize:11, cursor:"pointer", fontFamily:"Inter,sans-serif" }}
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={applyCustomRange}
                      disabled={!customStart || !customEnd}
                      style={{ flex:1, padding:"8px 0", background:"#FDBA45", border:"none", borderRadius:8, color:"#121212", fontSize:11, fontWeight:600, cursor:"pointer", fontFamily:"Inter,sans-serif", opacity:(!customStart || !customEnd) ? 0.5 : 1 }}
                    >
                      Aplicar
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* CSV Export */}
            <button
              onClick={() => exportCSV(data, days, fp.campaign)}
              className="hdr-btn"
              style={{ display:"flex", alignItems:"center", gap:6, padding:"7px 12px", background:"#1A1A1A", border:"1px solid rgba(255,255,255,0.07)", borderRadius:9, cursor:"pointer", color:"#888", fontSize:11, fontWeight:500, fontFamily:"Inter,sans-serif", transition:"all 110ms" }}
            >
              {Icon.download}<span>Exportar CSV</span>
            </button>

            {/* Refresh */}
            <button
              onClick={() => setFp(p => ({ ...p }))}
              style={{ width:34, height:34, background:"#1A1A1A", border:"1px solid rgba(255,255,255,0.07)", borderRadius:9, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", flexShrink:0, transition:"border-color 110ms" }}
            >
              <span style={{ display:"flex", animation:spinning ? "spin 1s linear infinite":"none", transformOrigin:"center" }}>{Icon.refresh}</span>
            </button>

            <div style={{ width:1, height:22, background:"rgba(255,255,255,0.07)", flexShrink:0 }}/>
            <div style={{ width:34, height:34, background:"linear-gradient(135deg,#FDBA45,#FF9E2C)", borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
              <span style={{ fontSize:13, fontWeight:700, color:"#121212" }}>K</span>
            </div>
          </div>
        </header>

        {/* Loading overlay */}
        {spinning && (
          <div style={{ position:"absolute", top:68, left:0, right:0, bottom:0, background:"rgba(18,18,18,0.72)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:100, backdropFilter:"blur(2px)" }}>
            <div style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:14 }}>
              <div style={{ width:36, height:36, border:"2.5px solid rgba(253,186,69,0.15)", borderTopColor:"#FDBA45", borderRadius:"50%", animation:"spin 0.9s linear infinite" }}/>
              <span style={{ fontSize:12, color:"#555", letterSpacing:0.5 }}>Carregando dados...</span>
            </div>
          </div>
        )}

        {/* Error / demo-data banner */}
        {apiError && (
          <div style={{ background:"rgba(253,186,69,0.06)", borderBottom:"1px solid rgba(253,186,69,0.14)", padding:"7px 26px", display:"flex", alignItems:"center", gap:9, flexShrink:0 }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FDBA45" strokeWidth="2" style={{ flexShrink:0 }}>
              <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
              <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
            </svg>
            <span style={{ fontSize:11, color:"#FDBA45" }}>Dados de demonstração · Erro GA4:</span>
            <span style={{ fontSize:11, color:"#FF8A65", fontFamily:"ui-monospace,monospace", flex:1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{apiError}</span>
          </div>
        )}

        {/* Scrollable content */}
        <main data-scroll="1" style={{ flex:1, overflowY:"auto", padding:22, display:"flex", flexDirection:"column", gap:16, minHeight:0 }}>

          {/* ── ROW 1: KPI CARDS ── */}
          <div style={{ display:"grid", gridTemplateColumns:"repeat(6,1fr)", gap:12 }}>
            {kpiCards.map((k) => (
              <div key={k.id} className="kpi-card" style={{ padding:"16px 16px 18px" }}>
                <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", marginBottom:12 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:5 }}>
                    <span style={{ fontSize:11, fontWeight:500, color:"#4A4A4A", lineHeight:1.3 }}>{k.label}</span>
                    <Tip text={k.tip}>
                      <span style={{ color:"#2A2A2A", display:"flex", transition:"color 150ms" }} className="tip-icon">{Icon.help}</span>
                    </Tip>
                  </div>
                  <div style={{ width:28, height:28, background:"rgba(253,186,69,0.08)", borderRadius:7, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                    {k.icon}
                  </div>
                </div>
                <div style={{ fontSize:22, fontWeight:700, color:"#fff", letterSpacing:-0.8, lineHeight:1, marginBottom:10 }}>
                  {k.value}
                </div>
                <div style={{ display:"flex", alignItems:"center", gap:5, minHeight:20 }}>
                  {k.delta !== 0 ? (
                    <>
                      <span style={{ fontSize:10.5, fontWeight:600, color:dColor(k.delta), background:`${dColor(k.delta)}18`, padding:"2px 6px", borderRadius:4 }}>{fmtD(k.delta)}</span>
                      <span style={{ fontSize:10, color:"#3C3C3C" }}>vs. anterior</span>
                    </>
                  ) : (
                    <span style={{ fontSize:10.5, color:"#484848" }}>{k.suffix || "período atual"}</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* ── ROW 2: TIMELINE + PRODUCT MIX ── */}
          <div style={{ display:"grid", gridTemplateColumns:"1fr 350px", gap:12 }}>

            <div className="card" style={{ padding:"20px 20px 10px" }}>
              <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", marginBottom:14 }}>
                <div>
                  <h2 style={{ fontSize:14, fontWeight:600, color:"#fff", margin:"0 0 8px" }}>Usuários ao longo do tempo</h2>
                  <div style={{ display:"flex", alignItems:"center", gap:14 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:5 }}>
                      <div style={{ width:18, height:2, background:"#FDBA45", borderRadius:1 }}/>
                      <span style={{ fontSize:10.5, color:"#5A5A5A" }}>Usuários</span>
                    </div>
                    <div style={{ display:"flex", alignItems:"center", gap:5 }}>
                      <div style={{ width:18, height:0, borderTop:"1.5px dashed #333" }}/>
                      <span style={{ fontSize:10.5, color:"#424242" }}>Período anterior</span>
                    </div>
                  </div>
                </div>
                <div style={{ display:"flex", gap:2, background:"#161616", border:"1px solid rgba(255,255,255,0.06)", borderRadius:8, padding:3 }}>
                  {(["daily","weekly","monthly"] as const).map((g) => (
                    <button
                      key={g}
                      onClick={() => setGranularity(g)}
                      style={{ padding:"4px 10px", borderRadius:6, border:"none", background:granularity===g ? "#FDBA45":"transparent", color:granularity===g ? "#121212":"#484848", fontSize:10.5, fontWeight:granularity===g ? 600:400, cursor:"pointer", fontFamily:"Inter,sans-serif" }}
                    >
                      {g==="daily"?"Diário":g==="weekly"?"Semanal":"Mensal"}
                    </button>
                  ))}
                </div>
              </div>
              <div ref={timelineRef} style={{ minHeight:320 }}/>
            </div>

            {/* Product mix */}
            <div className="card" style={{ padding:20 }}>
              <h2 style={{ fontSize:14, fontWeight:600, color:"#fff", margin:"0 0 3px" }}>Mix por Produto</h2>
              <p style={{ fontSize:10.5, color:"#424242", margin:"0 0 10px" }}>Distribuição de sessões por produto</p>

              <div style={{ display:"flex", justifyContent:"center" }}>
                <div ref={productRef} style={{ width:"100%" }}/>
              </div>

              <div style={{ display:"flex", flexDirection:"column", gap:9, marginTop:4 }}>
                {data.products.map((p) => {
                  const pc: Record<string,string> = { "Celular":"#FDBA45","Auto":"#FF9E2C","Imóvel":"#2ECC71","Outros":"#3A3A3A" };
                  const color = pc[p.label] ?? "#3A3A3A";
                  return (
                    <div key={p.label}>
                      <div style={{ display:"flex", justifyContent:"space-between", marginBottom:4 }}>
                        <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                          <div style={{ width:7, height:7, borderRadius:2, background:color, flexShrink:0 }}/>
                          <span style={{ fontSize:12, fontWeight:500, color:"#ccc" }}>{p.label}</span>
                        </div>
                        <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                          <span style={{ fontSize:11, color:"#555" }}>{fmtN(p.sessions)}</span>
                          <span style={{ fontSize:12, fontWeight:600, color:"#fff" }}>{p.pct}%</span>
                        </div>
                      </div>
                      <div style={{ background:"#222", borderRadius:4, height:4, overflow:"hidden" }}>
                        <div style={{ width:`${p.pct}%`, height:"100%", background:color, borderRadius:4, transition:"width 0.8s ease" }}/>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ marginTop:14, background:"#181818", border:"1px solid rgba(253,186,69,0.1)", borderRadius:10, padding:"10px 14px" }}>
                <div style={{ fontSize:9.5, color:"#484848", marginBottom:2 }}>Total /consorcio/*</div>
                <div style={{ fontSize:16, fontWeight:700, color:"#FDBA45" }}>
                  {fmtN(data.products.reduce((s,p) => s+p.sessions,0))} sessões
                </div>
              </div>
            </div>
          </div>

          {/* ── ROW 3: CHANNELS (progress bars) + DEVICES (segmented) + CANAIS (bar) ── */}
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:12 }}>

            {/* Origem do Tráfego — CSS progress bars */}
            <div className="card" style={{ padding:20 }}>
              <h2 style={{ fontSize:14, fontWeight:600, color:"#fff", margin:"0 0 16px" }}>Origem do Tráfego</h2>
              <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
                {data.channels.labels.map((label, i) => (
                  <div key={label}>
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:5 }}>
                      <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                        <div style={{ width:8, height:8, background:data.channels.colors[i], borderRadius:2, flexShrink:0 }}/>
                        <span style={{ fontSize:11.5, color:"#aaa" }}>{label}</span>
                      </div>
                      <div style={{ display:"flex", gap:6, alignItems:"center" }}>
                        <span style={{ fontSize:12, fontWeight:600, color:"#fff" }}>{data.channels.values[i]}%</span>
                        <span style={{ fontSize:10, color:"#3C3C3C" }}>{fmtN(data.channels.users[i])}</span>
                      </div>
                    </div>
                    <div style={{ background:"#1E1E1E", borderRadius:4, height:5, overflow:"hidden" }}>
                      <div style={{ width:`${data.channels.values[i]}%`, height:"100%", background:data.channels.colors[i], borderRadius:4, transition:"width 0.8s ease" }}/>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ marginTop:14, paddingTop:13, borderTop:"1px solid rgba(255,255,255,0.05)" }}>
                <span style={{ fontSize:10.5, color:"#484848" }}>
                  {(data.channels.values[0] + (data.channels.values[1] ?? 0)).toFixed(1)}% via mídia paga
                </span>
              </div>
            </div>

            {/* Dispositivos — segmented bar */}
            <div className="card" style={{ padding:20 }}>
              <h2 style={{ fontSize:14, fontWeight:600, color:"#fff", margin:"0 0 14px" }}>Dispositivos</h2>

              {/* Segmented horizontal bar */}
              <div style={{ height:20, borderRadius:10, overflow:"hidden", display:"flex", marginBottom:20 }}>
                {data.devices.labels.map((label, i) => (
                  <div
                    key={label}
                    title={`${label}: ${data.devices.values[i]}%`}
                    style={{ width:`${data.devices.values[i]}%`, background:devColors[i], transition:"width 0.8s ease", flexShrink:0 }}
                  />
                ))}
              </div>

              <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                {data.devices.labels.map((label, i) => (
                  <div key={label} style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
                    <div style={{ display:"flex", alignItems:"center", gap:7 }}>
                      <div style={{ width:7, height:7, background:devColors[i], borderRadius:2 }}/>
                      <span style={{ fontSize:11.5, color:"#888" }}>{label}</span>
                    </div>
                    <div style={{ display:"flex", gap:10, alignItems:"center" }}>
                      <span style={{ fontSize:12, fontWeight:600, color:"#fff" }}>{data.devices.values[i]}%</span>
                      <span style={{ fontSize:10.5, color:"#424242", minWidth:40, textAlign:"right" }}>{fmtN(data.devices.users[i])}</span>
                    </div>
                  </div>
                ))}
              </div>

              {mobileVal >= 90 && (
                <div style={{ marginTop:16, background:"rgba(255,158,44,0.07)", border:"1px solid rgba(255,158,44,0.18)", borderRadius:8, padding:"9px 12px", display:"flex", alignItems:"center", gap:8 }}>
                  <span style={{ flexShrink:0 }}>{Icon.mobile}</span>
                  <span style={{ fontSize:10.5, color:"#FF9E2C", lineHeight:1.4 }}>
                    {mobileVal.toFixed(1)}% mobile · criativos mobile-first recomendados
                  </span>
                </div>
              )}
            </div>

            {/* Canais de Aquisição */}
            <div className="card" style={{ padding:20 }}>
              <h2 style={{ fontSize:14, fontWeight:600, color:"#fff", margin:"0 0 3px" }}>Canais de Aquisição</h2>
              <p style={{ fontSize:10.5, color:"#424242", margin:"0 0 8px" }}>Usuários por canal</p>
              <div ref={channelsRef} style={{ minHeight:210 }}/>
            </div>
          </div>

          {/* ── ROW 4: LANDING PAGES + CITIES ── */}
          <div style={{ display:"grid", gridTemplateColumns:"1fr 330px", gap:12 }}>

            <div className="card" style={{ padding:20 }}>
              <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", marginBottom:16 }}>
                <div>
                  <h2 style={{ fontSize:14, fontWeight:600, color:"#fff", margin:"0 0 2px" }}>Landing Pages</h2>
                  <p style={{ fontSize:10.5, color:"#424242", margin:0 }}>Performance por página</p>
                </div>
                <a href={data.period.ga4Url} target="_blank" rel="noopener noreferrer" style={{ textDecoration:"none" }}>
                  <button style={{ fontSize:11, color:"#FDBA45", background:"transparent", border:"none", cursor:"pointer", fontFamily:"Inter,sans-serif", fontWeight:500 }}>Ver no GA4 →</button>
                </a>
              </div>
              <div style={{ display:"grid", gridTemplateColumns:"2fr 1fr 1fr 1fr 1fr", gap:6, padding:"0 10px 8px", borderBottom:"1px solid rgba(255,255,255,0.05)", marginBottom:2 }}>
                {["Página","Usuários","Sessões","Engaj.","T. Médio"].map((h) => (
                  <span key={h} style={{ fontSize:9.5, fontWeight:600, color:"#333", textTransform:"uppercase", letterSpacing:0.6, textAlign:h==="Página" ? "left":"right" }}>{h}</span>
                ))}
              </div>
              <div style={{ display:"flex", flexDirection:"column" }}>
                {data.pages.map((p) => {
                  const eNum = parseFloat(p.engagement);
                  const ec   = eNum >= 50 ? "#2ECC71" : eNum >= 30 ? "#FDBA45" : "#FF5D5D";
                  return (
                    <div key={p.path} className="row-item" style={{ display:"grid", gridTemplateColumns:"2fr 1fr 1fr 1fr 1fr", gap:6, padding:"8px 10px", borderRadius:8, cursor:"default", transition:"background 100ms" }}>
                      <span style={{ fontSize:12, fontWeight:500, color:"#ccc", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.path}</span>
                      <span style={{ fontSize:11.5, color:"#777", textAlign:"right" }}>{p.users.toLocaleString("pt-BR")}</span>
                      <span style={{ fontSize:11.5, color:"#777", textAlign:"right" }}>{p.sessions.toLocaleString("pt-BR")}</span>
                      <span style={{ fontSize:11.5, color:ec, textAlign:"right", fontWeight:600 }}>{p.engagement}</span>
                      <span style={{ fontSize:11.5, color:"#777", textAlign:"right" }}>{p.avgTime}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Cities — horizontal bar chart */}
            <div className="card" style={{ padding:20, display:"flex", flexDirection:"column" }}>
              <h2 style={{ fontSize:14, fontWeight:600, color:"#fff", margin:"0 0 2px" }}>Principais cidades</h2>
              <p style={{ fontSize:10.5, color:"#424242", margin:"0 0 10px" }}>Top 5 por usuários</p>
              <div ref={citiesRef} style={{ flex:1, minHeight:190 }}/>
            </div>
          </div>

          {/* ── ROW 5: EVENTOS ── */}
          <div className="card" style={{ padding:20 }}>
            <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", marginBottom:16 }}>
              <div>
                <h2 style={{ fontSize:14, fontWeight:600, color:"#fff", margin:"0 0 2px" }}>Comportamento do Usuário</h2>
                <p style={{ fontSize:10.5, color:"#424242", margin:0 }}>Eventos GA4 · últimos {days} dias</p>
              </div>
              <a href={data.period.ga4Url} target="_blank" rel="noopener noreferrer" style={{ textDecoration:"none" }}>
                <button style={{ fontSize:11, color:"#FDBA45", background:"transparent", border:"none", cursor:"pointer", fontFamily:"Inter,sans-serif", fontWeight:500 }}>Ver no GA4 →</button>
              </a>
            </div>
            <div style={{ display:"grid", gridTemplateColumns:"2fr 1fr 1fr 1fr", gap:12, padding:"0 10px 8px", borderBottom:"1px solid rgba(255,255,255,0.05)", marginBottom:2 }}>
              {["Evento","Quantidade","Usuários","% Total"].map((h) => (
                <span key={h} style={{ fontSize:9.5, fontWeight:600, color:"#333", textTransform:"uppercase", letterSpacing:0.6, textAlign:h==="Evento" ? "left":"right" }}>{h}</span>
              ))}
            </div>
            <div style={{ display:"flex", flexDirection:"column" }}>
              {data.events.map((e) => (
                <div key={e.name}>
                  <div className="row-item" style={{ display:"grid", gridTemplateColumns:"2fr 1fr 1fr 1fr", gap:12, padding:"8px 10px", borderRadius:8, cursor:"default", transition:"background 100ms", alignItems:"center" }}>
                    <span style={{ fontSize:11.5, fontWeight:500, color:"#888", fontFamily:"ui-monospace,monospace" }}>{e.name}</span>
                    <span style={{ fontSize:12, fontWeight:600, color:"#fff", textAlign:"right" }}>{e.count.toLocaleString("pt-BR")}</span>
                    <span style={{ fontSize:11.5, color:"#777", textAlign:"right" }}>{e.users.toLocaleString("pt-BR")}</span>
                    <span style={{ fontSize:11.5, textAlign:"right", fontWeight:600, color:"#555" }}>{((e.count/totalEvts)*100).toFixed(1)}%</span>
                  </div>
                  {e.detail && e.detail.length > 0 && (
                    <div style={{ display:"flex", flexDirection:"column", margin:"0 10px 4px 26px" }}>
                      {e.detail.map((d) => (
                        <div key={d.pct} style={{ display:"grid", gridTemplateColumns:"2fr 1fr 1fr 1fr", gap:12, padding:"4px 0" }}>
                          <span style={{ fontSize:10.5, color:"#4A4A4A", fontFamily:"ui-monospace,monospace" }}>↳ {d.pct}% rolado</span>
                          <span style={{ fontSize:11, color:"#666", textAlign:"right" }}>{d.count.toLocaleString("pt-BR")}</span>
                          <span style={{ fontSize:11, color:"#555", textAlign:"right" }}>{d.users.toLocaleString("pt-BR")}</span>
                          <span/>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

        </main>
      </div>
    </div>
  );
}
