import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  Crown,
  Download,
  Landmark,
  Loader2,
  Lock,
  MessageCircle,
  QrCode,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import ownerQrAsset from "../assets/owner-qr.webp";
import {
  ShopLedgerState,
  ShopProfile,
  SubscriptionPlanId,
} from "../types/ledger";
import {
  ANTICIPATION_HOVER,
  ARC_MODAL_VARIANTS,
  SQUASH_TAP,
  STAGED_BACKDROP,
} from "../utils/motionPresets";
import { downloadSubscriptionReceiptPdf } from "../utils/pdfStatement";

interface RazorpayCheckoutResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: () => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

export interface PlanOption {
  id: SubscriptionPlanId;
  label: string;
  durationLabel: string;
  months: number;
  days: number;
  amountInr: number;
  amountPaise: number;
  title: string;
  badge?: string;
}

const DEFAULT_PLANS: PlanOption[] = [
  {
    id: "2m",
    label: "2 Months",
    durationLabel: "2 Months (60 Days)",
    months: 2,
    days: 60,
    amountInr: 100,
    amountPaise: 10000,
    title: "2 Months Unlimited (₹100)",
  },
  {
    id: "4m",
    label: "4 Months",
    durationLabel: "4 Months (120 Days)",
    months: 4,
    days: 120,
    amountInr: 200,
    amountPaise: 20000,
    title: "4 Months Unlimited (₹200)",
  },
  {
    id: "6m",
    label: "6 Months",
    durationLabel: "6 Months (180 Days)",
    months: 6,
    days: 180,
    amountInr: 250,
    amountPaise: 25000,
    title: "6 Months Unlimited (₹250)",
    badge: "Popular",
  },
  {
    id: "12m",
    label: "1 Year",
    durationLabel: "1 Year (365 Days)",
    months: 12,
    days: 365,
    amountInr: 500,
    amountPaise: 50000,
    title: "1 Year Unlimited (₹500)",
    badge: "Best Value",
  },
];

interface BankDetails {
  accountHolder: string;
  accountNumber: string;
  ifscCode: string;
  bankName: string;
}

const DEFAULT_BANK_DETAILS: BankDetails = {
  accountHolder: "Kuldeep Singh",
  accountNumber: "365810001978",
  ifscCode: "BARB0SWAROO",
  bankName: "Bank of Baroda",
};

interface SubscriptionConfig {
  freeEntryLimit: number;
  planPriceInr: number;
  planDays: number;
  plans?: PlanOption[];
  razorpayEnabled: boolean;
  razorpayKeyId: string | null;
  ownerUpiConfigured: boolean;
  ownerUpiName: string;
  staticQrUrl: string | null;
  bankDetails?: BankDetails;
}

interface CreateOrderResponse {
  ok: boolean;
  mode: "razorpay" | "upi";
  keyId?: string;
  orderId?: string;
  planId: SubscriptionPlanId;
  planName: string;
  amountPaise: number;
  amountInr: number;
  planDays: number;
  shopName: string;
  txRef: string;
  qrDataUrl: string | null;
  staticQrUrl: string | null;
  upiLinks: {
    gpay: string;
    phonepe: string;
    paytm: string;
    generic: string;
  } | null;
}

interface SubscriptionModalProps {
  shop: ShopProfile;
  totalEntriesUsed: number;
  limitReached: boolean;
  isOnline: boolean;
  onPlanUpdated: (updatedLedger: ShopLedgerState) => void;
  onClose: () => void;
}

