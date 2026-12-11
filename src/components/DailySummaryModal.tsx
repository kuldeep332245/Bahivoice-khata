import React from "react";
import { ArrowDownLeft, ArrowUpRight, IndianRupee, X } from "lucide-react";
import { motion } from "motion/react";
import { Customer, DateFilterMode, LanguageCode, Transaction } from "../types/ledger";
import { t } from "../utils/i18n";
import {
  filterTransactionsByDate,
  formatINR,
  getCustomerBalance,
} from "../utils/ledgerHelpers";
import {
  ARC_MODAL_VARIANTS,
  FEED_ROW_VARIANTS,
  SQUASH_TAP,
  STAGED_BACKDROP,
} from "../utils/motionPresets";

interface DailySummaryModalProps {
  language: LanguageCode;
  dateFilter: DateFilterMode;
  customDate: string;
  customers: Customer[];
  transactions: Transaction[];
  onSelectCustomer: (customerId: string) => void;
  onClose: () => void;
}

export const DailySummaryModal: React.FC<DailySummaryModalProps> = ({
  language,
  dateFilter,
  customDate,
  customers,
  transactions,
  onSelectCustomer,
  onClose,
}) => {
  const filteredTx = filterTransactionsByDate(transactions, dateFilter, customDate);

  const totalUdhaar = filteredTx
    .filter((tx) => tx.type === "UDHAAR")
    .reduce((sum, tx) => sum + tx.amount, 0);

  const totalJama = filteredTx
    .filter((tx) => tx.type === "JAMA")
    .reduce((sum, tx) => sum + tx.amount, 0);

  const netCashflow = totalJama - totalUdhaar;

  const customerBalances = customers
    .map((c) => ({
      customer: c,
      balance: getCustomerBalance(c.id, transactions),
    }))
    .sort((a, b) => b.balance - a.balance);

  const totalPendingMarketUdhaar = customerBalances
    .filter((cb) => cb.balance > 0)
    .reduce((sum, cb) => sum + cb.balance, 0);

  const pendingCustomersCount = customerBalances.filter((cb) => cb.balance > 0).length;

  const filterTitle =
    dateFilter === "today"
      ? t(language, "today")
      : dateFilter === "yesterday"
      ? t(language, "yesterday")
      : dateFilter === "custom"
      ? customDate
      : t(language, "allEntries");

  const totalAdvanceMarket = customerBalances
    .filter((cb) => cb.balance < 0)
    .reduce((sum, cb) => sum + Math.abs(cb.balance), 0);

  return (
    <motion.div
      variants={STAGED_BACKDROP}
      initial="hidden"
      animate="visible"
      exit="exit"
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        variants={ARC_MODAL_VARIANTS}
        initial="hidden"
        animate="visible"
        exit="exit"
        className="w-full max-w-lg bg-[#FCFBF7] rounded-t-3xl sm:rounded-2xl border border-[#DCE2D9] p-6 shadow-xl max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-lg font-bold text-[#1E2E27]">
              {t(language, "dailySummary")}
            </h2>
            <p className="text-xs text-[#68736C] mt-0.5">
              {filterTitle} · {filteredTx.length} entries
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

        <div className="grid grid-cols-2 gap-3 mb-3">
          <div className="rounded-xl border border-red-200 bg-red-50/80 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-red-700">
              <ArrowUpRight className="w-4 h-4" />
              <span>{t(language, "totalUdhaarGiven")}</span>
            </div>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-red-600">
              {formatINR(totalUdhaar)}
            </p>
          </div>

          <div className="rounded-xl border border-green-300 bg-green-50/90 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-green-700">
              <ArrowDownLeft className="w-4 h-4" />
              <span>{t(language, "totalJamaReceived")}</span>
            </div>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-green-600">
              {formatINR(totalJama)}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-[#DCE2D9] bg-[#EAECE4] p-4 flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1E2E27]">
            <IndianRupee className="w-4 h-4 text-[#2C4A3E]" />
            <span>{t(language, "netCashflow")} ({filterTitle})</span>
          </div>
          <p
            className={`text-lg font-bold font-mono tabular-nums ${
              netCashflow >= 0 ? "text-green-600" : "text-red-600"
            }`}
          >
            {netCashflow >= 0 ? "+" : "-"}
            {formatINR(netCashflow)}
          </p>
        </div>

        <div className="rounded-xl bg-red-600 text-white p-4 mb-3 shadow-sm">
          <p className="text-xs text-red-100 font-medium">
            {t(language, "totalPendingMarket")}
          </p>
          <div className="mt-1 flex items-baseline justify-between">
            <p className="text-2xl font-bold font-mono tabular-nums text-white">
              {formatINR(totalPendingMarketUdhaar)}
            </p>
            <span className="text-xs text-red-100 font-medium">
              {pendingCustomersCount} customers due
            </span>
          </div>
        </div>

        {totalAdvanceMarket > 0 && (
          <div className="rounded-xl border border-green-300 bg-green-100/80 text-green-800 p-3.5 mb-5 flex items-center justify-between">
            <span className="text-xs font-semibold">
              Total {t(language, "advance")} Balance
            </span>
            <span className="text-base font-bold font-mono tabular-nums text-green-700">
              {formatINR(totalAdvanceMarket)}
            </span>
          </div>
        )}

        <div>
          <h3 className="text-xs font-semibold text-[#68736C] mb-2">
            Customers with Pending Balance
          </h3>
          <div className="divide-y divide-[#E6EBE2] border border-[#DCE2D9] rounded-xl overflow-hidden">
            {customerBalances.filter((cb) => cb.balance > 0).length === 0 ? (
              <p className="p-4 text-xs text-[#68736C] text-center bg-[#F4F3EC]">
                No pending udhaar due in the market!
              </p>
            ) : (
              customerBalances
                .filter((cb) => cb.balance > 0)
                .map(({ customer, balance }, idx) => (
                  <motion.button
                    key={customer.id}
                    type="button"
                    custom={idx}
                    variants={FEED_ROW_VARIANTS}
                    initial="hidden"
                    animate="visible"
                    whileTap={SQUASH_TAP}
                    onClick={() => {
                      onSelectCustomer(customer.id);
                      onClose();
                    }}
                    className="w-full px-4 py-3 bg-[#F4F3EC] hover:bg-[#E8EFE9] flex items-center justify-between text-left cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#1E2E27]">
                        {customer.name}
                      </p>
                      <p className="text-xs text-[#68736C]">
                        {t(language, "fatherPrefix")} {customer.fatherName} ·{" "}
                        <span className="font-mono">{customer.uniqueId}</span>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold font-mono tabular-nums text-red-600">
                        {formatINR(balance)}
                      </p>
                      <p className="text-xs text-red-600 font-medium">
                        {t(language, "due")}
                      </p>
                    </div>
                  </motion.button>
                ))
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};
