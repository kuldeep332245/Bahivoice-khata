import React, { useState } from "react";
import {
  ArrowLeft,
  Ban,
  Edit3,
  FileDown,
  MapPin,
  MessageCircle,
  Phone,
  PlusCircle,
  Share2,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  Customer,
  EntryType,
  LanguageCode,
  ShopProfile,
  Transaction,
  WhatsAppTemplates,
} from "../types/ledger";
import { t } from "../utils/i18n";
import {
  buildFullHistoryText,
  buildWhatsAppMessage,
  buildWhatsAppUrl,
  formatDateTimeReadable,
  formatINR,
  getCustomerBalance,
} from "../utils/ledgerHelpers";
import {
  ANTICIPATION_HOVER,
  ARC_MODAL_VARIANTS,
  FEED_ROW_VARIANTS,
  POSE_STAGE_VARIANTS,
  SQUASH_TAP,
  STAGED_BACKDROP,
} from "../utils/motionPresets";
import { downloadCustomerPdfStatement } from "../utils/pdfStatement";
import { ManualEntryModal } from "./ManualEntryModal";

interface CustomerDetailScreenProps {
  shop: ShopProfile;
  language: LanguageCode;
  customer: Customer;
  transactions: Transaction[];
  templates: WhatsAppTemplates;
  entryQuotaReached?: boolean;
  onRequireSubscription?: () => void;
  onBack: () => void;
  onSaveManualEntry: (payload: {
    id?: string;
    type: EntryType;
    amount: number;
    narration: string;
    photoDataUrl?: string;
    sendVia?: "auto" | "sms" | "whatsapp";
  }) => void;
  onDeleteTransaction: (tx: Transaction) => void;
  onEditCustomer?: (customer: Customer) => void;
  onToggleBlockCustomer?: (customer: Customer) => void;
  onDeleteCustomer?: (customer: Customer) => void;
  onTriggerWhatsApp: (params: {
    customer: Customer;
    message: string;
    kind: "REMINDER";
  }) => void;
}

