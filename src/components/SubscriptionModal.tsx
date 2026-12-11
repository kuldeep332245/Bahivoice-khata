import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Crown,
  Loader2,
  Lock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import { ShopLedgerState, ShopProfile } from "../types/ledger";
import {
  ANTICIPATION_HOVER,
  ARC_MODAL_VARIANTS,
  SQUASH_TAP,
  STAGED_BACKDROP,
} from "../utils/motionPresets";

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

interface SubscriptionConfig {
  freeEntryLimit: number;
  planPriceInr: number;
  planDays: number;
  razorpayEnabled: boolean;
  razorpayKeyId: string | null;
  ownerUpiConfigured: boolean;
  ownerUpiName: string;
  staticQrUrl: string | null;
}

interface CreateOrderResponse {
  ok: boolean;
  mode: "razorpay" | "upi";
  keyId?: string;
  orderId?: string;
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
  const [order, setOrder] = useState<CreateOrderResponse | null>(null);
  const [loadingOrder, setLoadingOrder] = useState(true);
  const [showOnlineOptions, setShowOnlineOptions] = useState(limitReached);
  const [awaitingAutoVerify, setAwaitingAutoVerify] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [verifyingRzp, setVerifyingRzp] = useState(false);

  const [utr, setUtr] = useState(shop.subscription?.pendingUtr || "");
  const [submittingUtr, setSubmittingUtr] = useState(false);
  const [showOwnerVerify, setShowOwnerVerify] = useState(false);
  const [ownerPasscode, setOwnerPasscode] = useState("");
  const [ownerVerifying, setOwnerVerifying] = useState(false);
  const [justActivated, setJustActivated] = useState(false);

