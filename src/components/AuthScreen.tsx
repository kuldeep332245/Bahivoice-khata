import React, { useEffect, useState } from "react";
import { ArrowRight, BookOpenCheck, Camera, CheckCircle2, MapPin, Phone, Store, User, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { ShopLedgerState } from "../types/ledger";
import { t } from "../utils/i18n";
import { compressImageFile } from "../utils/ledgerHelpers";
import { loadLocalLedger } from "../utils/offlineStore";
import {
  ANTICIPATION_HOVER,
  ARC_MODAL_VARIANTS,
  FOLLOW_THROUGH_SPRING,
  POSE_STAGE_VARIANTS,
  SQUASH_TAP,
} from "../utils/motionPresets";

interface AuthScreenProps {
  onAuthenticated: (data: ShopLedgerState, isNewUser: boolean) => void;
}

async function readJsonSafely(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const text = await res.text();
    if (!text) return null;
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [step, setStep] = useState<"form" | "otp">("form");

  const [mobile, setMobile] = useState("");
  const [shopkeeperName, setShopkeeperName] = useState("");
  const [shopName, setShopName] = useState("");
  const [shopAddress, setShopAddress] = useState("");
  const [shopLogoDataUrl, setShopLogoDataUrl] = useState<string>("");
  const [otp, setOtp] = useState("");
  const [otpToken, setOtpToken] = useState<string | null>(null);
  const [otpChannel, setOtpChannel] = useState<"whatsapp" | "sms">("sms");
  const [resendCooldown, setResendCooldown] = useState(0);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 256);
      setShopLogoDataUrl(compressed);
    } catch {
      setError("Could not read shop photo. Please choose a valid image.");
    }
    e.target.value = "";
  }

  const cleanMobile = mobile.replace(/\D/g, "").slice(0, 10);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  async function requestOtpNow() {
    setError(null);
    if (cleanMobile.length !== 10) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }

    if (mode === "register") {
      if (!shopkeeperName.trim() || !shopName.trim() || !shopAddress.trim()) {
        setError("Please fill in Shopkeeper Name, Shop Name, and Shop Address.");
        return;
      }
    }

    const localBackup = mode === "login" ? loadLocalLedger(cleanMobile) : null;

    setLoading(true);
    try {
      const res = await fetch("/api/auth/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          mobile: cleanMobile,
          mode,
          hasLocalBackup: Boolean(localBackup),
        }),
      });
      const json = await readJsonSafely(res);
      if (!json) {
        setError(
          `Server API response nahi mila (HTTP ${res.status}). Vercel deployment par /api route aur Environment Variables check karein.`
        );
        return;
      }
      if (!res.ok) {
        setError(
          (typeof json.error === "string" && json.error) || "Failed to send OTP."
        );
        return;
      }
      setOtpToken(typeof json.otpToken === "string" ? json.otpToken : null);
      setOtpChannel(json.channel === "whatsapp" ? "whatsapp" : "sms");
      setResendCooldown(30);
      setStep("otp");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      setError(
        msg
          ? `Network error while sending OTP (${msg}).`
          : "Network error while sending OTP. Please check your connection."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    await requestOtpNow();
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (otp.trim().length !== 6) {
      setError("Please enter the 6-digit OTP.");
      return;
    }

    const localBackup = mode === "login" ? loadLocalLedger(cleanMobile) : null;

    setLoading(true);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          mobile: cleanMobile,
          otp: otp.trim(),
          otpToken: otpToken || undefined,
          mode,
          shopkeeperName: shopkeeperName.trim(),
          shopName: shopName.trim(),
          shopAddress: shopAddress.trim(),
          shopLogoDataUrl: shopLogoDataUrl || undefined,
          localBackup: localBackup || undefined,
        }),
      });
      const json = await readJsonSafely(res);
      if (!json) {
        setError(`Server API response nahi mila (HTTP ${res.status}).`);
        return;
      }
      if (!res.ok) {
        setError(
          (typeof json.error === "string" && json.error) || "OTP verification failed."
        );
        return;
      }
      onAuthenticated(json.data as ShopLedgerState, Boolean(json.isNewUser));
    } catch {
      setError("Network error while verifying OTP.");
    } finally {
      setLoading(false);
    }
  }

  function switchMode(nextMode: "login" | "register") {
    setMode(nextMode);
    setStep("form");
    setOtp("");
    setOtpToken(null);
    setResendCooldown(0);
    setError(null);
  }

  return (
    <div className="relative z-10 min-h-screen flex flex-col justify-center px-4 py-8">
      <div className="w-full max-w-md mx-auto">
        <motion.div
          initial={{ opacity: 0, y: -14, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={FOLLOW_THROUGH_SPRING}
          className="mb-6 text-center"
        >
          <motion.div
            whileHover={{ rotate: [-2, 4, 0], scale: 1.06 }}
            whileTap={SQUASH_TAP}
            className="w-15 h-15 rounded-2xl bg-[#173B2D] text-white border-2 border-white/60 flex items-center justify-center mx-auto mb-3.5 shadow-lg shadow-[#173B2D]/30"
          >
            <BookOpenCheck className="w-7 h-7" />
          </motion.div>
          <h1 className="text-3xl font-bold tracking-tight text-[#173B2D] drop-shadow-xs">
            {t("en", "appName")}
          </h1>
          <p className="mt-1.5 text-sm font-medium text-[#2C4A3E]">
            Voice &amp; Manual Udhaar Ledger for Local Shopkeepers
          </p>
        </motion.div>

        <motion.div
          variants={ARC_MODAL_VARIANTS}
          initial="hidden"
          animate="visible"
          className="bg-white/96 backdrop-blur-md border border-[#B9C9BC] rounded-2xl overflow-hidden shadow-xl shadow-[#173B2D]/15"
        >
          <div className="bg-[#173B2D] px-6 py-4 text-white">
            <h2 className="text-lg font-bold tracking-tight">
              {mode === "login" ? t("en", "loginTitle") : t("en", "registerNewShop")}
            </h2>
            <p className="text-xs text-emerald-100/90 font-medium mt-0.5">
              {mode === "login"
                ? t("en", "loginSubtitle")
                : "Create your shop khata with OTP verification"}
            </p>
          </div>

          <div className="p-6">

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700 animate-anticipation-pop"
            >
              {error}
            </div>
          )}

          <AnimatePresence mode="wait">
          {step === "form" ? (
            <motion.form
              key={`auth-form-${mode}`}
              variants={POSE_STAGE_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              onSubmit={handleRequestOtp}
              className="space-y-4"
            >
              {mode === "register" && (
                <>
                  <div className="flex items-center gap-3.5 p-3 rounded-xl border border-[#DCE2D9] bg-white">
                    <label className="relative w-14 h-14 rounded-xl border border-[#C6D4C8] bg-[#E8EFE9] flex items-center justify-center overflow-hidden shrink-0 cursor-pointer hover:brightness-95">
                      {shopLogoDataUrl ? (
                        <img
                          src={shopLogoDataUrl}
                          alt="Shop logo preview"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Camera className="w-6 h-6 text-[#2C4A3E]" />
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleLogoUpload}
                        className="sr-only"
                      />
                    </label>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#1E2E27]">
                        Shop Photo / Logo (Optional)
                      </p>
                      <p className="text-[11px] text-[#68736C] mt-0.5">
                        Home page par shop name ke samne logo dikhega
                      </p>
                      <div className="flex items-center gap-3 mt-1">
                        <label className="text-[11px] font-semibold text-[#C25224] hover:underline cursor-pointer">
                          {shopLogoDataUrl ? "Change Photo" : "Upload Photo"}
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleLogoUpload}
                            className="sr-only"
                          />
                        </label>
                        {shopLogoDataUrl && (
                          <button
                            type="button"
                            onClick={() => setShopLogoDataUrl("")}
                            className="text-[11px] font-semibold text-red-600 hover:underline flex items-center gap-0.5 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {t("en", "shopkeeperName")}
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={shopkeeperName}
                        onChange={(e) => setShopkeeperName(e.target.value)}
                        placeholder="e.g. Mahesh Agrawal"
                        className="w-full h-12 pl-10 pr-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] placeholder:text-[#8A948D] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E] focus:border-[#2C4A3E]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                      {t("en", "shopName")}
                    </label>
                    <div className="relative">
                      <Store className="w-4 h-4 text-[#68736C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={shopName}
                        onChange={(e) => setShopName(e.target.value)}
                        placeholder="e.g. Shree Ganesh Kirana Store"
                        className="w-full h-12 pl-10 pr-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] placeholder:text-[#8A948D] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E] focus:border-[#2C4A3E]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                      {t("en", "shopAddress")}
                    </label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-[#68736C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={shopAddress}
                        onChange={(e) => setShopAddress(e.target.value)}
                        placeholder="e.g. 42 Sadar Bazaar, Indore"
                        className="w-full h-12 pl-10 pr-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] placeholder:text-[#8A948D] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E] focus:border-[#2C4A3E]"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                  {t("en", "mobileNumber")}
                </label>
                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-sm font-semibold text-[#68736C] select-none">
                    +91
                  </span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    required
                    maxLength={10}
                    value={cleanMobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="9876543210"
                    className="w-full h-12 pl-12 pr-10 rounded-xl border border-[#DCE2D9] bg-white text-base font-mono tabular-nums text-[#1E2E27] placeholder:text-[#8A948D] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E] focus:border-[#2C4A3E]"
                  />
                  <Phone className="w-4 h-4 text-[#68736C] absolute right-3.5" />
                </div>
              </div>

              <motion.button
                type="submit"
                disabled={loading}
                whileHover={ANTICIPATION_HOVER}
                whileTap={SQUASH_TAP}
                className="w-full h-12 rounded-xl bg-[#D94E1F] hover:bg-[#B83E14] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-60 shadow-md shadow-[#D94E1F]/25 cursor-pointer"
              >
                <span>{loading ? "Sending OTP..." : t("en", "sendOtp")}</span>
                <ArrowRight className="w-4 h-4" />
              </motion.button>
            </motion.form>
          ) : (
            <motion.form
              key="auth-otp"
              variants={POSE_STAGE_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              onSubmit={handleVerifyOtp}
              className="space-y-4"
            >
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-3 text-xs text-emerald-900 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    {otpChannel === "whatsapp"
                      ? `WhatsApp OTP sent to +91 ${cleanMobile}`
                      : `OTP sent to +91 ${cleanMobile}`}
                  </p>
                  <p className="mt-0.5 text-emerald-800">
                    {otpChannel === "whatsapp"
                      ? "Apne WhatsApp par aaya 6-digit OTP daalein."
                      : "Apne phone ke SMS inbox mein 6-digit OTP check karein."}
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {t("en", "enterOtp")}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                  placeholder="• • • • • •"
                  className="w-full h-13 px-4 rounded-xl border border-[#DCE2D9] bg-white text-center text-2xl font-mono font-bold tracking-[0.4em] text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
                />
              </div>

              <motion.button
                type="submit"
                disabled={loading}
                whileHover={ANTICIPATION_HOVER}
                whileTap={SQUASH_TAP}
                className="w-full h-12 rounded-xl bg-[#D94E1F] hover:bg-[#B83E14] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-60 shadow-md cursor-pointer"
              >
                <span>{loading ? "Verifying..." : t("en", "verifyOtp")}</span>
              </motion.button>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStep("form");
                    setOtp("");
                    setError(null);
                  }}
                  className="min-h-[44px] text-xs font-medium text-[#4A554E] hover:text-[#1E2E27] cursor-pointer"
                >
                  Change mobile number
                </button>
                <button
                  type="button"
                  disabled={loading || resendCooldown > 0}
                  onClick={requestOtpNow}
                  className="min-h-[44px] text-xs font-semibold text-[#C25224] hover:underline disabled:text-slate-400 cursor-pointer"
                >
                  {resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : "Resend OTP"}
                </button>
              </div>
            </motion.form>
          )}
          </AnimatePresence>

          <div className="mt-6 pt-5 border-t border-[#DCE2D9]">
            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => switchMode(mode === "login" ? "register" : "login")}
              className="w-full min-h-[44px] rounded-xl border border-[#173B2D] bg-[#173B2D] hover:bg-[#0F2A20] text-white font-semibold text-sm transition-colors shadow-sm cursor-pointer"
            >
              {mode === "login"
                ? t("en", "registerNewShop")
                : t("en", "alreadyHaveAccount")}
            </motion.button>
          </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