export const CustomerDetailScreen: React.FC<CustomerDetailScreenProps> = ({
  shop,
  language,
  customer,
  transactions,
  templates,
  entryQuotaReached = false,
  onRequireSubscription,
  onBack,
  onSaveManualEntry,
  onDeleteTransaction,
  onEditCustomer,
  onToggleBlockCustomer,
  onDeleteCustomer,
  onTriggerWhatsApp,
}) => {
  const [showManualModal, setShowManualModal] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
  const [shareToast, setShareToast] = useState<string | null>(null);

  const customerTxs = transactions
    .filter((tx) => tx.customerId === customer.id)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const netBalance = getCustomerBalance(customer.id, transactions);

  // Compute running balance chronologically
  let running = 0;
  const rowsWithRunning = customerTxs.map((tx) => {
    running = tx.type === "UDHAAR" ? running + tx.amount : running - tx.amount;
    return { tx, runningAfter: running };
  });

  function handleSendReminder() {
    const msg = buildWhatsAppMessage({
      template: templates.reminder,
      shopName: shop.shopName,
      customer,
      amount: Math.max(0, netBalance),
      oldBalance: Math.max(0, netBalance),
      newBalance: Math.max(0, netBalance),
    });
    onTriggerWhatsApp({ customer, message: msg, kind: "REMINDER" });
  }

  function handleDownloadPdf() {
    downloadCustomerPdfStatement({
      shop,
      customer,
      transactions: customerTxs,
      netBalance,
    });
  }

  async function handleShareHistory() {
    const summaryText = buildFullHistoryText({
      shopName: shop.shopName,
      shopAddress: shop.shopAddress,
      customer,
      transactions: customerTxs,
      netBalance,
    });

    if (navigator.share) {
      try {
        await navigator.share({
          title: `${customer.name} Ledger - ${shop.shopName}`,
          text: summaryText,
        });
        return;
      } catch {
        // Fallback to clipboard / WhatsApp below
      }
    }

    try {
      await navigator.clipboard.writeText(summaryText);
      setShareToast("Ledger summary copied! Ready to paste in WhatsApp.");
      setTimeout(() => setShareToast(null), 3500);
    } catch {
      setShareToast("Use the WhatsApp link button to share directly.");
      setTimeout(() => setShareToast(null), 3500);
    }
  }

  const shareHistoryWaUrl = buildWhatsAppUrl(
    customer.mobile,
    buildFullHistoryText({
      shopName: shop.shopName,
      shopAddress: shop.shopAddress,
      customer,
      transactions: customerTxs,
      netBalance,
    })
  );

  return (
    <motion.div
      variants={POSE_STAGE_VARIANTS}
      initial="hidden"
      animate="visible"
      className="relative z-10 min-h-screen pb-28"
    >
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-[#173B2D] border-b border-[#0E281E] text-white shadow-md">
        <div className="max-w-4xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
          <motion.button
            type="button"
            whileTap={SQUASH_TAP}
            onClick={onBack}
            className="min-h-[44px] px-2 -ml-2 flex items-center gap-1.5 text-white hover:text-emerald-200 font-bold text-sm cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
            <span className="truncate max-w-[170px] sm:max-w-xs">{customer.name}</span>
          </motion.button>

          <div className="flex items-center gap-2 shrink-0">
            <motion.a
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              href={`tel:+91${customer.mobile}`}
              className="min-h-[40px] px-3 rounded-xl border border-white/25 bg-white/12 hover:bg-white/22 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>{t(language, "callCustomer")}</span>
            </motion.a>
            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => handleSendReminder()}
              className="min-h-[40px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/50 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shadow-xs cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t(language, "sendReminder")}</span>
              <span className="sm:hidden">Remind</span>
            </motion.button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        <AnimatePresence>
          {shareToast && (
            <motion.div
              variants={ARC_MODAL_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="rounded-xl bg-white/[0.98] border border-[#B9C9BC] text-[#1E2E27] px-4 py-3 text-xs font-semibold flex items-center justify-between gap-3 shadow-md"
            >
              <span>{shareToast}</span>
              <a
                href={shareHistoryWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-bold text-emerald-700 shrink-0"
              >
                Open WhatsApp
              </a>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Customer Profile & Large Net Balance Card */}
        <motion.section
          variants={ARC_MODAL_VARIANTS}
          initial="hidden"
          animate="visible"
          className="bg-white/[0.98] border border-[#B9C9BC] border-l-4 border-l-[#173B2D] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg shadow-[#173B2D]/10"
        >
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-[#1E2E27]">{customer.name}</h1>
              {customer.blocked && (
                <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-800 text-[11px] font-bold">
                  Blocked
                </span>
              )}
            </div>
            <p className="text-sm text-[#4A554E] mt-1">
              {t(language, "fatherPrefix")} {customer.fatherName} ·{" "}
              <span className="font-mono">{customer.uniqueId}</span>
              {customer.mobile ? (
                <>
                  {" "}
                  · <span className="font-mono">+91 {customer.mobile}</span>
                </>
              ) : null}
            </p>
            {customer.address && (
              <p className="text-xs text-[#4A554E] mt-1 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#2C4A3E] shrink-0" />
                <span>{customer.address}</span>
              </p>
            )}
            {(onEditCustomer || onToggleBlockCustomer || onDeleteCustomer) && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {onEditCustomer && (
                  <button
                    type="button"
                    onClick={() => onEditCustomer(customer)}
                    className="px-3 py-1.5 rounded-lg border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-xs font-semibold text-[#1E2E27] flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                )}
                {onToggleBlockCustomer && (
                  <button
                    type="button"
                    onClick={() => onToggleBlockCustomer(customer)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                      customer.blocked
                        ? "border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800"
                        : "border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800"
                    }`}
                  >
                    {customer.blocked ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Unblock</span>
                      </>
                    ) : (
                      <>
                        <Ban className="w-3.5 h-3.5" />
                        <span>Block</span>
                      </>
                    )}
                  </button>
                )}
                {onDeleteCustomer && (
                  <button
                    type="button"
                    onClick={() => onDeleteCustomer(customer)}
                    className="px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="sm:text-right pt-3 sm:pt-0 border-t sm:border-t-0 border-[#E6EBE2]">
            <p className="text-xs font-semibold text-[#68736C]">
              {t(language, "netBalance")}
            </p>
            <p
              className={`text-3xl font-bold font-mono tabular-nums mt-0.5 ${
                netBalance > 0
                  ? "text-red-600"
                  : netBalance < 0
                  ? "text-green-600"
                  : "text-[#1E2E27]"
              }`}
            >
              {formatINR(netBalance)}
            </p>
            <p
              className={`text-xs font-bold mt-0.5 ${
                netBalance > 0
                  ? "text-red-600"
                  : netBalance < 0
                  ? "text-green-600"
                  : "text-emerald-600"
              }`}
            >
              {netBalance > 0
                ? t(language, "due")
                : netBalance < 0
                ? t(language, "advance")
                : t(language, "settled")}
            </p>
          </div>
        </motion.section>

        {/* Chronological Transaction List */}
        <section className="bg-[#FCFBF7]/95 border border-[#DCE2D9] rounded-2xl overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 border-b border-[#E6EBE2] flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#1E2E27]">
              Chronological Ledger History ({rowsWithRunning.length})
            </h2>
            <a
              href={shareHistoryWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-semibold text-[#C25224] hover:underline whitespace-nowrap"
            >
              Send via WhatsApp
            </a>
          </div>

          {rowsWithRunning.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#68736C]">
              No transactions yet. Tap &ldquo;{t(language, "addManualEntry")}&rdquo; below to add one.
            </div>
          ) : (
            <div className="divide-y divide-[#E6EBE2]">
              {rowsWithRunning.map(({ tx, runningAfter }, idx) => (
                <motion.div
                  key={tx.id}
                  custom={idx}
                  variants={FEED_ROW_VARIANTS}
                  initial="hidden"
                  animate="visible"
                  className="px-4 sm:px-5 py-4 flex items-start justify-between gap-3 hover:bg-[#E8EFE9]/55 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs text-[#68736C]">
                      <span>{formatDateTimeReadable(tx.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{tx.source === "VOICE" ? "Voice" : "Manual"}</span>
                    </div>

                    <p className="text-sm font-medium text-[#1E2E27] mt-1">
                      {tx.narration ||
                        (tx.type === "UDHAAR"
                          ? `${t(language, "udhaar")} entry`
                          : `${t(language, "jama")} payment`)}
                    </p>

                    {tx.photoDataUrl && (
                      <motion.button
                        type="button"
                        whileTap={SQUASH_TAP}
                        onClick={() => setPreviewPhoto(tx.photoDataUrl || null)}
                        className="mt-2 inline-block rounded-lg border border-[#DCE2D9] overflow-hidden cursor-pointer"
                      >
                        <img
                          src={tx.photoDataUrl}
                          alt="Bill attachment"
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 object-cover"
                        />
                      </motion.button>
                    )}

                    <div className="mt-2.5 flex items-center gap-2">
                      <motion.button
                        type="button"
                        whileTap={SQUASH_TAP}
                        onClick={() => {
                          setEditingTx(tx);
                          setShowManualModal(true);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-xs font-semibold text-[#1E2E27] flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{t(language, "edit")}</span>
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={SQUASH_TAP}
                        onClick={() => onDeleteTransaction(tx)}
                        className="px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t(language, "deleteEntry")}</span>
                      </motion.button>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p
                      className={`text-base font-bold font-mono tabular-nums ${
                        tx.type === "UDHAAR" ? "text-red-600" : "text-emerald-600"
                      }`}
                    >
                      {tx.type === "UDHAAR" ? "+" : "-"}
                      {formatINR(tx.amount)}
                    </p>
                    <p
                      className={`text-xs font-semibold ${
                        tx.type === "UDHAAR" ? "text-red-600" : "text-emerald-600"
                      }`}
                    >
                      {tx.type === "UDHAAR"
                        ? t(language, "udhaar")
                        : t(language, "jama")}
                    </p>
                    <p className="text-xs font-mono tabular-nums text-[#68736C] mt-1">
                      Bal: {formatINR(runningAfter)}
                    </p>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Bottom 3 Primary Action Buttons */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-[#173B2D] border-t border-[#285A45] pb-safe shadow-[0_-4px_20px_rgba(12,34,25,0.22)]">
        <div className="max-w-4xl mx-auto px-3 sm:px-6 h-16 grid grid-cols-3 gap-2 items-center">
          <motion.button
            type="button"
            whileHover={ANTICIPATION_HOVER}
            whileTap={SQUASH_TAP}
            onClick={handleDownloadPdf}
            className="h-11 rounded-xl border border-white/25 bg-white/12 hover:bg-white/22 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <FileDown className="w-4 h-4 shrink-0" />
            <span className="truncate">{t(language, "downloadPdf")}</span>
          </motion.button>

          <motion.button
            type="button"
            whileHover={ANTICIPATION_HOVER}
            whileTap={SQUASH_TAP}
            onClick={handleShareHistory}
            className="h-11 rounded-xl border border-white/25 bg-white/12 hover:bg-white/22 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Share2 className="w-4 h-4 shrink-0" />
            <span className="truncate">{t(language, "shareHistory")}</span>
          </motion.button>

          <motion.button
            type="button"
            whileHover={ANTICIPATION_HOVER}
            whileTap={SQUASH_TAP}
            onClick={() => {
              if (customer.blocked) {
                setShareToast("Customer blocked hai. Entry karne ke liye pehle Unblock karein.");
                setTimeout(() => setShareToast(null), 3500);
                return;
              }
              if (entryQuotaReached && onRequireSubscription) {
                onRequireSubscription();
                return;
              }
              setEditingTx(null);
              setShowManualModal(true);
            }}
            className={`h-11 rounded-xl text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-md ${
              customer.blocked
                ? "bg-slate-400 hover:bg-slate-500"
                : "bg-[#D94E1F] hover:bg-[#B83E14]"
            }`}
          >
            <PlusCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{t(language, "addManualEntry")}</span>
          </motion.button>
        </div>
      </nav>

      <AnimatePresence>
        {showManualModal && (
          <ManualEntryModal
            language={language}
            customer={customer}
            editingTransaction={editingTx}
            onSave={(payload) => {
              onSaveManualEntry(payload);
              setShowManualModal(false);
              setEditingTx(null);
            }}
            onClose={() => {
              setShowManualModal(false);
              setEditingTx(null);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {previewPhoto && (
          <motion.div
            variants={STAGED_BACKDROP}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setPreviewPhoto(null)}
            className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          >
            <motion.button
              type="button"
              whileTap={SQUASH_TAP}
              onClick={() => setPreviewPhoto(null)}
              aria-label="Close preview"
              className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-6 h-6" />
            </motion.button>
            <motion.img
              variants={ARC_MODAL_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              src={previewPhoto}
              alt="Full receipt attachment"
              referrerPolicy="no-referrer"
              className="max-w-full max-h-[85vh] rounded-xl object-contain"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};
