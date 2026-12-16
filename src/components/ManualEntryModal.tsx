import React, { useRef, useState } from "react";
import { Camera, ImagePlus, Trash2, X } from "lucide-react";
import { motion } from "motion/react";
import { Customer, EntryType, LanguageCode, Transaction } from "../types/ledger";
import { t } from "../utils/i18n";
import { compressImageFile } from "../utils/ledgerHelpers";
import {
  ANTICIPATION_HOVER,
  ARC_MODAL_VARIANTS,
  SQUASH_TAP,
  STAGED_BACKDROP,
} from "../utils/motionPresets";

interface ManualEntryModalProps {
  language: LanguageCode;
  customer: Customer;
  editingTransaction?: Transaction | null;
  onSave: (payload: {
    id?: string;
    type: EntryType;
    amount: number;
    narration: string;
    photoDataUrl?: string;
    sendVia?: "auto" | "sms" | "whatsapp";
  }) => void;
  onClose: () => void;
}

export const ManualEntryModal: React.FC<ManualEntryModalProps> = ({
  language,
  customer,
  editingTransaction,
  onSave,
  onClose,
}) => {
  const [type, setType] = useState<EntryType>(editingTransaction?.type || "UDHAAR");
  const [amount, setAmount] = useState<string>(
    editingTransaction ? String(editingTransaction.amount) : ""
  );
  const [narration, setNarration] = useState<string>(
    editingTransaction?.narration || ""
  );
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(
    editingTransaction?.photoDataUrl
  );
  const [sendVia, setSendVia] = useState<"auto" | "sms" | "whatsapp">("auto");
  const [error, setError] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressing(true);
    setError(null);
    try {
      const compressed = await compressImageFile(file);
      setPhotoDataUrl(compressed);
    } catch {
      setError("Could not process image. Please choose another photo.");
    } finally {
      setCompressing(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const num = Number(amount);
    if (!num || num <= 0) {
      setError("Please enter a valid amount greater than ₹0.");
      return;
    }

    onSave({
      id: editingTransaction?.id,
      type,
      amount: num,
      narration: narration.trim(),
      photoDataUrl,
      ...(editingTransaction ? {} : { sendVia }),
    });
  }

  return (
    <motion.div
      variants={STAGED_BACKDROP}
      initial="hidden"
      animate="visible"
      exit="exit"
      className="fixed inset-0 z-50 bg-slate-950/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        variants={ARC_MODAL_VARIANTS}
        initial="hidden"
        animate="visible"
        exit="exit"
        className="w-full max-w-md bg-[#FCFBF7] rounded-t-3xl sm:rounded-2xl border border-[#DCE2D9] p-6 shadow-xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-bold text-[#1E2E27]">
              {editingTransaction ? t(language, "edit") : t(language, "addManualEntry")}
            </h2>
            <p className="text-xs text-[#68736C] mt-0.5">
              {customer.name} ({t(language, "fatherPrefix")} {customer.fatherName} ·{" "}
              <span className="font-mono">{customer.uniqueId}</span>)
            </p>
          </div>
          <motion.button
            type="button"
            whileTap={SQUASH_TAP}
            onClick={onClose}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#F4F3EC] text-[#4A554E] hover:bg-[#E8EFE9] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </motion.button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => setType("UDHAAR")}
              className={`h-12 rounded-xl font-bold text-sm border transition-colors cursor-pointer ${
                type === "UDHAAR"
                  ? "bg-red-600 border-red-600 text-white"
                  : "bg-[#F4F3EC] border-[#DCE2D9] text-[#4A554E] hover:bg-[#E8EFE9]"
              }`}
            >
              {t(language, "udhaar")} (+)
            </motion.button>
            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => setType("JAMA")}
              className={`h-12 rounded-xl font-bold text-sm border transition-colors cursor-pointer ${
                type === "JAMA"
                  ? "bg-emerald-600 border-emerald-600 text-white"
                  : "bg-[#F4F3EC] border-[#DCE2D9] text-[#4A554E] hover:bg-[#E8EFE9]"
              }`}
            >
              {t(language, "jama")} (-)
            </motion.button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
              {t(language, "amount")}
            </label>
            <input
              type="number"
              step="any"
              min="1"
              required
              autoFocus
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="w-full h-14 px-4 rounded-xl border border-[#DCE2D9] bg-white text-2xl font-mono font-bold tabular-nums text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
              {t(language, "narration")}
            </label>
            <textarea
              rows={2}
              value={narration}
              onChange={(e) => setNarration(e.target.value)}
              placeholder="e.g. Aata 5kg, Chawal, Cash received..."
              className="w-full p-3 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
              {t(language, "attachPhoto")}
            </label>
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileSelect}
              className="hidden"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileSelect}
              className="hidden"
            />

            {photoDataUrl ? (
              <div className="relative rounded-xl border border-[#DCE2D9] overflow-hidden bg-[#EAECE4]">
                <img
                  src={photoDataUrl}
                  alt="Attached bill receipt"
                  referrerPolicy="no-referrer"
                  className="w-full max-h-44 object-contain"
                />
                <motion.button
                  type="button"
                  whileTap={SQUASH_TAP}
                  onClick={() => setPhotoDataUrl(undefined)}
                  className="absolute top-2 right-2 min-h-[36px] px-2.5 rounded-lg bg-[#1E2E27]/85 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </motion.button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <motion.button
                  type="button"
                  whileHover={ANTICIPATION_HOVER}
                  whileTap={SQUASH_TAP}
                  disabled={compressing}
                  onClick={() => cameraInputRef.current?.click()}
                  className="h-11 rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-[#1E2E27] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-[#2C4A3E]" />
                  <span>Camera</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileHover={ANTICIPATION_HOVER}
                  whileTap={SQUASH_TAP}
                  disabled={compressing}
                  onClick={() => galleryInputRef.current?.click()}
                  className="h-11 rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-[#1E2E27] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4 text-[#2C4A3E]" />
                  <span>{compressing ? "Loading..." : "Gallery"}</span>
                </motion.button>
              </div>
            )}
          </div>

          {!editingTransaction && (
            <div>
              <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                Auto Receipt Option
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setSendVia("auto")}
                  className={`h-10 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    sendVia === "auto"
                      ? "bg-[#173B2D] border-[#173B2D] text-white"
                      : "bg-[#F4F3EC] border-[#DCE2D9] text-[#4A554E] hover:bg-[#E8EFE9]"
                  }`}
                >
                  Auto (WA/SMS)
                </button>
                <button
                  type="button"
                  onClick={() => setSendVia("whatsapp")}
                  className={`h-10 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    sendVia === "whatsapp"
                      ? "bg-emerald-600 border-emerald-600 text-white"
                      : "bg-[#F4F3EC] border-[#DCE2D9] text-[#4A554E] hover:bg-[#E8EFE9]"
                  }`}
                >
                  WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => setSendVia("sms")}
                  className={`h-10 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    sendVia === "sms"
                      ? "bg-[#173B2D] border-[#173B2D] text-white"
                      : "bg-[#F4F3EC] border-[#DCE2D9] text-[#4A554E] hover:bg-[#E8EFE9]"
                  }`}
                >
                  Text SMS
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-3 pt-2">
            <motion.button
              type="button"
              whileTap={SQUASH_TAP}
              onClick={onClose}
              className="flex-1 h-12 rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-[#1E2E27] text-sm font-semibold cursor-pointer"
            >
              {t(language, "cancel")}
            </motion.button>
            <motion.button
              type="submit"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              className="flex-1 h-12 rounded-xl bg-[#C25224] hover:bg-[#A6421B] text-white text-sm font-semibold cursor-pointer"
            >
              {t(language, "saveEntry")}
            </motion.button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
};
