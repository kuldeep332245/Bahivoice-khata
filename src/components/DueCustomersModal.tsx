import React, { useDeferredValue, useMemo, useState } from "react";
import { ChevronRight, Search, Users, X } from "lucide-react";
import { motion } from "motion/react";
import { Customer, LanguageCode, Transaction } from "../types/ledger";
import { t } from "../utils/i18n";
import { formatDateTimeReadable, formatINR } from "../utils/ledgerHelpers";
import {
  ARC_MODAL_VARIANTS,
  SQUASH_TAP,
  STAGED_BACKDROP,
} from "../utils/motionPresets";

interface DueCustomersModalProps {
  language: LanguageCode;
  customers: Customer[];
  transactions: Transaction[];
  onSelectCustomer: (customerId: string) => void;
  onClose: () => void;
}

export const DueCustomersModal: React.FC<DueCustomersModalProps> = ({
  language,
  customers,
  transactions,
  onSelectCustomer,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const deferredQuery = useDeferredValue(searchQuery);
  const [visibleLimit, setVisibleLimit] = useState(80);

  const dueParties = useMemo(() => {
    const txStats = new Map<
      string,
      { count: number; lastDate: string; lastMs: number; balance: number }
    >();
    for (const tx of transactions) {
      const delta = tx.type === "UDHAAR" ? tx.amount : -tx.amount;
      const ms = new Date(tx.createdAt).getTime();
      const existing = txStats.get(tx.customerId);
      if (!existing) {
        txStats.set(tx.customerId, {
          count: 1,
          lastDate: tx.createdAt,
          lastMs: ms,
          balance: delta,
        });
      } else {
        existing.count += 1;
        existing.balance += delta;
        if (ms > existing.lastMs) {
          existing.lastDate = tx.createdAt;
          existing.lastMs = ms;
        }
      }
    }

    return customers
      .map((customer) => {
        const stats = txStats.get(customer.id);
        return {
          customer,
          balance: stats?.balance || 0,
          entryCount: stats?.count || 0,
          lastDate: stats?.lastDate || null,
        };
      })
      .filter((item) => item.balance > 0)
      .sort((a, b) => b.balance - a.balance);
  }, [customers, transactions]);

  const totalMarketDue = useMemo(
    () => dueParties.reduce((sum, item) => sum + item.balance, 0),
    [dueParties]
  );

  const filteredDueParties = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return dueParties;
    return dueParties.filter(({ customer }) => {
      return (
        customer.name.toLowerCase().includes(q) ||
        customer.fatherName.toLowerCase().includes(q) ||
        customer.uniqueId.toLowerCase().includes(q) ||
        customer.mobile.includes(q) ||
        (customer.address || "").toLowerCase().includes(q)
      );
    });
  }, [dueParties, deferredQuery]);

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
        className="w-full max-w-lg bg-[#FCFBF7] rounded-t-3xl sm:rounded-2xl border border-[#DCE2D9] p-5 sm:p-6 shadow-xl max-h-[90vh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-4 shrink-0">
          <div>
            <h2 className="text-lg font-bold text-[#1E2E27]">
              {t(language, "totalPendingMarket")}
            </h2>
            <p className="text-xs text-[#68736C] mt-0.5">
              Sabse zyada udhaar upar · Kisi bhi party par tap karke sari entry dekhein
            </p>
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

        {/* Total Due Banner */}
        <div className="rounded-xl bg-red-600 text-white p-4 mb-4 shadow-sm shrink-0">
          <p className="text-xs text-red-100 font-medium">
            Total Baki Udhaar ({dueParties.length} parties)
          </p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-white">
            {formatINR(totalMarketDue)}
          </p>
        </div>

        {/* Top Search Bar */}
        <div className="relative mb-3.5 shrink-0">
          <Search className="w-4 h-4 text-[#68736C] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setVisibleLimit(80);
            }}
            placeholder="Party name, pita ka naam, ID ya mobile search karein..."
            className="w-full h-11 pl-10 pr-4 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] placeholder:text-[#68736C] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
          />
        </div>

        {/* Sorted Due Customers List (Highest -> Lowest) */}
        <div className="flex-1 overflow-y-auto border border-[#DCE2D9] rounded-xl divide-y divide-[#E6EBE2] bg-[#F4F3EC]">
          {filteredDueParties.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-1.5">
              <Users className="w-7 h-7 text-[#68736C] mx-auto" />
              <p className="text-sm font-semibold text-[#4A554E]">
                {dueParties.length === 0
                  ? "Abhi kisi party par koi udhaar baki nahi hai!"
                  : "Search se koi udhaar party nahi mili."}
              </p>
            </div>
          ) : (
            <>
              {filteredDueParties
                .slice(0, visibleLimit)
                .map(({ customer, balance, entryCount, lastDate }, idx) => (
                  <button
                    key={customer.id}
                    type="button"
                    onClick={() => {
                      onSelectCustomer(customer.id);
                      onClose();
                    }}
                    className="w-full px-4 py-3.5 hover:bg-[#E8EFE9] active:bg-[#DDE6DE] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono font-bold text-[#68736C] shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="text-sm font-bold text-[#1E2E27] truncate">
                          {customer.name}
                        </span>
                        <span className="text-[11px] font-mono text-[#68736C] shrink-0">
                          {customer.uniqueId}
                        </span>
                      </div>
                      <p className="text-xs text-[#4A554E] mt-0.5 truncate">
                        {t(language, "fatherPrefix")} {customer.fatherName}
                        {customer.mobile ? ` · +91 ${customer.mobile}` : ""}
                        {customer.address ? ` · ${customer.address}` : ""}
                      </p>
                      <p className="text-[11px] text-[#68736C] mt-0.5">
                        {entryCount} {entryCount === 1 ? "entry" : "entries"}
                        {lastDate ? ` · Last: ${formatDateTimeReadable(lastDate)}` : ""}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <p className="text-base font-bold font-mono tabular-nums text-red-600">
                          {formatINR(balance)}
                        </p>
                        <p className="text-[11px] font-semibold text-red-600">
                          {t(language, "due")}
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#68736C]" />
                    </div>
                  </button>
                ))}
              {filteredDueParties.length > visibleLimit && (
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 100)}
                  className="w-full py-2.5 text-xs font-bold text-[#173B2D] bg-[#E8EFE9] hover:bg-[#DCE6DE] cursor-pointer"
                >
                  Load More ({filteredDueParties.length - visibleLimit} remaining)
                </button>
              )}
            </>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
