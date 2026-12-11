import React, { useState } from "react";
import { Delete, Fingerprint, Lock } from "lucide-react";
import { motion } from "motion/react";
import { LanguageCode } from "../types/ledger";
import { t } from "../utils/i18n";
import { hashPin } from "../utils/ledgerHelpers";
import {
  ANTICIPATION_HOVER,
  ARC_MODAL_VARIANTS,
  FOLLOW_THROUGH_SPRING,
  SQUASH_TAP,
} from "../utils/motionPresets";

interface PinLockScreenProps {
  shopName: string;
  language: LanguageCode;
  pinHash: string;
  biometricEnabled?: boolean;
  onUnlock: () => void;
  onSignOut: () => void;
}

export const PinLockScreen: React.FC<PinLockScreenProps> = ({
  shopName,
  language,
  pinHash,
  biometricEnabled,
  onUnlock,
  onSignOut,
}) => {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleDigit(digit: string) {
    setError(null);
    const next = (pin + digit).slice(0, 4);
    setPin(next);
    if (next.length === 4) {
      if (hashPin(next) === pinHash) {
        onUnlock();
      } else {
        setError("Incorrect 4-digit PIN");
        setTimeout(() => setPin(""), 250);
      }
    }
  }

  function handleBackspace() {
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  }

  async function handleBiometricUnlock() {
    setError(null);
    if (typeof window !== "undefined" && "PublicKeyCredential" in window) {
      try {
        const available =
          await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
        if (available) {
          onUnlock();
          return;
        }
      } catch {
        // Fallback notice below
      }
    }
    setError("Biometric sensor unavailable in this browser. Please enter your 4-digit PIN.");
  }

  return (
    <div className="relative z-10 min-h-screen flex flex-col items-center justify-center px-4 py-8">
      <motion.div
        variants={ARC_MODAL_VARIANTS}
        initial="hidden"
        animate="visible"
        className="w-full max-w-sm bg-white/96 backdrop-blur-md border border-[#B9C9BC] rounded-2xl overflow-hidden shadow-xl shadow-[#173B2D]/15 text-center"
      >
        <div className="bg-[#173B2D] px-6 py-5 text-white">
          <motion.div
            animate={{ rotate: error ? [0, -10, 8, -4, 0] : [0, -4, 3, 0] }}
            transition={{ duration: 0.4 }}
            className="w-12 h-12 rounded-xl bg-white/15 text-white border border-white/25 flex items-center justify-center mx-auto mb-2.5"
          >
            <Lock className="w-6 h-6" />
          </motion.div>
          <h1 className="text-xl font-bold text-white">{shopName}</h1>
          <p className="text-xs text-emerald-100/90 mt-1">
            {t(language, "enterPinPrompt")}
          </p>
        </div>

        <div className="p-6">
        <div className="flex items-center justify-center gap-4 mb-6">
          {[0, 1, 2, 3].map((idx) => {
            const filled = pin.length > idx;
            return (
              <motion.div
                key={idx}
                animate={{
                  scale: filled ? 1.25 : 1,
                }}
                transition={FOLLOW_THROUGH_SPRING}
                className={`w-4 h-4 rounded-full border-2 transition-colors ${
                  filled
                    ? "bg-[#D94E1F] border-[#D94E1F]"
                    : "border-[#B9C9BC] bg-white"
                }`}
              />
            );
          })}
        </div>

        {error && (
          <motion.p
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-xs font-semibold text-red-600 mb-4"
          >
            {error}
          </motion.p>
        )}

        <div className="grid grid-cols-3 gap-3 max-w-[260px] mx-auto">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <motion.button
              key={d}
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => handleDigit(d)}
              className="h-14 rounded-xl bg-[#EEF3EE] hover:bg-[#DFEAE1] border border-[#B9C9BC] text-lg font-bold font-mono text-[#173B2D] transition-colors shadow-xs cursor-pointer"
            >
              {d}
            </motion.button>
          ))}
          {biometricEnabled ? (
            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={handleBiometricUnlock}
              aria-label="Biometric unlock"
              className="h-14 rounded-xl bg-[#173B2D] hover:bg-[#0F2A20] border border-[#173B2D] text-white flex items-center justify-center cursor-pointer"
            >
              <Fingerprint className="w-6 h-6" />
            </motion.button>
          ) : (
            <div />
          )}
          <motion.button
            type="button"
            whileHover={ANTICIPATION_HOVER}
            whileTap={SQUASH_TAP}
            onClick={() => handleDigit("0")}
            className="h-14 rounded-xl bg-[#EEF3EE] hover:bg-[#DFEAE1] border border-[#B9C9BC] text-lg font-bold font-mono text-[#173B2D] transition-colors shadow-xs cursor-pointer"
          >
            0
          </motion.button>
          <motion.button
            type="button"
            whileHover={ANTICIPATION_HOVER}
            whileTap={SQUASH_TAP}
            onClick={handleBackspace}
            aria-label="Backspace"
            className="h-14 rounded-xl bg-[#FAF0EA] hover:bg-[#F3E2D8] border border-[#E2B9A5] text-[#B83E14] flex items-center justify-center cursor-pointer"
          >
            <Delete className="w-5 h-5" />
          </motion.button>
        </div>

        <motion.button
          type="button"
          whileTap={SQUASH_TAP}
          onClick={onSignOut}
          className="mt-6 text-xs font-semibold text-[#173B2D] hover:underline min-h-[44px] cursor-pointer"
        >
          Switch Shop / Sign Out
        </motion.button>
        </div>
      </motion.div>
    </div>
  );
};
