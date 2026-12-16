import React, { useState } from "react";
import { MapPin, Phone, User, Users, X } from "lucide-react";
import { motion } from "motion/react";
import { Customer, LanguageCode } from "../types/ledger";
import { t } from "../utils/i18n";
import {
  findDuplicateCustomer,
  generateNextCustomerUniqueId,
  normalizeMobile,
} from "../utils/ledgerHelpers";
import {
  ANTICIPATION_HOVER,
  ARC_MODAL_VARIANTS,
  SQUASH_TAP,
  STAGED_BACKDROP,
} from "../utils/motionPresets";

interface NewCustomerModalProps {
  language: LanguageCode;
  existingCustomers: Customer[];
  initialName?: string;
  initialFatherName?: string;
  onSave: (customer: Customer) => void;
  onClose: () => void;
}

export const NewCustomerModal: React.FC<NewCustomerModalProps> = ({
  language,
  existingCustomers,
  initialName = "",
  initialFatherName = "",
  onSave,
  onClose,
}) => {
  const [name, setName] = useState(initialName);
  const [fatherName, setFatherName] = useState(initialFatherName);
  const [mobile, setMobile] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);

  const nextUniqueId = generateNextCustomerUniqueId(existingCustomers);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cleanName = name.trim();
    const cleanFather = fatherName.trim();
    const cleanMobile = normalizeMobile(mobile);
    const cleanAddress = address.trim().slice(0, 180);

    if (!cleanName) {
      setError("Please enter customer name.");
      return;
    }
    if (!cleanFather) {
      setError("Please enter father's name to avoid duplicate name confusion.");
      return;
    }
    if (cleanMobile.length !== 10) {
      setError("Please enter a valid 10-digit mobile number for WhatsApp receipts.");
      return;
    }

    const dup = findDuplicateCustomer(
      existingCustomers,
      cleanName,
      cleanFather,
      cleanMobile
    );
    if (dup) {
      setError(
        `Yeh customer pehle se add hai: ${dup.name} (S/o ${dup.fatherName} · ${dup.uniqueId}). Duplicate customer add nahi ho sakta.`
      );
      return;
    }

    const newCustomer: Customer = {
      id: `cust-${Date.now()}`,
      uniqueId: nextUniqueId,
      name: cleanName,
      fatherName: cleanFather,
      mobile: cleanMobile,
      ...(cleanAddress ? { address: cleanAddress } : {}),
      createdAt: new Date().toISOString(),
    };
    onSave(newCustomer);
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
        className="w-full max-w-md bg-[#FCFBF7] rounded-t-3xl sm:rounded-2xl border border-[#DCE2D9] p-6 shadow-xl"
      >
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-lg font-bold text-[#1E2E27]">
              {t(language, "addCustomer")}
            </h2>
            <p className="text-xs text-[#68736C] mt-0.5 font-mono">
              Auto ID: {nextUniqueId}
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
          <div>
            <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
              {t(language, "customerName")}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-[#68736C] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Ramesh Kumar"
                className="w-full h-12 pl-10 pr-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
              {t(language, "fatherName")}
            </label>
            <div className="relative">
              <Users className="w-4 h-4 text-[#68736C] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={fatherName}
                onChange={(e) => setFatherName(e.target.value)}
                placeholder="e.g. Chunilal"
                className="w-full h-12 pl-10 pr-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
              {t(language, "mobileNumber")}
            </label>
            <div className="relative flex items-center">
              <span className="absolute left-3.5 text-sm font-semibold text-[#68736C]">
                +91
              </span>
              <input
                type="tel"
                inputMode="numeric"
                required
                maxLength={10}
                value={mobile.replace(/\D/g, "").slice(0, 10)}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="9826011223"
                className="w-full h-12 pl-12 pr-10 rounded-xl border border-[#DCE2D9] bg-white text-base font-mono tabular-nums text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
              <Phone className="w-4 h-4 text-[#68736C] absolute right-3.5" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
              Address (Pata / Gaon / Mohalla)
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-[#68736C] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                maxLength={180}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="e.g. Ward 5, Sadar Bazaar / Gaon"
                className="w-full h-12 pl-10 pr-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
            </div>
          </div>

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
              {t(language, "saveCustomer")}
            </motion.button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
};
