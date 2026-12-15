import React, { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, IndianRupee, X } from "lucide-react";
import { motion } from "motion/react";
import { Customer, DateFilterMode, LanguageCode, Transaction } from "../types/ledger";
import { t } from "../utils/i18n";
import { filterTransactionsByDate, formatINR } from "../utils/ledgerHelpers";
import {
  ARC_MODAL_VARIANTS,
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
  const [visibleLimit, setVisibleLimit] = useState(80);

  const filteredTx = useMemo(
    () => filterTransactionsByDate(transactions, dateFilter, customDate),
    [transactions, dateFilter, customDate]
  );

  const { totalUdhaar, totalJama, netCashflow } = useMemo(() => {
    let udhaar = 0;
    let jama = 0;
    for (const tx of filteredTx) {
      if (tx.type === "UDHAAR") udhaar += tx.amount;
      else jama += tx.amount;
    }
    return { totalUdhaar: udhaar, totalJama: jama, netCashflow: jama - udhaar };
  }, [filteredTx]);

  const { dueCustomers, totalPendingMarketUdhaar, totalAdvanceMarket } = useMemo(() => {
    const balMap = new Map<string, number>();
    for (const tx of transactions) {
      balMap.set(
        tx.customerId,
        (balMap.get(tx.customerId) || 0) + (tx.type === "UDHAAR" ? tx.amount : -tx.amount)
      );
    }
    const dues: Array<{ customer: Customer; balance: number }> = [];
    let pendingSum = 0;
    let advanceSum = 0;
    for (const c of customers) {
      const bal = balMap.get(c.id) || 0;
      if (bal > 0) {
        pendingSum += bal;
        dues.push({ customer: c, balance: bal });
      } else if (bal < 0) {
        advanceSum += Math.abs(bal);
      }
    }
    dues.sort((a, b) => b.balance - a.balance);
    return {
      dueCustomers: dues,
      totalPendingMarketUdhaar: pendingSum,
      totalAdvanceMarket: advanceSum,
    };
  }, [customers, transactions]);

  const pendingCustomersCount = dueCustomers.length;

  const filterTitle =
    dateFilter === "today"
      ? t(language, "today")
      : dateFilter === "yesterday"
      ? t(language, "yesterday")
      : dateFilter === "custom"
      ? customDate
      : t(language, "allEntries");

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
            {dueCustomers.length === 0 ? (
              <p className="p-4 text-xs text-[#68736C] text-center bg-[#F4F3EC]">
                No pending udhaar due in the market!
              </p>
            ) : (
              <>
                {dueCustomers.slice(0, visibleLimit).map(({ customer, balance }) => (
                  <button
                    key={customer.id}
                    type="button"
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
                  </button>
                ))}
                {dueCustomers.length > visibleLimit && (
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + 100)}
                    className="w-full py-2.5 text-xs font-bold text-[#173B2D] bg-[#E8EFE9] hover:bg-[#DCE6DE] cursor-pointer"
                  >
                    Load More ({dueCustomers.length - visibleLimit} remaining)
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};