  const [notice, setNotice] = useState<{
    type: "success" | "info" | "error";
    text: string;
  } | null>(null);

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
              text: "Payment Verified! 2-Month Plan (₹150) activate ho gaya hai. App open ho raha hai...",
            });
            onPlanUpdated(json.data);
          } else {
            onPlanUpdated(json.data);
          }
        }
      } catch {
        // ignore network hiccup during polling
      } finally {
        if (!silent) setCheckingStatus(false);
      }
    },
    [isOnline, onPlanUpdated, shop.mobile]
  );

  // Load config & prepare payment order / QR on mount
  useEffect(() => {
    let active = true;
    async function init() {
      setLoadingOrder(true);
      try {
        const cfgRes = await fetch("/api/subscription/config");
        if (cfgRes.ok && active) {
          const cfgJson = (await cfgRes.json()) as SubscriptionConfig & { ok: boolean };
          setConfig(cfgJson);
        }

        if (isOnline && !isPlanActive) {
          const orderRes = await fetch("/api/subscription/create-order", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mobile: shop.mobile }),
          });
          if (orderRes.ok && active) {
            const orderJson = (await orderRes.json()) as CreateOrderResponse;
            setOrder(orderJson);
          }
        }
      } catch {
        if (active) {
          setNotice({
            type: "error",
            text: "Payment details load nahi ho paye. Internet connection check karein.",
          });
        }
      } finally {
        if (active) setLoadingOrder(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [isOnline, isPlanActive, shop.mobile]);

  // Auto-verify automatically when returning from GPay / PhonePe / Paytm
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
    }, 6000);

    return () => {
      window.removeEventListener("focus", handleReturn);
      document.removeEventListener("visibilitychange", handleReturn);
      window.clearInterval(intervalId);
    };
  }, [awaitingAutoVerify, checkSubscriptionStatus, isPendingVerification]);

  useEffect(() => {
    if (!justActivated) return;
    const timer = window.setTimeout(() => {
      onClose();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [justActivated, onClose]);

  async function handleRazorpayPay(preferredApp?: "gpay" | "phonepe" | "paytm" | "upi") {
    if (!order?.orderId || !order?.keyId) {
      setNotice({
        type: "info",
        text: "Auto-checkout ke liye Owner QR scan karein ya Razorpay keys Secrets mein add karein.",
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
        text: "Razorpay checkout load nahi hua. Neeche diye QR / UPI options use karein.",
      });
      return;
    }

    const rzp = new window.Razorpay({
      key: order.keyId,
      amount: order.amountPaise,
      currency: "INR",
      name: "BahiVoice Khata",
      description: `2 Months Unlimited Entries (${shop.shopName})`,
      order_id: order.orderId,
      prefill: {
        name: shop.shopkeeperName,
        contact: `+91${shop.mobile}`,
      },
      notes: {
        preferredApp: preferredApp || "upi",
        shopMobile: shop.mobile,
      },
      config: {
        display: {
          blocks: {
            upi: {
              name: "Pay via GPay / PhonePe / Paytm",
              instruments: [{ method: "upi" }],
            },
          },
          sequence: ["block.upi"],
          preferences: { show_default_blocks: true },
        },
      },
      theme: {
        color: "#2C4A3E",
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
              text: "Payment Auto-Verified! Aapka 2-Month Plan activate ho gaya hai. App open ho raha hai...",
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
        text: "Valid 12-digit UPI UTR / Transaction ID dalein (payment app receipt se).",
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
          text: "UTR submit ho gaya! Owner approval milte hi app apne aap unlock ho jayega.",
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
          text: "Verified! 2-Month Plan (₹150) successfully activated. App open ho raha hai...",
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

  const qrImageSrc = order?.staticQrUrl || config?.staticQrUrl || order?.qrDataUrl || null;
  const upiLinks = order?.upiLinks || null;

  const expiresFormatted = shop.subscription?.expiresAt
    ? new Date(shop.subscription.expiresAt).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : null;

  return (
    <motion.div
      variants={STAGED_BACKDROP}
      initial="hidden"
      animate="visible"
      exit="exit"
      className="fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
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
            <div className="w-11 h-11 rounded-xl bg-[#2C4A3E] text-white flex items-center justify-center shadow-sm shrink-0">
              <Crown className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#1E2E27]">
                BahiVoice Plan · ₹150 / 2 Months
              </h2>
              <p className="text-xs text-[#4A554E]">
                100 Entries Free · Uske baad ₹150 mein 60 din unlimited entries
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

        {/* Quota / Plan Banner */}
        {isPlanActive ? (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-emerald-900">
                  2-Month Unlimited Plan Active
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
        ) : (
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
                  limitReached ? "bg-red-600" : "bg-[#2C4A3E]"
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
                ? "Nayi voice ya manual entry add karne ke liye neeche QR ya Online Payment se ₹150 pay karein. Payment hote hi app automatically khul jayega."
                : "Aap abhi free entries use kar rahe hain. Chahein to abhi ₹150 ka 2-month plan activate kar sakte hain."}
            </p>
          </div>
        )}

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

        {/* Pending Verification Banner */}
        {isPendingVerification && (
          <div className="rounded-xl bg-[#FAF0EA] border border-[#E9C8B6] p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Clock className="w-4 h-4 text-[#C25224] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#9A3D17]">
                  Verification Pending · UTR {shop.subscription?.pendingUtr}
                </p>
                <p className="text-[11px] text-[#9A3D17]/85 mt-0.5">
                  Auto-checking payment status... Confirm hote hi app unlock ho jayega.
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

        {!isPlanActive && (
          <>
            {/* 1. Scan & Pay Owner QR */}
            <div className="rounded-2xl border border-[#DCE2D9] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#1E2E27] flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-[#2C4A3E]" />
                  <span>Scan &amp; Pay Owner QR (₹150)</span>
                </span>
                {order?.txRef && (
                  <span className="text-[11px] font-mono text-[#68736C]">
                    Ref: {order.txRef}
                  </span>
                )}
              </div>

              {loadingOrder ? (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-[#68736C]">
                  <Loader2 className="w-6 h-6 animate-spin text-[#2C4A3E]" />
                  <span>Payment QR taiyar ho raha hai...</span>
                </div>
              ) : qrImageSrc ? (
                <div className="flex flex-col items-center gap-2 py-1">
                  <div className="p-2.5 rounded-2xl border border-[#DCE2D9] bg-[#FCFBF7] shadow-xs">
                    <img
                      src={qrImageSrc}
                      alt="Owner Payment QR Code"
                      className="w-48 h-48 object-contain rounded-xl"
                    />
                  </div>
                  <p className="text-xs font-semibold text-[#4A554E]">
                    {config?.ownerUpiName || "BahiVoice Khata"} · ₹150 (2 Months)
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#DCE2D9] bg-[#FCFBF7] p-5 text-center space-y-1.5">
                  <QrCode className="w-9 h-9 text-[#2C4A3E] mx-auto opacity-80" />
                  <p className="text-xs font-bold text-[#1E2E27]">
                    Owner QR Photo Abhi Add Nahi Hui Hai
                  </p>
                  <p className="text-[11px] text-[#68736C]">
                    Apna QR code photo chat mein bhejein ya Settings &gt; Secrets mein OWNER_UPI_ID add karein — turant yahan live QR aa jayega.
                  </p>
                </div>
              )}
            </div>

            {/* 2. "Online Payment" Button -> Expands GPay / PhonePe / Paytm */}
            <div className="rounded-2xl border border-[#E9C8B6] bg-[#FAF0EA] p-4 space-y-3">
              <motion.button
                type="button"
                whileHover={ANTICIPATION_HOVER}
                whileTap={SQUASH_TAP}
                onClick={() => setShowOnlineOptions((prev) => !prev)}
                className="w-full h-12 px-4 rounded-xl bg-[#C25224] hover:bg-[#A6421B] text-white text-sm font-bold flex items-center justify-between shadow-md shadow-[#C25224]/25 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4" />
                  <span>Online Payment · ₹150 Pay Karein</span>
                </span>
                {showOnlineOptions ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </motion.button>

              {showOnlineOptions && (
                <div className="space-y-2.5 pt-1">
                  <p className="text-[11px] font-medium text-[#9A3D17]">
                    App chunein — direct us app mein ₹150 likha hua khulega aur payment hote hi auto-verify hoga:
                  </p>

                  {config?.razorpayEnabled && order?.orderId && (
                    <motion.button
                      type="button"
                      whileTap={SQUASH_TAP}
                      disabled={verifyingRzp}
                      onClick={() => handleRazorpayPay("upi")}
                      className="w-full h-11 rounded-xl bg-[#2C4A3E] hover:bg-[#233B31] disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {verifyingRzp ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Sparkles className="w-4 h-4" />
                      )}
                      <span>
                        {verifyingRzp
                          ? "Verifying Payment..."
                          : "Instant Auto-Verify Pay ₹150 (All UPI Apps)"}
                      </span>
                    </motion.button>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    {[
                      {
                        id: "gpay" as const,
                        label: "GPay",
                        sub: "Google Pay",
                        href: upiLinks?.gpay,
                        accent: "border-[#DCE2D9] bg-white text-[#2C4A3E] hover:bg-[#E8EFE9]",
                      },
                      {
                        id: "phonepe" as const,
                        label: "PhonePe",
                        sub: "UPI App",
                        href: upiLinks?.phonepe,
                        accent: "border-[#DCE2D9] bg-white text-[#1E2E27] hover:bg-[#E8EFE9]",
                      },
                      {
                        id: "paytm" as const,
                        label: "Paytm",
                        sub: "UPI Wallet",
                        href: upiLinks?.paytm,
                        accent: "border-[#DCE2D9] bg-white text-[#C25224] hover:bg-[#FAF0EA]",
                      },
                    ].map((appItem) =>
                      isSafeUpiUri(appItem.href) ? (
                        <motion.a
                          key={appItem.id}
                          whileTap={SQUASH_TAP}
                          href={appItem.href}
                          onClick={() => {
                            setAwaitingAutoVerify(true);
                            setNotice({
                              type: "info",
                              text: `${appItem.label} mein ₹150 Pay karein. Wapas aate hi verification automatically check hoga.`,
                            });
                          }}
                          className={`rounded-xl border p-2.5 text-center flex flex-col items-center justify-center gap-0.5 shadow-xs ${appItem.accent}`}
                        >
                          <Smartphone className="w-4 h-4 mb-0.5" />
                          <span className="text-xs font-bold">{appItem.label}</span>
                          <span className="text-[10px] font-mono font-semibold">
                            Pay ₹150
                          </span>
                        </motion.a>
                      ) : (
                        <motion.button
                          key={appItem.id}
                          type="button"
                          whileTap={SQUASH_TAP}
                          onClick={() => handleRazorpayPay(appItem.id)}
                          className={`rounded-xl border p-2.5 text-center flex flex-col items-center justify-center gap-0.5 shadow-xs cursor-pointer ${appItem.accent}`}
                        >
                          <Smartphone className="w-4 h-4 mb-0.5" />
                          <span className="text-xs font-bold">{appItem.label}</span>
                          <span className="text-[10px] font-mono font-semibold">
                            Pay ₹150
                          </span>
                        </motion.button>
                      )
                    )}
                  </div>

                  {isSafeUpiUri(upiLinks?.generic) && (
                    <a
                      href={upiLinks.generic}
                      onClick={() => {
                        setAwaitingAutoVerify(true);
                        setNotice({
                          type: "info",
                          text: "UPI app mein ₹150 payment complete karein. App par wapas aate hi status check hoga.",
                        });
                      }}
                      className="w-full h-10 rounded-xl border border-[#C6D4C8] bg-white hover:bg-[#E8EFE9] text-[#2C4A3E] text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <span>Open Any Other UPI App (₹150 Pre-filled)</span>
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* 3. UTR / Payment Confirmation & Auto Status Check */}
            <div className="rounded-2xl border border-[#DCE2D9] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#1E2E27]">
                  Payment Ho Gaya? Auto-Verify / UTR Check
                </p>
                <button
                  type="button"
                  onClick={() => checkSubscriptionStatus(false)}
                  disabled={checkingStatus}
                  className="text-xs font-bold text-[#C25224] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${checkingStatus ? "animate-spin" : ""}`}
                  />
                  <span>Check Status</span>
                </button>
              </div>

              <form onSubmit={handleSubmitUtr} className="flex items-center gap-2">
                <input
                  type="text"
                  value={utr}
                  onChange={(e) => setUtr(e.target.value.toUpperCase())}
                  placeholder="12-digit UTR / Ref No."
                  maxLength={24}
                  className="flex-1 h-10 px-3 rounded-xl border border-[#DCE2D9] bg-[#FCFBF7] text-xs font-mono text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
                />
                <button
                  type="submit"
                  disabled={submittingUtr || !isOnline}
                  className="h-10 px-3.5 rounded-xl bg-[#2C4A3E] hover:bg-[#233B31] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  {submittingUtr ? "Saving..." : "Submit UTR"}
                </button>
              </form>

              {/* Collapsible Owner Approval */}
              <div className="pt-1 border-t border-[#E6EBE2]">
                <button
                  type="button"
                  onClick={() => setShowOwnerVerify((v) => !v)}
                  className="text-[11px] font-semibold text-[#68736C] hover:text-[#1E2E27] flex items-center gap-1 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Owner Verification (Admin Passcode)</span>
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
                      className="h-9 px-3 rounded-lg bg-[#2C4A3E] hover:bg-[#233B31] text-white text-xs font-semibold cursor-pointer"
                    >
                      {ownerVerifying ? "..." : "Approve Plan"}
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