function isSafeUpiUri(uri?: string | null): uri is string {
  if (!uri) return false;
  return /^(upi|tez|phonepe|paytmmp):\/\//i.test(uri.trim());
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(false);
      return;
    }
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(Boolean(window.Razorpay)), {
        once: true,
      });
      existing.addEventListener("error", () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export const SubscriptionModal: React.FC<SubscriptionModalProps> = ({
  shop,
  totalEntriesUsed,
  limitReached,
  isOnline,
  onPlanUpdated,
  onClose,
}) => {
  const [config, setConfig] = useState<SubscriptionConfig | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<SubscriptionPlanId>(
    shop.subscription?.pendingPlanId || shop.subscription?.planId || "2m"
  );
  const [order, setOrder] = useState<CreateOrderResponse | null>(null);
  const [loadingOrder, setLoadingOrder] = useState(true);
  const [showOnlineOptions, setShowOnlineOptions] = useState(false);
  const [awaitingAutoVerify, setAwaitingAutoVerify] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [verifyingRzp, setVerifyingRzp] = useState(false);
  const [downloadingReceipt, setDownloadingReceipt] = useState(false);

  const [utr, setUtr] = useState(shop.subscription?.pendingUtr || "");
  const [submittingUtr, setSubmittingUtr] = useState(false);
  const [showOwnerVerify, setShowOwnerVerify] = useState(false);
  const [ownerPasscode, setOwnerPasscode] = useState("");
  const [ownerVerifying, setOwnerVerifying] = useState(false);
  const [justActivated, setJustActivated] = useState(false);
  const [copiedField, setCopiedField] = useState<"account" | "ifsc" | null>(null);

  const [notice, setNotice] = useState<{
    type: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const plans = useMemo(
    () => (config?.plans && config.plans.length > 0 ? config.plans : DEFAULT_PLANS),
    [config?.plans]
  );

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) || plans[0],
    [plans, selectedPlanId]
  );

  const isPlanActive =
    shop.subscription?.status === "ACTIVE" &&
    Boolean(shop.subscription?.expiresAt) &&
    new Date(shop.subscription!.expiresAt!).getTime() > Date.now();

  const isPendingVerification =
    shop.subscription?.status === "PENDING_VERIFICATION" && !isPlanActive;

  const freeLimit = config?.freeEntryLimit ?? 100;
  const freeRemaining = Math.max(0, freeLimit - totalEntriesUsed);
  const progressPct = Math.min(100, Math.round((totalEntriesUsed / freeLimit) * 100));

  const checkSubscriptionStatus = useCallback(
    async (silent = false) => {
      if (!isOnline) return;
      if (!silent) setCheckingStatus(true);
      try {
        const res = await fetch(
          `/api/subscription/status/${encodeURIComponent(shop.mobile)}`
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok: boolean;
          subscriptionActive?: boolean;
          data?: ShopLedgerState;
        };
        if (json.ok && json.data) {
          if (json.subscriptionActive) {
            setAwaitingAutoVerify(false);
            setJustActivated(true);
            setNotice({
              type: "success",
              text: `Payment Confirm Ho Gaya! ${json.data.shop.subscription?.planName || "Plan"} activate ho gaya hai. Neeche aapki receipt taiyar hai.`,
            });
            onPlanUpdated(json.data);
          } else {
            onPlanUpdated(json.data);
          }
        }
      } catch {
        // ignore transient network error while polling
      } finally {
        if (!silent) setCheckingStatus(false);
      }
    },
    [isOnline, onPlanUpdated, shop.mobile]
  );

  // Load config once & preload Razorpay checkout script if enabled
  useEffect(() => {
    let active = true;
    fetch("/api/subscription/config")
      .then(async (r) => (r.ok ? ((await r.json()) as SubscriptionConfig) : null))
      .then((cfg) => {
        if (cfg && active) {
          setConfig(cfg);
          if (cfg.razorpayEnabled) {
            loadRazorpayCheckoutScript();
          }
        }
      })
      .catch(() => {
        // default fallback plans remain active
      });
    return () => {
      active = false;
    };
  }, []);

  // Create/refresh order whenever selected plan changes
  useEffect(() => {
    let active = true;
    async function prepareOrder() {
      if (!isOnline || isPlanActive) {
        setLoadingOrder(false);
        return;
      }
      setLoadingOrder(true);
      try {
        const orderRes = await fetch("/api/subscription/create-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mobile: shop.mobile,
            planId: selectedPlan.id,
            amountInr: selectedPlan.amountInr,
            shopProfile: {
              id: shop.id,
              mobile: shop.mobile,
              shopName: shop.shopName,
              shopkeeperName: shop.shopkeeperName,
              shopAddress: shop.shopAddress,
              language: shop.language,
              totalEntriesCreated: shop.totalEntriesCreated,
              subscription: shop.subscription,
              createdAt: shop.createdAt,
            },
          }),
        });
        if (orderRes.ok && active) {
          const orderJson = (await orderRes.json()) as CreateOrderResponse;
          setOrder(orderJson);
        }
      } catch {
        if (active) {
          setNotice({
            type: "error",
            text: "Order reference load nahi hua, par aap neeche QR par pay kar sakte hain.",
          });
        }
      } finally {
        if (active) setLoadingOrder(false);
      }
    }
    prepareOrder();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, isPlanActive, selectedPlan.id, selectedPlan.amountInr, shop.mobile]);

  // Auto-verify automatically when returning from UPI app or awaiting webhook/owner approval
  useEffect(() => {
    if (!awaitingAutoVerify && !isPendingVerification) return;

    function handleReturn() {
      if (document.visibilityState === "visible") {
        checkSubscriptionStatus(true);
      }
    }

    window.addEventListener("focus", handleReturn);
    document.addEventListener("visibilitychange", handleReturn);
    const intervalId = window.setInterval(() => {
      checkSubscriptionStatus(true);
    }, 4000);

    return () => {
      window.removeEventListener("focus", handleReturn);
      document.removeEventListener("visibilitychange", handleReturn);
      window.clearInterval(intervalId);
    };
  }, [awaitingAutoVerify, checkSubscriptionStatus, isPendingVerification]);

  async function handleRazorpayPay(preferredApp?: "qr" | "gpay" | "phonepe" | "paytm" | "upi") {
    if (!order?.orderId || !order?.keyId) {
      setNotice({
        type: "info",
        text: "Direct QR scan karke ₹" + selectedPlan.amountInr + " pay karein aur neeche 12-digit UTR number daalein.",
      });
      return;
    }

    setVerifyingRzp(true);
    setNotice(null);
    const loaded = await loadRazorpayCheckoutScript();
    if (!loaded || !window.Razorpay) {
      setVerifyingRzp(false);
      setNotice({
        type: "error",
        text: "Razorpay checkout load nahi hua. Neeche Owner QR scan karke pay karein.",
      });
      return;
    }

    const rzp = new window.Razorpay({
      key: order.keyId,
      amount: order.amountPaise,
      currency: "INR",
      name: "BahiVoice Khata",
      description: `${selectedPlan.title} (${shop.shopName})`,
      order_id: order.orderId,
      prefill: {
        name: shop.shopkeeperName,
        contact: `+91${shop.mobile}`,
      },
      notes: {
        preferredApp: preferredApp || "qr",
        shopMobile: shop.mobile,
        planId: selectedPlan.id,
      },
      theme: {
        color: "#173B2D",
      },
      modal: {
        ondismiss: () => {
          setVerifyingRzp(false);
          checkSubscriptionStatus(true);
        },
      },
      handler: async (response: RazorpayCheckoutResponse) => {
        try {
          const verifyRes = await fetch("/api/subscription/verify-razorpay", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mobile: shop.mobile,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            }),
          });
          const verifyJson = (await verifyRes.json().catch(() => ({}))) as {
            ok?: boolean;
            data?: ShopLedgerState;
            error?: string;
          };
          if (verifyRes.ok && verifyJson.ok && verifyJson.data) {
            setJustActivated(true);
            setNotice({
              type: "success",
              text: `Payment Auto-Verified! ${selectedPlan.title} activate ho gaya hai. Receipt neeche dekhein.`,
            });
            onPlanUpdated(verifyJson.data);
          } else {
            setNotice({
              type: "error",
              text: verifyJson.error || "Payment verify nahi ho paya.",
            });
          }
        } catch {
          setNotice({
            type: "error",
            text: "Verification mein network error aaya. Check Status dabayein.",
          });
        } finally {
          setVerifyingRzp(false);
        }
      },
    });

    rzp.on("payment.failed", () => {
      setVerifyingRzp(false);
      setNotice({
        type: "error",
        text: "Payment fail ya cancel ho gaya. Dobara koshish karein.",
      });
    });

    rzp.open();
  }

  async function handleSubmitUtr(e: React.FormEvent) {
    e.preventDefault();
    const cleanUtr = utr.trim().toUpperCase();
    if (!/^[A-Z0-9]{10,24}$/.test(cleanUtr)) {
      setNotice({
        type: "error",
        text: "Valid 12-digit UPI UTR / Transaction ID dalein (GPay/PhonePe receipt se).",
      });
      return;
    }
    setSubmittingUtr(true);
    setNotice(null);
    try {
      const res = await fetch("/api/subscription/submit-utr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mobile: shop.mobile,
          utr: cleanUtr,
          txRef: order?.txRef,
          planId: selectedPlan.id,
          amountInr: selectedPlan.amountInr,
          shopProfile: shop,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: ShopLedgerState;
        error?: string;
      };
      if (res.ok && json.ok && json.data) {
        onPlanUpdated(json.data);
        setAwaitingAutoVerify(true);
        setNotice({
          type: "info",
          text: `UTR (${cleanUtr}) submit ho gaya! Payment verify hote hi apne aap confirm होकर receipt khul jayegi.`,
        });
      } else {
        setNotice({
          type: "error",
          text: json.error || "UTR save nahi ho paya.",
        });
      }
    } catch {
      setNotice({
        type: "error",
        text: "Network error — UTR submit nahi ho paya.",
      });
    } finally {
      setSubmittingUtr(false);
    }
  }

  async function handleOwnerApprove(e: React.FormEvent) {
    e.preventDefault();
    if (!ownerPasscode.trim()) return;
    setOwnerVerifying(true);
    setNotice(null);
    try {
      const res = await fetch("/api/subscription/owner-verify-utr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mobile: shop.mobile,
          passcode: ownerPasscode.trim(),
          planId: selectedPlan.id,
          amountInr: selectedPlan.amountInr,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: ShopLedgerState;
        error?: string;
      };
      if (res.ok && json.ok && json.data) {
        setOwnerPasscode("");
        setShowOwnerVerify(false);
        setJustActivated(true);
        setNotice({
          type: "success",
          text: `Verified! ${json.data.shop.subscription?.planName || selectedPlan.title} activate ho gaya hai. Receipt neeche dekhein.`,
        });
        onPlanUpdated(json.data);
      } else {
        setNotice({
          type: "error",
          text: json.error || "Owner passcode galat hai.",
        });
      }
    } catch {
      setNotice({
        type: "error",
        text: "Verification request failed.",
      });
    } finally {
      setOwnerVerifying(false);
    }
  }

  const qrImageSrc =
    order?.staticQrUrl || config?.staticQrUrl || order?.qrDataUrl || ownerQrAsset;
  const upiLinks = order?.upiLinks || null;
  const bankDetails = config?.bankDetails || DEFAULT_BANK_DETAILS;

  function handleCopyBankField(field: "account" | "ifsc", value: string) {
    navigator.clipboard?.writeText(value).then(() => {
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    });
  }

  const activeSub = shop.subscription;
  const receiptNo =
    activeSub?.receiptNo ||
    `RCP-${(activeSub?.paymentId || activeSub?.activatedAt || shop.mobile).toString().slice(-8).toUpperCase()}`;
  const activatedAtIso = activeSub?.activatedAt || new Date().toISOString();
  const expiresAtIso = activeSub?.expiresAt || new Date().toISOString();

  const expiresFormatted = activeSub?.expiresAt
    ? new Date(activeSub.expiresAt).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : null;

  const activatedFormatted = activeSub?.activatedAt
    ? new Date(activeSub.activatedAt).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : null;

  async function handleDownloadReceipt() {
    if (!activeSub) return;
    setDownloadingReceipt(true);
    try {
      await downloadSubscriptionReceiptPdf({
        shop,
        receiptNo,
        planName: activeSub.planName,
        amountInr: activeSub.amountInr,
        paymentId: activeSub.paymentId || activeSub.orderId || "Verified",
        activatedAt: activatedAtIso,
        expiresAt: expiresAtIso,
        verifiedBy: activeSub.verifiedBy,
      });
    } finally {
      setDownloadingReceipt(false);
    }
  }

  function handleShareReceiptWhatsApp() {
    if (!activeSub) return;
    const msg = [
      `✅ *BahiVoice Khata — Payment Confirmation Receipt*`,
      `Receipt No: ${receiptNo}`,
      `Shop: ${shop.shopName} (+91 ${shop.mobile})`,
      `Pack: ${activeSub.planName}`,
      `Amount Paid: ₹${activeSub.amountInr}`,
      `Payment / UTR: ${activeSub.paymentId || "Verified"}`,
      `Valid Till: ${expiresFormatted || "-"}`,
      `Status: ACTIVE (Unlimited Entries)`,
    ].join("\n");
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
  }

  return (
    <motion.div
      variants={STAGED_BACKDROP}
      initial="hidden"
      animate="visible"
      exit="exit"
      className="fixed inset-0 z-[70] bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        variants={ARC_MODAL_VARIANTS}
        initial="hidden"
        animate="visible"
        exit="exit"
        className="w-full max-w-lg bg-[#FCFBF7] rounded-t-3xl sm:rounded-2xl border border-[#DCE2D9] p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto space-y-4"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-11 h-11 rounded-xl bg-[#173B2D] text-white flex items-center justify-center shadow-sm shrink-0">
              <Crown className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#1E2E27]">
                BahiVoice Khata Packs
              </h2>
              <p className="text-xs text-[#4A554E]">
                100 Entries Free · Uske baad apni pasand ka pack chunein
              </p>
            </div>
          </div>
          <motion.button
            type="button"
            whileTap={SQUASH_TAP}
            onClick={onClose}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#F4F3EC] text-[#4A554E] hover:bg-[#E8EFE9] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </motion.button>
        </div>

        {/* Notice Banner */}
        {notice && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs font-medium border flex items-start gap-2 ${
              notice.type === "success"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : notice.type === "error"
                ? "bg-red-50 border-red-200 text-red-700"
                : "bg-[#E8EFE9] border-[#C6D4C8] text-[#2C4A3E]"
            }`}
          >
            {notice.type === "success" && (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* Active Plan + Official Payment Receipt */}
        {isPlanActive && activeSub ? (
          <div className="space-y-3.5">
            <div className="rounded-2xl bg-emerald-50 border border-emerald-300 p-4 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-emerald-900">
                    {justActivated ? "Payment Confirmed & Pack Active!" : activeSub.planName}
                  </p>
                  <p className="text-xs text-emerald-700 mt-0.5">
                    Valid till {expiresFormatted} · Total entries: {totalEntriesUsed}
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold shrink-0">
                ACTIVE
              </span>
            </div>

            {/* Official Confirmation Receipt Card */}
            <div className="rounded-2xl border-2 border-[#173B2D]/20 bg-white overflow-hidden shadow-sm">
              <div className="bg-[#173B2D] px-4 py-3 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-emerald-300" />
                  <span className="text-xs font-bold tracking-wide uppercase">
                    Payment Confirmation Receipt
                  </span>
                </div>
                <span className="text-[10px] font-mono bg-white/15 px-2 py-0.5 rounded">
                  PAID
                </span>
              </div>

              <div className="p-4 space-y-2 text-xs">
                <div className="flex justify-between gap-2 py-1 border-b border-[#EEF2EC]">
                  <span className="text-[#68736C]">Receipt No.</span>
                  <span className="font-mono font-bold text-[#1E2E27]">{receiptNo}</span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-[#EEF2EC]">
                  <span className="text-[#68736C]">Shop Name</span>
                  <span className="font-bold text-[#1E2E27] text-right">{shop.shopName}</span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-[#EEF2EC]">
                  <span className="text-[#68736C]">Mobile</span>
                  <span className="font-mono font-semibold text-[#1E2E27]">+91 {shop.mobile}</span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-[#EEF2EC]">
                  <span className="text-[#68736C]">Selected Pack</span>
                  <span className="font-bold text-[#173B2D] text-right">{activeSub.planName}</span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-[#EEF2EC]">
                  <span className="text-[#68736C]">Amount Paid</span>
                  <span className="font-mono font-bold text-emerald-700">
                    ₹{activeSub.amountInr}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-[#EEF2EC]">
                  <span className="text-[#68736C]">Payment / UTR ID</span>
                  <span className="font-mono text-[#1E2E27]">
                    {activeSub.paymentId || activeSub.orderId || "Verified"}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-[#EEF2EC]">
                  <span className="text-[#68736C]">Activated On</span>
                  <span className="font-medium text-[#1E2E27]">{activatedFormatted || "-"}</span>
                </div>
                <div className="flex justify-between gap-2 py-1">
                  <span className="text-[#68736C]">Valid Till</span>
                  <span className="font-bold text-[#173B2D]">{expiresFormatted || "-"}</span>
                </div>
              </div>

              <div className="px-4 pb-4 pt-1 grid grid-cols-2 gap-2">
                <motion.button
                  type="button"
                  whileTap={SQUASH_TAP}
                  disabled={downloadingReceipt}
                  onClick={handleDownloadReceipt}
                  className="h-10 rounded-xl bg-[#173B2D] hover:bg-[#0F2A20] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {downloadingReceipt ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>Download Receipt PDF</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={SQUASH_TAP}
                  onClick={handleShareReceiptWhatsApp}
                  className="h-10 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Share WhatsApp</span>
                </motion.button>
              </div>
            </div>

            <motion.button
              type="button"
              whileTap={SQUASH_TAP}
              onClick={onClose}
              className="w-full h-11 rounded-xl bg-[#D94E1F] hover:bg-[#B83E14] text-white text-sm font-bold cursor-pointer shadow-sm"
            >
              Khata Shuru Karein →
            </motion.button>
          </div>
        ) : (
          <>
            {/* 100 Free Entries Progress */}
            <div
              className={`rounded-2xl border p-4 space-y-2 ${
                limitReached
                  ? "bg-red-50 border-red-200"
                  : "bg-[#E8EFE9] border-[#C6D4C8]"
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold">
                <span className={limitReached ? "text-red-800" : "text-[#2C4A3E]"}>
                  {limitReached
                    ? "100 Free Entries Puri Ho Gayi Hain!"
                    : `Free Trial: ${totalEntriesUsed} / ${freeLimit} Entries Used`}
                </span>
                <span
                  className={`font-mono ${
                    limitReached ? "text-red-700" : "text-[#2C4A3E]"
                  }`}
                >
                  {limitReached ? "0 Left" : `${freeRemaining} Free Left`}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-white/85 overflow-hidden border border-[#DCE2D9]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    limitReached ? "bg-red-600" : "bg-[#173B2D]"
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p
                className={`text-[11px] ${
                  limitReached ? "text-red-700 font-medium" : "text-[#4A554E]"
                }`}
              >
                {limitReached
                  ? "Nayi entry add karne ke liye neeche se apna pack chunein aur QR par pay karein. Confirm hote hi receipt milegi aur app khul jayega."
                  : "Har user ko 100 entries bilkul free hain. Uske baad neeche diye saste packs mein se ek chunein."}
              </p>
            </div>

            {/* 4 Subscription Pack Selector */}
            <div className="space-y-2">
              <p className="text-xs font-bold text-[#1E2E27]">
                1. Apna Pack Chunein:
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                {plans.map((plan) => {
                  const selected = plan.id === selectedPlan.id;
                  return (
                    <motion.button
                      key={plan.id}
                      type="button"
                      whileTap={SQUASH_TAP}
                      onClick={() => setSelectedPlanId(plan.id)}
                      className={`relative rounded-xl border p-3 text-left transition-all cursor-pointer ${
                        selected
                          ? "bg-[#173B2D] border-[#173B2D] text-white shadow-md"
                          : "bg-white border-[#DCE2D9] text-[#1E2E27] hover:border-[#173B2D]/40"
                      }`}
                    >
                      {plan.badge && (
                        <span
                          className={`absolute -top-2 right-2.5 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wide ${
                            selected
                              ? "bg-[#D94E1F] text-white"
                              : "bg-[#FAF0EA] text-[#C25224] border border-[#E9C8B6]"
                          }`}
                        >
                          {plan.badge}
                        </span>
                      )}
                      <div className="text-[11px] font-semibold opacity-85">
                        {plan.label}
                      </div>
                      <div className="text-xl font-extrabold font-mono mt-0.5">
                        ₹{plan.amountInr}
                      </div>
                      <div
                        className={`text-[10px] mt-0.5 ${
                          selected ? "text-emerald-100" : "text-[#68736C]"
                        }`}
                      >
                        {plan.days} Days Unlimited
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* Pending Verification Banner */}
            {isPendingVerification && (
              <div className="rounded-xl bg-[#FAF0EA] border border-[#E9C8B6] p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Clock className="w-4 h-4 text-[#C25224] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#9A3D17]">
                      Auto-Confirm Check · ₹{shop.subscription?.amountInr || selectedPlan.amountInr} · UTR {shop.subscription?.pendingUtr}
                    </p>
                    <p className="text-[11px] text-[#9A3D17]/85 mt-0.5">
                      Har 4 second mein auto-check ho raha hai. Confirm hote hi receipt mil jayegi.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => checkSubscriptionStatus(false)}
                  disabled={checkingStatus}
                  className="px-3 py-1.5 rounded-lg bg-[#C25224] text-white text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${checkingStatus ? "animate-spin" : ""}`}
                  />
                  <span>Check</span>
                </button>
              </div>
            )}

            {/* 2A. Instant Auto-Verify via Razorpay (UPI QR + GPay + PhonePe + Paytm) */}
            {config?.razorpayEnabled && (
              <div className="rounded-2xl border-2 border-[#173B2D] bg-[#E8EFE9] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#173B2D] flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#D94E1F]" />
                    <span>2. Instant Auto-Verify Payment (1 Second Mein Unlock)</span>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#173B2D] text-white text-[9px] font-bold uppercase">
                    Recommended
                  </span>
                </div>
                <p className="text-[11px] text-[#2C4A3E]">
                  Is button par click karne par Razorpay khulega jismein{" "}
                  <span className="font-bold">UPI QR Code, GPay, PhonePe, Paytm, Card</span> sab milega. Payment hote hi pack aur receipt{" "}
                  <span className="font-bold">automatically</span> chalu ho jayenge.
                </p>
                <motion.button
                  type="button"
                  whileHover={ANTICIPATION_HOVER}
                  whileTap={SQUASH_TAP}
                  disabled={verifyingRzp || loadingOrder || !order?.orderId}
                  onClick={() => handleRazorpayPay("qr")}
                  className="w-full h-11 rounded-xl bg-[#D94E1F] hover:bg-[#B83E14] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                >
                  {verifyingRzp || loadingOrder ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <QrCode className="w-4 h-4" />
                  )}
                  <span>
                    {verifyingRzp
                      ? "Verifying Payment..."
                      : loadingOrder
                      ? "Preparing Razorpay..."
                      : `Pay ₹${selectedPlan.amountInr} (UPI QR / GPay / PhonePe)`}
                  </span>
                </motion.button>
              </div>
            )}

            {/* 2B. Scan & Pay Owner QR + Direct Bank Transfer */}
            <div className="rounded-2xl border border-[#DCE2D9] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#1E2E27] flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-[#173B2D]" />
                  <span>
                    {config?.razorpayEnabled
                      ? `Ya Direct Owner QR / Bank Transfer ₹${selectedPlan.amountInr}`
                      : `2. Scan & Pay ₹${selectedPlan.amountInr} (${selectedPlan.label})`}
                  </span>
                </span>
                {order?.txRef && (
                  <span className="text-[10px] font-mono text-[#68736C]">
                    Ref: {order.txRef}
                  </span>
                )}
              </div>

              <div className="flex flex-col items-center gap-2 py-1">
                <div className="p-2 rounded-2xl border border-[#DCE2D9] bg-[#18181B] shadow-xs">
                  <img
                    src={qrImageSrc}
                    alt="Owner Google Pay QR Code"
                    onError={(e) => {
                      if (e.currentTarget.src !== ownerQrAsset) {
                        e.currentTarget.src = ownerQrAsset;
                      }
                    }}
                    className="w-52 h-52 object-contain rounded-xl"
                  />
                </div>
                <div className="text-center">
                  <p className="text-xs font-bold text-[#173B2D]">
                    GPay / PhonePe / Paytm se ₹{selectedPlan.amountInr} Scan &amp; Pay karein
                  </p>
                  <p className="text-[11px] text-[#68736C]">
                    Selected Pack: {selectedPlan.title}
                  </p>
                </div>
              </div>

              {/* Bank Account Transfer Details */}
              <div className="rounded-xl border border-[#DCE2D9] bg-[#F7FAF7] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#173B2D] flex items-center gap-1.5">
                    <Landmark className="w-3.5 h-3.5 text-[#173B2D]" />
                    <span>Direct Bank Transfer (IMPS / NEFT / UPI)</span>
                  </span>
                  <span className="text-[10px] font-semibold text-[#4A554E]">
                    {bankDetails.bankName}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#68736C]">Account Holder</span>
                    <span className="font-bold text-[#1E2E27]">
                      {bankDetails.accountHolder}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#68736C]">A/c Number</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-[#1E2E27]">
                        {bankDetails.accountNumber}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyBankField("account", bankDetails.accountNumber)
                        }
                        className="px-2 py-0.5 rounded-md bg-white border border-[#B9C9BC] text-[10px] font-bold text-[#173B2D] flex items-center gap-1 cursor-pointer hover:bg-[#E8EFE9]"
                      >
                        {copiedField === "account" ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#68736C]">IFSC Code</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-[#1E2E27]">
                        {bankDetails.ifscCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyBankField("ifsc", bankDetails.ifscCode)}
                        className="px-2 py-0.5 rounded-md bg-white border border-[#B9C9BC] text-[10px] font-bold text-[#173B2D] flex items-center gap-1 cursor-pointer hover:bg-[#E8EFE9]"
                      >
                        {copiedField === "ifsc" ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Optional Razorpay / UPI Deep Links */}
            {(config?.razorpayEnabled || upiLinks) && (
              <div className="rounded-2xl border border-[#E9C8B6] bg-[#FAF0EA] p-4 space-y-3">
                <motion.button
                  type="button"
                  whileHover={ANTICIPATION_HOVER}
                  whileTap={SQUASH_TAP}
                  onClick={() => setShowOnlineOptions((prev) => !prev)}
                  className="w-full h-11 px-4 rounded-xl bg-[#D94E1F] hover:bg-[#B83E14] text-white text-sm font-bold flex items-center justify-between shadow-sm cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <CreditCard className="w-4 h-4" />
                    <span>Direct UPI App Se Pay Karein · ₹{selectedPlan.amountInr}</span>
                  </span>
                  {showOnlineOptions ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </motion.button>

                {showOnlineOptions && (
                  <div className="space-y-2.5 pt-1">
                    {config?.razorpayEnabled && order?.orderId && (
                      <motion.button
                        type="button"
                        whileTap={SQUASH_TAP}
                        disabled={verifyingRzp}
                        onClick={() => handleRazorpayPay("upi")}
                        className="w-full h-11 rounded-xl bg-[#173B2D] hover:bg-[#0F2A20] disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {verifyingRzp ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Sparkles className="w-4 h-4" />
                        )}
                        <span>
                          {verifyingRzp
                            ? "Verifying Payment..."
                            : `Instant Auto-Verify Pay ₹${selectedPlan.amountInr}`}
                        </span>
                      </motion.button>
                    )}

                    {upiLinks && (
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { id: "gpay" as const, label: "GPay", href: upiLinks.gpay },
                          { id: "phonepe" as const, label: "PhonePe", href: upiLinks.phonepe },
                          { id: "paytm" as const, label: "Paytm", href: upiLinks.paytm },
                        ].map((appItem) =>
                          isSafeUpiUri(appItem.href) ? (
                            <a
                              key={appItem.id}
                              href={appItem.href}
                              onClick={() => {
                                setAwaitingAutoVerify(true);
                                setNotice({
                                  type: "info",
                                  text: `${appItem.label} mein ₹${selectedPlan.amountInr} Pay karein. Wapas aate hi status auto-check hoga.`,
                                });
                              }}
                              className="rounded-xl border border-[#DCE2D9] bg-white p-2.5 text-center flex flex-col items-center justify-center gap-0.5 shadow-xs text-[#173B2D] hover:bg-[#E8EFE9]"
                            >
                              <Smartphone className="w-4 h-4 mb-0.5" />
                              <span className="text-xs font-bold">{appItem.label}</span>
                              <span className="text-[10px] font-mono font-semibold">
                                ₹{selectedPlan.amountInr}
                              </span>
                            </a>
                          ) : null
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 3. UTR Submission & Auto Confirmation Check */}
            <div className="rounded-2xl border border-[#DCE2D9] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#1E2E27]">
                  3. Payment Ho Gaya? UTR Daalein (Auto-Confirm &amp; Receipt)
                </p>
                <button
                  type="button"
                  onClick={() => checkSubscriptionStatus(false)}
                  disabled={checkingStatus}
                  className="text-xs font-bold text-[#D94E1F] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${checkingStatus ? "animate-spin" : ""}`}
                  />
                  <span>Check</span>
                </button>
              </div>

              <form onSubmit={handleSubmitUtr} className="flex items-center gap-2">
                <input
                  type="text"
                  value={utr}
                  onChange={(e) => setUtr(e.target.value.toUpperCase())}
                  placeholder="12-digit UPI UTR / Ref No."
                  maxLength={24}
                  className="flex-1 h-10 px-3 rounded-xl border border-[#DCE2D9] bg-[#FCFBF7] text-xs font-mono text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#173B2D]"
                />
                <button
                  type="submit"
                  disabled={submittingUtr || !isOnline}
                  className="h-10 px-3.5 rounded-xl bg-[#173B2D] hover:bg-[#0F2A20] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  {submittingUtr ? "Saving..." : "Confirm Pay"}
                </button>
              </form>

              {/* Collapsible Owner Quick Approval */}
              <div className="pt-1 border-t border-[#E6EBE2]">
                <button
                  type="button"
                  onClick={() => setShowOwnerVerify((v) => !v)}
                  className="text-[11px] font-semibold text-[#68736C] hover:text-[#1E2E27] flex items-center gap-1 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Owner Instant Approval (Admin Passcode)</span>
                </button>

                {showOwnerVerify && (
                  <form
                    onSubmit={handleOwnerApprove}
                    className="mt-2 flex items-center gap-2"
                  >
                    <div className="relative flex-1">
                      <Lock className="w-3.5 h-3.5 text-[#68736C] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        value={ownerPasscode}
                        onChange={(e) => setOwnerPasscode(e.target.value)}
                        placeholder="Owner Admin Passcode"
                        className="w-full h-9 pl-8 pr-3 rounded-lg border border-[#DCE2D9] bg-[#FCFBF7] text-xs text-[#1E2E27]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={ownerVerifying}
                      className="h-9 px-3 rounded-lg bg-[#173B2D] hover:bg-[#0F2A20] text-white text-xs font-semibold cursor-pointer"
                    >
                      {ownerVerifying ? "..." : `Approve ₹${selectedPlan.amountInr}`}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </>
        )}
      </motion.div>
    </motion.div>
  );
};
