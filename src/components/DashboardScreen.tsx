import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  MessageCircle,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Customer, LanguageCode, ShopProfile, Transaction } from "../types/ledger";
import { t } from "../utils/i18n";
import {
  buildWhatsAppMessage,
  buildWhatsAppUrl,
  formatINR,
  toLocalDateKey,
} from "../utils/ledgerHelpers";
import {
  ANTICIPATION_HOVER,
  FOLLOW_THROUGH_SPRING,
  POSE_STAGE_VARIANTS,
  SLOW_IN_OUT_TRANSITION,
  SNAPPY_SPRING,
  SQUASH_TAP,
} from "../utils/motionPresets";

type DashboardPeriod = "today" | "1m" | "6m" | "1y";

interface DashboardScreenProps {
  shop: ShopProfile;
  language: LanguageCode;
  customers: Customer[];
  transactions: Transaction[];
  reminderTemplate: string;
  isOnline: boolean;
  onSyncNow: () => Promise<void>;
  onSelectCustomer: (customerId: string) => void;
  onBack: () => void;
}

interface ChartBucket {
  key: string;
  label: string;
  udhaar: number;
  jama: number;
  count: number;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
) {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArcFlag = Math.abs(endAngle - startAngle) > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  shop,
  language,
  customers,
  transactions,
  reminderTemplate,
  isOnline,
  onSyncNow,
  onSelectCustomer,
  onBack,
}) => {
  const [period, setPeriod] = useState<DashboardPeriod>("today");
  const [syncing, setSyncing] = useState(false);
  const [selectedBucketKey, setSelectedBucketKey] = useState<string | null>(null);
  const [compareIndex, setCompareIndex] = useState<number>(0);

  async function handleRefresh() {
    if (!isOnline || syncing) return;
    setSyncing(true);
    try {
      await onSyncNow();
    } finally {
      setSyncing(false);
    }
  }

  const customerBalances = useMemo(() => {
    const balMap = new Map<string, number>();
    for (const tx of transactions) {
      balMap.set(
        tx.customerId,
        (balMap.get(tx.customerId) || 0) + (tx.type === "UDHAAR" ? tx.amount : -tx.amount)
      );
    }
    return customers
      .map((c) => ({
        customer: c,
        balance: balMap.get(c.id) || 0,
      }))
      .sort((a, b) => b.balance - a.balance);
  }, [customers, transactions]);

  const totalMarketDue = useMemo(
    () =>
      customerBalances
        .filter((cb) => cb.balance > 0)
        .reduce((sum, cb) => sum + cb.balance, 0),
    [customerBalances]
  );

  const totalAdvance = useMemo(
    () =>
      customerBalances
        .filter((cb) => cb.balance < 0)
        .reduce((sum, cb) => sum + Math.abs(cb.balance), 0),
    [customerBalances]
  );

  const advanceCustomersCount = useMemo(
    () => customerBalances.filter((cb) => cb.balance < 0).length,
    [customerBalances]
  );

  const highDueCustomers = useMemo(
    () => customerBalances.filter((cb) => cb.balance >= 10000),
    [customerBalances]
  );

  const { periodTx, buckets, periodLabel } = useMemo(() => {
    const now = new Date();
    const todayKey = toLocalDateKey(now.toISOString());

    let startMs = 0;
    let label = "Today";
    if (period === "today") {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      startMs = start.getTime();
      label = "Today (Aaj)";
    } else if (period === "1m") {
      const start = new Date(now);
      start.setDate(start.getDate() - 29);
      start.setHours(0, 0, 0, 0);
      startMs = start.getTime();
      label = "1 Month";
    } else if (period === "6m") {
      const start = new Date(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0, 0);
      startMs = start.getTime();
      label = "6 Months";
    } else {
      const start = new Date(now.getFullYear(), now.getMonth() - 11, 1, 0, 0, 0, 0);
      startMs = start.getTime();
      label = "1 Year";
    }

    const filtered = transactions.filter((tx) => {
      if (period === "today") {
        return toLocalDateKey(tx.createdAt) === todayKey;
      }
      return new Date(tx.createdAt).getTime() >= startMs;
    });

    const chartBuckets: ChartBucket[] = [];

    if (period === "today") {
      const slots = [
        { key: "night", label: "12a-6a", min: 0, max: 6 },
        { key: "morn", label: "6a-12p", min: 6, max: 12 },
        { key: "noon", label: "12p-6p", min: 12, max: 18 },
        { key: "eve", label: "6p-12a", min: 18, max: 24 },
      ];
      for (const s of slots) {
        const slotTxs = filtered.filter((tx) => {
          const h = new Date(tx.createdAt).getHours();
          return h >= s.min && h < s.max;
        });
        chartBuckets.push({
          key: s.key,
          label: s.label,
          udhaar: slotTxs.filter((x) => x.type === "UDHAAR").reduce((a, b) => a + b.amount, 0),
          jama: slotTxs.filter((x) => x.type === "JAMA").reduce((a, b) => a + b.amount, 0),
          count: slotTxs.length,
        });
      }
    } else if (period === "1m") {
      // 5 buckets of 6 days across last 30 days
      for (let i = 4; i >= 0; i--) {
        const endDay = new Date(now);
        endDay.setDate(endDay.getDate() - i * 6);
        endDay.setHours(23, 59, 59, 999);
        const startDay = new Date(endDay);
        startDay.setDate(startDay.getDate() - 5);
        startDay.setHours(0, 0, 0, 0);
        const sMs = startDay.getTime();
        const eMs = endDay.getTime();
        const bucketTxs = filtered.filter((tx) => {
          const ms = new Date(tx.createdAt).getTime();
          return ms >= sMs && ms <= eMs;
        });
        const shortLabel = `${startDay.getDate()}-${endDay.getDate()} ${endDay.toLocaleString("en-IN", { month: "short" })}`;
        chartBuckets.push({
          key: `m-${i}`,
          label: shortLabel,
          udhaar: bucketTxs.filter((x) => x.type === "UDHAAR").reduce((a, b) => a + b.amount, 0),
          jama: bucketTxs.filter((x) => x.type === "JAMA").reduce((a, b) => a + b.amount, 0),
          count: bucketTxs.length,
        });
      }
    } else {
      const monthCount = period === "6m" ? 6 : 12;
      for (let i = monthCount - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const y = d.getFullYear();
        const m = d.getMonth();
        const bucketTxs = filtered.filter((tx) => {
          const td = new Date(tx.createdAt);
          return td.getFullYear() === y && td.getMonth() === m;
        });
        const monthShort = d.toLocaleString("en-IN", { month: "short" });
        chartBuckets.push({
          key: `${y}-${m}`,
          label: period === "1y" ? monthShort.slice(0, 1) : monthShort,
          udhaar: bucketTxs.filter((x) => x.type === "UDHAAR").reduce((a, b) => a + b.amount, 0),
          jama: bucketTxs.filter((x) => x.type === "JAMA").reduce((a, b) => a + b.amount, 0),
          count: bucketTxs.length,
        });
      }
    }

    return {
      periodTx: filtered,
      buckets: chartBuckets,
      periodLabel: label,
    };
  }, [transactions, period]);

  const periodUdhaar = useMemo(
    () =>
      periodTx
        .filter((x) => x.type === "UDHAAR")
        .reduce((sum, x) => sum + x.amount, 0),
    [periodTx]
  );

  const periodJama = useMemo(
    () =>
      periodTx
        .filter((x) => x.type === "JAMA")
        .reduce((sum, x) => sum + x.amount, 0),
    [periodTx]
  );

  const periodVolume = periodUdhaar + periodJama;

  // Semi-circular arc segments (180 deg to 360 deg = top half arc)
  const arcTotal = periodUdhaar + periodJama + totalAdvance;
  const arcSegments = useMemo(() => {
    if (arcTotal <= 0) return [];
    const raw = [
      { key: "due", value: periodUdhaar, fill: "url(#hatchRed)", stroke: "#DC2626" },
      { key: "jama", value: periodJama, fill: "#2C4A3E", stroke: "#2C4A3E" },
      { key: "advance", value: totalAdvance, fill: "url(#hatchGreen)", stroke: "#22C55E" },
    ].filter((s) => s.value > 0);

    const gapDeg = raw.length > 1 ? 4 : 0;
    const usableSpan = 180 - gapDeg * (raw.length - 1);
    let cursor = 180;
    return raw.map((seg) => {
      const sweep = Math.max(8, (seg.value / arcTotal) * usableSpan);
      const startAngle = cursor;
      const endAngle = Math.min(360, cursor + sweep);
      cursor = endAngle + gapDeg;
      return {
        ...seg,
        d: describeArc(140, 136, 98, startAngle, endAngle),
      };
    });
  }, [arcTotal, periodUdhaar, periodJama, totalAdvance]);

  const maxBucketValue = useMemo(() => {
    let maxVal = 0;
    for (const b of buckets) {
      if (b.udhaar > maxVal) maxVal = b.udhaar;
      if (b.jama > maxVal) maxVal = b.jama;
    }
    return Math.max(100, maxVal);
  }, [buckets]);

  const activeBucket =
    buckets.find((b) => b.key === selectedBucketKey) ||
    buckets[buckets.length - 1] ||
    null;

  // Bottom Comparison switcher items (Market Overview + individual customers)
  const compareEntities = useMemo(() => {
    const list: Array<{
      title: string;
      subtitle: string;
      netBalance: number;
      udhaarSum: number;
      jamaSum: number;
      customerId?: string;
    }> = [
      {
        title: shop.shopName,
        subtitle: "Overall Market Balance",
        netBalance: totalMarketDue - totalAdvance,
        udhaarSum: totalMarketDue,
        jamaSum: periodJama + totalAdvance,
      },
      ...customerBalances.map(({ customer, balance }) => {
        const custTxs = periodTx.filter((x) => x.customerId === customer.id);
        const uSum = custTxs
          .filter((x) => x.type === "UDHAAR")
          .reduce((s, x) => s + x.amount, 0);
        const jSum = custTxs
          .filter((x) => x.type === "JAMA")
          .reduce((s, x) => s + x.amount, 0);
        return {
          title: customer.name,
          subtitle: `${t(language, "fatherPrefix")} ${customer.fatherName} · ${customer.uniqueId}`,
          netBalance: balance,
          udhaarSum: balance > 0 ? balance : uSum,
          jamaSum: balance < 0 ? Math.abs(balance) : jSum,
          customerId: customer.id,
        };
      }),
    ];
    return list;
  }, [shop.shopName, totalMarketDue, totalAdvance, periodJama, customerBalances, periodTx, language]);

  const safeCompareIdx = compareEntities.length > 0 ? compareIndex % compareEntities.length : 0;
  const activeCompare = compareEntities[safeCompareIdx] || compareEntities[0];
  const compareSum = Math.max(1, activeCompare.jamaSum + activeCompare.udhaarSum);
  const jamaPct = Math.round((activeCompare.jamaSum / compareSum) * 100);
  const duePct = Math.round((activeCompare.udhaarSum / compareSum) * 100);

  const tableBase = Math.max(1, periodJama + totalMarketDue + totalAdvance);
  const jamaShare = ((periodJama / tableBase) * 100).toFixed(1);
  const dueShare = ((totalMarketDue / tableBase) * 100).toFixed(1);
  const advanceShare = ((totalAdvance / tableBase) * 100).toFixed(1);

  return (
    <motion.div
      variants={POSE_STAGE_VARIANTS}
      initial="hidden"
      animate="visible"
      className="relative z-10 min-h-screen pb-12"
    >
      {/* Top Bar matching rich forest emerald hierarchy */}
      <header className="sticky top-0 z-30 bg-[#173B2D] border-b border-[#0E281E] text-white shadow-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <motion.button
              type="button"
              whileTap={SQUASH_TAP}
              onClick={onBack}
              aria-label="Back to ledger"
              className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-xl text-white hover:bg-white/15 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </motion.button>
            {shop.shopLogoDataUrl ? (
              <img
                src={shop.shopLogoDataUrl}
                alt={shop.shopName}
                className="w-9 h-9 rounded-xl object-cover border-2 border-white/30 shadow-xs shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 text-white font-bold text-xs flex items-center justify-center shrink-0">
                {shop.shopName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-white truncate">
                {shop.shopName}
              </h1>
              <p className="text-[11px] text-emerald-100/85 truncate">
                {customers.length} Customers · Dashboard
              </p>
            </div>
          </div>

          <motion.button
            type="button"
            whileHover={ANTICIPATION_HOVER}
            whileTap={SQUASH_TAP}
            onClick={handleRefresh}
            disabled={!isOnline || syncing}
            className="min-h-[40px] px-3 rounded-xl border border-white/25 bg-white/12 hover:bg-white/22 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </motion.button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-4 space-y-4">
        {/* Timeframe Segmented Controls: Today / 1 Month / 6 Months / 1 Year */}
        <div className="grid grid-cols-4 gap-1.5 p-1.5 bg-[#173B2D]/92 border border-[#0E281E] rounded-xl shadow-sm">
          {(
            [
              { id: "today", label: t(language, "today") },
              { id: "1m", label: "1 Month" },
              { id: "6m", label: "6 Months" },
              { id: "1y", label: "1 Year" },
            ] as const
          ).map((item) => {
            const active = period === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={SQUASH_TAP}
                onClick={() => {
                  setPeriod(item.id);
                  setSelectedBucketKey(null);
                }}
                className={`relative min-h-[40px] px-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? "text-[#173B2D]"
                    : "text-emerald-100/90 hover:bg-white/12 hover:text-white"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="dashPeriodPill"
                    transition={SLOW_IN_OUT_TRANSITION}
                    className="absolute inset-0 bg-white rounded-lg shadow-sm -z-0"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </motion.button>
            );
          })}
        </div>

        <div className="lg:grid lg:grid-cols-12 lg:gap-5 space-y-4 lg:space-y-0 items-start">
          {/* Card 1: Semi-Circular Segmented Arc Gauge Card */}
          <motion.section
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={FOLLOW_THROUGH_SPRING}
            className="lg:col-span-5 bg-white/[0.98] border border-[#B9C9BC] rounded-2xl p-5 shadow-md shadow-[#173B2D]/10"
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-full bg-[#2C4A3E] text-white flex items-center justify-center shrink-0">
                  <LayoutDashboard className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-[#1E2E27]">
                    {periodLabel} Overview
                  </h2>
                  <p className="text-[11px] text-[#68736C]">
                    {periodTx.length} entries recorded
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-red-600 font-mono tabular-nums">
                {formatINR(totalMarketDue)} {t(language, "due")}
              </span>
            </div>

            {/* SVG 180-deg Segmented Gauge */}
            <div className="relative flex flex-col items-center pt-1 pb-2">
              <svg
                viewBox="0 0 280 155"
                className="w-full max-w-[280px] overflow-visible"
                role="img"
                aria-label="Ledger Breakdown Gauge"
              >
                <defs>
                  <pattern
                    id="hatchRed"
                    width="8"
                    height="8"
                    patternTransform="rotate(45 0 0)"
                    patternUnits="userSpaceOnUse"
                  >
                    <rect width="8" height="8" fill="#DC2626" />
                    <line x1="0" y1="0" x2="0" y2="8" stroke="#FCA5A5" strokeWidth="2.5" strokeOpacity="0.45" />
                  </pattern>
                  <pattern
                    id="hatchGreen"
                    width="8"
                    height="8"
                    patternTransform="rotate(45 0 0)"
                    patternUnits="userSpaceOnUse"
                  >
                    <rect width="8" height="8" fill="#4ADE80" />
                    <line x1="0" y1="0" x2="0" y2="8" stroke="#16A34A" strokeWidth="2.5" strokeOpacity="0.32" />
                  </pattern>
                </defs>

                {/* Base track */}
                <path
                  d={describeArc(140, 136, 98, 180, 360)}
                  fill="none"
                  stroke="#E6EBE2"
                  strokeWidth="28"
                  strokeLinecap="round"
                />

                {arcSegments.map((seg, i) => (
                  <motion.path
                    key={`${period}-${seg.key}`}
                    d={seg.d}
                    fill="none"
                    stroke={seg.fill}
                    strokeWidth="28"
                    strokeLinecap="butt"
                    initial={{ pathLength: 0, opacity: 0.3 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{
                      duration: 0.42,
                      delay: i * 0.06,
                      ease: [0.45, 0, 0.55, 1],
                    }}
                  />
                ))}
              </svg>

              <motion.div
                key={`gauge-vol-${period}-${periodVolume}`}
                initial={{ opacity: 0, scale: 0.88 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={FOLLOW_THROUGH_SPRING}
                className="-mt-14 text-center"
              >
                <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#1E2E27]">
                  {formatINR(periodVolume)}
                </p>
                <p className="text-xs font-medium text-[#68736C] mt-0.5">
                  Total Hisaab ({periodLabel})
                </p>
              </motion.div>
            </div>

            {/* 3-Column Breakdown matching screenshot bottom of Card 1 */}
            <div className="mt-5 pt-4 border-t border-[#E6EBE2] grid grid-cols-3 divide-x divide-[#E6EBE2] text-center">
              <div className="px-1.5 flex flex-col items-center">
                <ArrowUpRight className="w-5 h-5 text-red-600 mb-1" />
                <span className="text-[11px] font-medium text-[#4A554E]">
                  Due / Udhaar
                </span>
                <span className="text-sm font-bold font-mono tabular-nums text-red-600 mt-0.5">
                  {formatINR(periodUdhaar)}
                </span>
                <span className="mt-2 w-6 h-1 rounded-full bg-red-600" />
              </div>

              <div className="px-1.5 flex flex-col items-center">
                <ArrowDownLeft className="w-5 h-5 text-[#2C4A3E] mb-1" />
                <span className="text-[11px] font-medium text-[#4A554E]">
                  {t(language, "jama")}
                </span>
                <span className="text-sm font-bold font-mono tabular-nums text-[#1E2E27] mt-0.5">
                  {formatINR(periodJama)}
                </span>
                <span className="mt-2 w-6 h-1 rounded-full bg-[#2C4A3E]" />
              </div>

              <div className="px-1.5 flex flex-col items-center">
                <TrendingUp className="w-5 h-5 text-green-600 mb-1" />
                <span className="text-[11px] font-medium text-[#4A554E]">
                  {t(language, "advance")}
                </span>
                <span className="text-sm font-bold font-mono tabular-nums text-green-600 mt-0.5">
                  {formatINR(totalAdvance)}
                </span>
                <span className="mt-2 w-6 h-1 rounded-full bg-[#4ADE80]" />
              </div>
            </div>
          </motion.section>

          {/* Card 2: Time-Series Graph + Ledger & Transactions Table + Striped Comparison */}
          <motion.section
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ ...FOLLOW_THROUGH_SPRING, delay: 0.05 }}
            className="lg:col-span-7 bg-[#FCFBF7]/95 border border-[#DCE2D9] rounded-2xl p-5 shadow-xs space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-full bg-[#2C4A3E] text-white flex items-center justify-center shrink-0">
                  <TrendingUp className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-[#1E2E27]">
                    Ledger &amp; Transactions
                  </h2>
                  <p className="text-[11px] text-[#68736C]">
                    {periodLabel} · {periodTx.length} entries
                  </p>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={SQUASH_TAP}
                onClick={handleRefresh}
                className="text-xs font-semibold text-[#C25224] hover:underline cursor-pointer"
              >
                Refresh
              </motion.button>
            </div>

            {/* Interactive Period Graph (Today / 1 Month / 6 Months / 1 Year) */}
            <div className="rounded-xl border border-[#E6EBE2] bg-[#F4F3EC] p-3.5">
              <div className="flex items-center justify-between mb-3">
                <p className="text-xs font-semibold text-[#4A554E]">
                  {periodLabel} Graph (Udhaar vs Jama)
                </p>
                {activeBucket && (
                  <p className="text-[11px] font-mono tabular-nums text-[#4A554E]">
                    {activeBucket.label}:{" "}
                    <span className="text-red-600 font-bold">
                      {formatINR(activeBucket.udhaar)}
                    </span>{" "}
                    /{" "}
                    <span className="text-green-600 font-bold">
                      {formatINR(activeBucket.jama)}
                    </span>
                  </p>
                )}
              </div>

              <div className="h-32 flex items-end gap-1.5 sm:gap-2">
                {buckets.map((b, idx) => {
                  const uH = Math.max(
                    b.udhaar > 0 ? 10 : 3,
                    Math.round((b.udhaar / maxBucketValue) * 100)
                  );
                  const jH = Math.max(
                    b.jama > 0 ? 10 : 3,
                    Math.round((b.jama / maxBucketValue) * 100)
                  );
                  const isActive = activeBucket?.key === b.key;

                  return (
                    <motion.button
                      key={`${period}-${b.key}`}
                      type="button"
                      whileTap={SQUASH_TAP}
                      onClick={() => setSelectedBucketKey(b.key)}
                      className={`flex-1 h-full flex flex-col justify-end items-center rounded-lg px-0.5 py-1 transition-colors cursor-pointer ${
                        isActive ? "bg-[#E8EFE9] ring-1 ring-[#C6D4C8]" : "hover:bg-[#FCFBF7]/80"
                      }`}
                    >
                      <div className="w-full flex-1 flex items-end justify-center gap-0.5 sm:gap-1 pb-1">
                        <motion.div
                          title={`Udhaar: ${formatINR(b.udhaar)}`}
                          initial={{ scaleY: 0.1, opacity: 0.5 }}
                          animate={{ scaleY: 1, opacity: 1 }}
                          transition={{ ...SNAPPY_SPRING, delay: idx * 0.025 }}
                          style={{ height: `${uH}%`, transformOrigin: "bottom" }}
                          className="w-2.5 sm:w-3.5 rounded-t bg-red-500"
                        />
                        <motion.div
                          title={`Jama: ${formatINR(b.jama)}`}
                          initial={{ scaleY: 0.1, opacity: 0.5 }}
                          animate={{ scaleY: 1, opacity: 1 }}
                          transition={{ ...SNAPPY_SPRING, delay: idx * 0.025 + 0.03 }}
                          style={{ height: `${jH}%`, transformOrigin: "bottom" }}
                          className="w-2.5 sm:w-3.5 rounded-t bg-[#4ADE80] border border-green-500/40"
                        />
                      </div>
                      <span className="text-[10px] font-medium text-[#4A554E] truncate max-w-full">
                        {b.label}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* 3-Row Breakdown Table matching screenshot */}
            <div className="text-xs">
              <div className="grid grid-cols-12 pb-2 border-b border-[#E6EBE2] text-[#68736C] font-medium">
                <span className="col-span-6">Category</span>
                <span className="col-span-3 text-right">Share</span>
                <span className="col-span-3 text-right">Amount</span>
              </div>

              <div className="divide-y divide-[#E6EBE2]">
                <div className="grid grid-cols-12 py-2.5 items-center">
                  <span className="col-span-6 font-semibold text-[#1E2E27]">
                    Due Payment (Market Baaki)
                  </span>
                  <span className="col-span-3 text-right font-mono tabular-nums text-red-600 font-semibold">
                    {dueShare}%
                  </span>
                  <span className="col-span-3 text-right font-mono tabular-nums font-bold text-red-600">
                    {formatINR(totalMarketDue)}
                  </span>
                </div>

                <div className="grid grid-cols-12 py-2.5 items-center">
                  <span className="col-span-6 font-semibold text-[#1E2E27]">
                    Jama Received ({periodLabel})
                  </span>
                  <span className="col-span-3 text-right font-mono tabular-nums text-[#4A554E]">
                    {jamaShare}%
                  </span>
                  <span className="col-span-3 text-right font-mono tabular-nums font-bold text-[#1E2E27]">
                    {formatINR(periodJama)}
                  </span>
                </div>

                <div className="grid grid-cols-12 py-2.5 items-center">
                  <span className="col-span-6 font-semibold text-[#1E2E27]">
                    Advance ({advanceCustomersCount} cust)
                  </span>
                  <span className="col-span-3 text-right font-mono tabular-nums text-green-600 font-semibold">
                    {advanceShare}%
                  </span>
                  <span className="col-span-3 text-right font-mono tabular-nums font-bold text-green-600">
                    {formatINR(totalAdvance)}
                  </span>
                </div>
              </div>
            </div>

            {/* Bottom Comparison Bars matching screenshot bottom section */}
            <div className="pt-3 border-t border-[#E6EBE2] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-[#1E2E27] truncate">
                    {activeCompare.title}
                  </h3>
                  <p className="text-[11px] text-[#68736C] truncate">
                    {activeCompare.subtitle}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <motion.button
                    type="button"
                    whileTap={SQUASH_TAP}
                    aria-label="Previous account"
                    onClick={() =>
                      setCompareIndex((prev) =>
                        prev === 0 ? compareEntities.length - 1 : prev - 1
                      )
                    }
                    className="w-8 h-8 rounded-full border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-[#2C4A3E] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={SQUASH_TAP}
                    aria-label="Next account"
                    onClick={() =>
                      setCompareIndex((prev) => (prev + 1) % compareEntities.length)
                    }
                    className="w-8 h-8 rounded-full bg-[#2C4A3E] hover:bg-[#233B31] text-white flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </motion.button>
                </div>
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={`compare-${safeCompareIdx}`}
                  variants={POSE_STAGE_VARIANTS}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                  className="grid grid-cols-12 gap-3 items-end"
                >
                  <div className="col-span-4">
                    <p
                      className={`text-lg font-bold font-mono tabular-nums ${
                        activeCompare.netBalance > 0
                          ? "text-red-600"
                          : activeCompare.netBalance < 0
                          ? "text-green-600"
                          : "text-[#1E2E27]"
                      }`}
                    >
                      {formatINR(activeCompare.netBalance)}
                    </p>
                    <p
                      className={`text-[11px] font-semibold ${
                        activeCompare.netBalance > 0
                          ? "text-red-600"
                          : activeCompare.netBalance < 0
                          ? "text-green-600"
                          : "text-[#68736C]"
                      }`}
                    >
                      {activeCompare.netBalance > 0
                        ? t(language, "due")
                        : activeCompare.netBalance < 0
                        ? t(language, "advance")
                        : t(language, "settled")}
                    </p>
                    {activeCompare.customerId && (
                      <motion.button
                        type="button"
                        whileTap={SQUASH_TAP}
                        onClick={() => onSelectCustomer(activeCompare.customerId!)}
                        className="mt-2 px-3 py-1 rounded-full border border-[#C6D4C8] bg-[#E8EFE9] hover:bg-[#DDE6DE] text-[11px] font-semibold text-[#2C4A3E] cursor-pointer"
                      >
                        Details
                      </motion.button>
                    )}
                  </div>

                  {/* Light Green Striped Advance/Jama Block */}
                  <div className="col-span-4 space-y-1.5">
                    <p className="text-xs font-bold font-mono tabular-nums text-green-600">
                      {formatINR(activeCompare.jamaSum)}
                    </p>
                    <p className="text-[11px] text-slate-500">Advance / Jama</p>
                    <div className="flex justify-end">
                      <span className="px-1.5 py-0.5 rounded bg-green-100 text-green-700 text-[10px] font-bold font-mono tabular-nums">
                        +{jamaPct}%
                      </span>
                    </div>
                    <motion.div
                      initial={{ scaleX: 0.15 }}
                      animate={{ scaleX: 1 }}
                      transition={FOLLOW_THROUGH_SPRING}
                      className="h-6 rounded-md border border-green-400/60 origin-left"
                      style={{
                        background:
                          "repeating-linear-gradient(135deg, #BBF7D0 0px, #BBF7D0 4px, #86EFAC 4px, #86EFAC 8px)",
                      }}
                    />
                  </div>

                  {/* Red Due Payment Block */}
                  <div className="col-span-4 space-y-1.5">
                    <p className="text-xs font-bold font-mono tabular-nums text-red-600">
                      {formatINR(activeCompare.udhaarSum)}
                    </p>
                    <p className="text-[11px] text-slate-500">Due Payment</p>
                    <div className="flex justify-end">
                      <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-bold font-mono tabular-nums">
                        {duePct}%
                      </span>
                    </div>
                    <motion.div
                      initial={{ scaleX: 0.15 }}
                      animate={{ scaleX: 1 }}
                      transition={FOLLOW_THROUGH_SPRING}
                      className="h-6 rounded-md border border-red-700/30 origin-left"
                      style={{
                        background:
                          "repeating-linear-gradient(135deg, #DC2626 0px, #DC2626 4px, #EF4444 4px, #EF4444 8px)",
                      }}
                    />
                  </div>
                </motion.div>
              </AnimatePresence>

              <div className="flex items-center justify-between pt-2 text-[11px] font-medium text-[#4A554E]">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#4ADE80] inline-block" />
                  <span>Advance / Jama (Light Green)</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
                  <span>Due Payment (Red)</span>
                </span>
              </div>
            </div>
          </motion.section>
        </div>

        {/* High Udhaar Customers (>= ₹10,000) Section */}
        <section className="bg-[#FCFBF7]/95 border border-[#DCE2D9] rounded-2xl overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 border-b border-[#E6EBE2] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <h2 className="text-sm font-bold text-[#1E2E27]">
                ₹10,000+ High Udhaar Customers ({highDueCustomers.length})
              </h2>
            </div>
            <span className="text-xs font-semibold text-red-600">
              Limit Alert
            </span>
          </div>

          {highDueCustomers.length === 0 ? (
            <div className="px-5 py-6 text-center text-xs text-[#68736C]">
              Abhi kisi bhi customer ka ₹10,000 ya usse zyada udhaar nahi hai.
            </div>
          ) : (
            <div className="divide-y divide-[#E6EBE2]">
              {highDueCustomers.map(({ customer, balance }) => {
                const msg = buildWhatsAppMessage({
                  template: reminderTemplate,
                  shopName: shop.shopName,
                  customer,
                  amount: balance,
                  oldBalance: balance,
                  newBalance: balance,
                });
                return (
                  <div
                    key={customer.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-red-50/40"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectCustomer(customer.id)}
                      className="min-w-0 text-left flex-1 cursor-pointer"
                    >
                      <p className="text-sm font-bold text-[#1E2E27] truncate">
                        {customer.name} ·{" "}
                        <span className="font-mono text-xs text-[#68736C]">
                          {customer.uniqueId}
                        </span>
                      </p>
                      <p className="text-xs text-[#68736C] truncate">
                        {t(language, "fatherPrefix")} {customer.fatherName}
                        {customer.mobile ? ` · +91 ${customer.mobile}` : ""}
                      </p>
                    </button>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <p className="text-sm font-bold font-mono tabular-nums text-red-600">
                          {formatINR(balance)}
                        </p>
                        <p className="text-[11px] font-semibold text-red-600">
                          {t(language, "due")}
                        </p>
                      </div>
                      {customer.mobile && (
                        <a
                          href={buildWhatsAppUrl(customer.mobile, msg)}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Send WhatsApp reminder to ${customer.name}`}
                          className="min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Remind</span>
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </motion.div>
  );
};
