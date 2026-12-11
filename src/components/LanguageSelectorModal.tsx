import React from "react";
import { Check, Globe } from "lucide-react";
import { motion } from "motion/react";
import { LanguageCode } from "../types/ledger";
import { LANGUAGE_OPTIONS, t } from "../utils/i18n";
import {
  ANTICIPATION_HOVER,
  ARC_MODAL_VARIANTS,
  SQUASH_TAP,
  STAGED_BACKDROP,
} from "../utils/motionPresets";

interface LanguageSelectorModalProps {
  currentLanguage: LanguageCode;
  isOnboarding?: boolean;
  onSelect: (lang: LanguageCode) => void;
  onClose?: () => void;
}

export const LanguageSelectorModal: React.FC<LanguageSelectorModalProps> = ({
  currentLanguage,
  isOnboarding = false,
  onSelect,
  onClose,
}) => {
  return (
    <motion.div
      variants={STAGED_BACKDROP}
      initial="hidden"
      animate="visible"
      exit="exit"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        variants={ARC_MODAL_VARIANTS}
        initial="hidden"
        animate="visible"
        exit="exit"
        className="w-full max-w-md bg-[#FCFBF7] rounded-t-3xl sm:rounded-2xl border border-[#DCE2D9] p-6 shadow-xl"
      >
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl bg-[#E8EFE9] text-[#2C4A3E] border border-[#C6D4C8] flex items-center justify-center shrink-0">
            <Globe className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#1E2E27]">
              {t(currentLanguage, "chooseLanguage")}
            </h2>
            <p className="text-xs text-[#68736C]">
              {t(currentLanguage, "chooseLanguageSubtitle")}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 my-5">
          {LANGUAGE_OPTIONS.map((opt) => {
            const active = opt.code === currentLanguage;
            return (
              <motion.button
                key={opt.code}
                type="button"
                whileHover={ANTICIPATION_HOVER}
                whileTap={SQUASH_TAP}
                onClick={() => onSelect(opt.code)}
                className={`min-h-[56px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between transition-colors cursor-pointer ${
                  active
                    ? "border-[#C6D4C8] bg-[#E8EFE9] text-[#2C4A3E]"
                    : "border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9]/70 text-[#1E2E27]"
                }`}
              >
                <div>
                  <div className="text-sm font-bold">{opt.nativeLabel}</div>
                  <div className="text-xs text-[#68736C]">{opt.label}</div>
                </div>
                {active && <Check className="w-4 h-4 text-[#2C4A3E] shrink-0" />}
              </motion.button>
            );
          })}
        </div>

        {!isOnboarding && onClose && (
          <motion.button
            type="button"
            whileHover={ANTICIPATION_HOVER}
            whileTap={SQUASH_TAP}
            onClick={onClose}
            className="w-full h-12 rounded-xl bg-[#C25224] hover:bg-[#A6421B] text-white text-sm font-semibold cursor-pointer"
          >
            {t(currentLanguage, "continueBtn")}
          </motion.button>
        )}

        {isOnboarding && onClose && (
          <motion.button
            type="button"
            whileHover={ANTICIPATION_HOVER}
            whileTap={SQUASH_TAP}
            onClick={onClose}
            className="w-full h-12 rounded-xl bg-[#C25224] hover:bg-[#A6421B] text-white text-sm font-semibold cursor-pointer"
          >
            {t(currentLanguage, "continueBtn")}
          </motion.button>
        )}
      </motion.div>
    </motion.div>
  );
};
