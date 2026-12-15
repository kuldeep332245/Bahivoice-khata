import React, { Suspense, lazy, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Menu,
  MessageCircle,
  Mic,
  Search,
  UserPlus,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { AtmosphericBackground } from "./components/AtmosphericBackground";
import { AuthScreen } from "./components/AuthScreen";
import { PinLockScreen } from "./components/PinLockScreen";
import { SmartVoiceModal } from "./components/SmartVoiceModal";

const AdminPanelScreen = lazy(() =>
  import("./components/AdminPanelScreen").then((m) => ({ default: m.AdminPanelScreen }))
);
const CustomerDetailScreen = lazy(() =>
  import("./components/CustomerDetailScreen").then((m) => ({ default: m.CustomerDetailScreen }))
);
const DailySummaryModal = lazy(() =>
  import("./components/DailySummaryModal").then((m) => ({ default: m.DailySummaryModal }))
);
const DashboardScreen = lazy(() =>
  import("./components/DashboardScreen").then((m) => ({ default: m.DashboardScreen }))
);
const DueCustomersModal = lazy(() =>
  import("./components/DueCustomersModal").then((m) => ({ default: m.DueCustomersModal }))
);
const LanguageSelectorModal = lazy(() =>
  import("./components/LanguageSelectorModal").then((m) => ({ default: m.LanguageSelectorModal }))
);
const EditShopProfileModal = lazy(() =>
  import("./components/MenuAndModals").then((m) => ({ default: m.EditShopProfileModal }))
);
const HamburgerMenuDrawer = lazy(() =>
  import("./components/MenuAndModals").then((m) => ({ default: m.HamburgerMenuDrawer }))
);
const PersonalMessageModal = lazy(() =>
  import("./components/MenuAndModals").then((m) => ({ default: m.PersonalMessageModal }))
);
const RecycleBinModal = lazy(() =>
  import("./components/MenuAndModals").then((m) => ({ default: m.RecycleBinModal }))
);
const SecurityBackupModal = lazy(() =>
  import("./components/MenuAndModals").then((m) => ({ default: m.SecurityBackupModal }))
);
const WhatsAppSettingsModal = lazy(() =>
  import("./components/MenuAndModals").then((m) => ({ default: m.WhatsAppSettingsModal }))
);
const NewCustomerModal = lazy(() =>
  import("./components/NewCustomerModal").then((m) => ({ default: m.NewCustomerModal }))
);
const SubscriptionModal = lazy(() =>
  import("./components/SubscriptionModal").then((m) => ({ default: m.SubscriptionModal }))
);
import {
  Customer,
  DateFilterMode,
  EntryType,
  LanguageCode,
  PendingWhatsAppMessage,
  ShopLedgerState,
  ShopProfile,
  Transaction,
  WhatsAppSettings,
  WhatsAppTemplates,
} from "./types/ledger";
import { t } from "./utils/i18n";
import {
  buildWhatsAppMessage,
  buildWhatsAppUrl,
  filterTransactionsByDate,
  findDuplicateCustomer,
  formatFeedTimestamp,
  formatINR,
  getCustomerBalance,
  getTodayDateKey,
} from "./utils/ledgerHelpers";
import {
  ANTICIPATION_HOVER,
  ARC_MODAL_VARIANTS,
  FEED_ROW_VARIANTS,
  POSE_STAGE_VARIANTS,
  SLOW_IN_OUT_TRANSITION,
  SQUASH_TAP,
  STAGED_BACKDROP,
} from "./utils/motionPresets";
import {
  fetchCloudLedger,
  getActiveMobile,
  hasPendingSync,
  isSessionUnlocked,
  loadLocalLedger,
  loadWhatsAppOutbox,
  saveLocalLedger,
  saveWhatsAppOutbox,
  setActiveMobile,
  setSessionUnlocked,
  syncLedgerToCloud,
} from "./utils/offlineStore";

const FREE_ENTRY_LIMIT = 100;

function getTotalEntriesUsed(state: ShopLedgerState | null): number {
  if (!state) return 0;
  return Math.max(
    state.shop.totalEntriesCreated ?? 0,
    state.transactions.length + state.recycleBin.length
  );
}

function isShopSubscriptionActive(shop: ShopProfile | undefined): boolean {
  if (!shop?.subscription) return false;
  if (shop.subscription.status !== "ACTIVE" || !shop.subscription.expiresAt) {
    return false;
  }
  return new Date(shop.subscription.expiresAt).getTime() > Date.now();
}

export default function App() {
  const [ledger, setLedger] = useState<ShopLedgerState | null>(() => {
    const mobile = getActiveMobile();
    return mobile ? loadLocalLedger(mobile) : null;
  });

  const [unlocked, setUnlocked] = useState<boolean>(() => isSessionUnlocked());
  const [showOnboardingLang, setShowOnboardingLang] = useState(false);

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [pendingSync, setPendingSync] = useState<boolean>(() => {
    const m = getActiveMobile();
    return m ? hasPendingSync(m) : false;
  });

  const [outbox, setOutbox] = useState<PendingWhatsAppMessage[]>(() => {
    const m = getActiveMobile();
    return m ? loadWhatsAppOutbox(m) : [];
  });

  // Navigation & View States
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [showDashboard, setShowDashboard] = useState(false);
  const [homeTab, setHomeTab] = useState<"feed" | "customers">("feed");
  const [dateFilter, setDateFilter] = useState<DateFilterMode>("today");
  const [customDate, setCustomDate] = useState<string>(() => getTodayDateKey());
  const [searchQuery, setSearchQuery] = useState("");

  // Modals & Drawers
  const [showMenu, setShowMenu] = useState(false);
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [showPersonalMessageModal, setShowPersonalMessageModal] = useState(false);
  const [showLanguageModal, setShowLanguageModal] = useState(false);
  const [showNewCustomerModal, setShowNewCustomerModal] = useState(false);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [showDueCustomersModal, setShowDueCustomersModal] = useState(false);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
  const [showRecycleBinModal, setShowRecycleBinModal] = useState(false);
  const [showSecurityModal, setShowSecurityModal] = useState(false);
  const [showSubscriptionModal, setShowSubscriptionModal] = useState(false);
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.location.pathname.replace(/\/+$/, "") === "/admin";
  });

  useEffect(() => {
    function handlePopState() {
      setIsAdminRoute(window.location.pathname.replace(/\/+$/, "") === "/admin");
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // One-time ₹10,000 Udhaar Limit Alert Modal
  const [tenKAlert, setTenKAlert] = useState<{
    customer: Customer;
    balance: number;
  } | null>(null);

  // Toast / Receipt Banner
  const [receiptBanner, setReceiptBanner] = useState<{
    title: string;
    subtitle: string;
    waUrl?: string;
    offlineQueued?: boolean;
  } | null>(null);

  const [serverWaGateway, setServerWaGateway] = useState<{
    configured: boolean;
    provider: string | null;
  }>({ configured: false, provider: null });

  const language: LanguageCode = ledger?.shop.language || "en";

  useEffect(() => {
    if (!ledger || !isOnline) return;
    fetch("/api/whatsapp/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.configured === "boolean") {
          setServerWaGateway({
            configured: data.configured,
            provider: data.provider || null,
          });
        }
      })
      .catch(() => {});
  }, [ledger, isOnline]);

  // Network listeners & auto-sync when connectivity returns
  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
    }
    function handleOffline() {
      setIsOnline(false);
    }
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Sync on startup if online and not dirty, or flush pending changes when back online
  useEffect(() => {
    if (!ledger || !isOnline) return;
    const mobile = ledger.shop.mobile;

    if (hasPendingSync(mobile)) {
      syncLedgerToCloud(ledger).then((res) => {
        if (res.synced && res.data) {
          setLedger(res.data);
          setPendingSync(false);
        } else if (res.subscriptionRequired) {
          setShowSubscriptionModal(true);
        }
      });
    } else {
      fetchCloudLedger(mobile).then((cloudData) => {
        if (cloudData) {
          setLedger(cloudData);
        }
      });
    }

    // Flush queued offline WhatsApp items
    const currentOutbox = loadWhatsAppOutbox(mobile);
    const hasQueued = currentOutbox.some((item) => item.status === "QUEUED_OFFLINE");
    if (hasQueued) {
      const updated = currentOutbox.map((item) =>
        item.status === "QUEUED_OFFLINE"
          ? { ...item, status: "READY" as const }
          : item
      );
      setOutbox(updated);
      saveWhatsAppOutbox(mobile, updated);

      currentOutbox
        .filter((i) => i.status === "QUEUED_OFFLINE")
        .forEach((item) => {
          fetch("/api/whatsapp/send", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mobile: item.mobile,
              message: item.message,
              webhookUrl: ledger.whatsappSettings.webhookUrl,
              senderNumber: ledger.whatsappSettings.senderNumber,
            }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((json) => {
              if (json?.autoSent) {
                setOutbox((prev) => {
                  const next = prev.map((entry) =>
                    entry.id === item.id ? { ...entry, status: "SENT" as const } : entry
                  );
                  saveWhatsAppOutbox(mobile, next);
                  return next;
                });
              }
            })
            .catch(() => {});
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

  // Auto-refresh subscription status on window focus when verification is pending
  useEffect(() => {
    if (!ledger || !isOnline) return;
    if (ledger.shop.subscription?.status !== "PENDING_VERIFICATION") return;

    const mobile = ledger.shop.mobile;
    function refreshSubStatus() {
      if (document.visibilityState !== "visible") return;
      fetch(`/api/subscription/status/${encodeURIComponent(mobile)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (json?.ok && json.data) {
            saveLocalLedger(json.data, false);
            setLedger(json.data);
            if (json.subscriptionActive) {
              const sub = json.data.shop.subscription;
              setReceiptBanner({
                title: `${sub?.planName || "Unlimited Plan"} Activated!`,
                subtitle: `Payment confirm ho gaya${sub?.receiptNo ? ` · Receipt: ${sub.receiptNo}` : ""}. Ab unlimited entries add karein!`,
              });
            }
          }
        })
        .catch(() => {});
    }

    window.addEventListener("focus", refreshSubStatus);
    document.addEventListener("visibilitychange", refreshSubStatus);
    return () => {
      window.removeEventListener("focus", refreshSubStatus);
      document.removeEventListener("visibilitychange", refreshSubStatus);
    };
  }, [ledger, isOnline]);

  function commitLedgerChange(next: ShopLedgerState) {
    setLedger(next);
    saveLocalLedger(next, true);
    setPendingSync(true);

    if (isOnline) {
      syncLedgerToCloud(next).then((res) => {
        if (res.synced && res.data) {
          setLedger(res.data);
          setPendingSync(false);
        } else if (res.subscriptionRequired) {
          setShowSubscriptionModal(true);
        }
      });
    }
  }

  function handleAuthenticated(data: ShopLedgerState, isNewUser: boolean) {
    setActiveMobile(data.shop.mobile);
    saveLocalLedger(data, false);
    setPendingSync(false);
    setLedger(data);
    setOutbox(loadWhatsAppOutbox(data.shop.mobile));
    setUnlocked(true);
    setSessionUnlocked(true);
    if (isNewUser) {
      setShowOnboardingLang(true);
    }
  }

  function handleSignOut() {
    setActiveMobile(null);
    setSessionUnlocked(false);
    setLedger(null);
    setSelectedCustomerId(null);
    setShowMenu(false);
  }

  async function triggerWhatsAppReceipt(params: {
    shopState: ShopLedgerState;
    customer: Customer;
    kind: "UDHAAR" | "JAMA" | "REMINDER";
    amount: number;
    oldBalance: number;
    newBalance: number;
    customMessage?: string;
  }) {
    const {
      shopState,
      customer,
      kind,
      amount,
      oldBalance,
      newBalance,
      customMessage,
    } = params;

    const template =
      kind === "UDHAAR"
        ? shopState.templates.udhaar
        : kind === "JAMA"
        ? shopState.templates.jama
        : shopState.templates.reminder;

    const message =
      customMessage ||
      buildWhatsAppMessage({
        template,
        shopName: shopState.shop.shopName,
        customer,
        amount,
        oldBalance,
        newBalance,
      });

    if (!customer.mobile || customer.mobile.replace(/\D/g, "").length < 10) {
      setReceiptBanner({
        title: `Entry Saved · ${customer.name} (${formatINR(amount)} ${kind})`,
        subtitle: `New Balance: ${formatINR(newBalance)} (Add customer mobile to send WhatsApp)`,
      });
      return;
    }

    const waUrl = buildWhatsAppUrl(customer.mobile, message);

    const outboxItem: PendingWhatsAppMessage = {
      id: `wa-${Date.now()}`,
      customerId: customer.id,
      customerName: customer.name,
      fatherName: customer.fatherName,
      customerUniqueId: customer.uniqueId,
      mobile: customer.mobile,
      message,
      waUrl,
      kind,
      createdAt: new Date().toISOString(),
      status: isOnline ? "READY" : "QUEUED_OFFLINE",
    };

    if (!isOnline) {
      const nextOutbox = [outboxItem, ...outbox];
      setOutbox(nextOutbox);
      saveWhatsAppOutbox(shopState.shop.mobile, nextOutbox);
      setReceiptBanner({
        title: `${customer.name} · ${formatINR(amount)} ${kind}`,
        subtitle: "Saved offline. WhatsApp receipt queued until internet returns.",
        offlineQueued: true,
      });
      return;
    }

    let autoSent = false;
    let gatewayWarning: string | undefined;
    try {
      const res = await fetch("/api/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mobile: customer.mobile,
          message,
          webhookUrl: shopState.whatsappSettings.webhookUrl,
          senderNumber: shopState.whatsappSettings.senderNumber,
        }),
      });
      const json = await res.json();
      if (json.autoSent) {
        autoSent = true;
        outboxItem.status = "SENT";
      } else if (json.warning) {
        gatewayWarning = json.warning;
      }
    } catch {
      // fallback to link
    }

    const nextOutbox = [outboxItem, ...outbox];
    setOutbox(nextOutbox);
    saveWhatsAppOutbox(shopState.shop.mobile, nextOutbox);

    setReceiptBanner({
      title: autoSent
        ? `WhatsApp Sent Automatically · ${customer.name}`
        : `Entry Saved · ${customer.name} (${formatINR(amount)} ${kind})`,
      subtitle: autoSent
        ? `Sent to +91 ${customer.mobile} · New Balance: ${formatINR(newBalance)}`
        : gatewayWarning
        ? `Prev: ${formatINR(oldBalance)} -> New Balance: ${formatINR(newBalance)} (${gatewayWarning})`
        : `Prev: ${formatINR(oldBalance)} -> New Balance: ${formatINR(newBalance)}`,
      waUrl: autoSent ? undefined : waUrl,
    });
  }

  function handleAddCustomer(customer: Customer) {
    if (!ledger) return;
    const existingDup = findDuplicateCustomer(
      ledger.customers,
      customer.name,
      customer.fatherName,
      customer.mobile
    );
    if (existingDup) {
      setShowNewCustomerModal(false);
      setSelectedCustomerId(existingDup.id);
      return;
    }
    const next: ShopLedgerState = {
      ...ledger,
      customers: [...ledger.customers, customer],
    };
    commitLedgerChange(next);
    setShowNewCustomerModal(false);
    setSelectedCustomerId(customer.id);
  }

  function evaluateTenKAlert(
    currentAlerted: string[] | undefined,
    customer: Customer,
    newBalance: number
  ): { nextAlerted: string[]; triggered: boolean } {
    const prevList = currentAlerted || [];
    if (newBalance >= 10000) {
      if (!prevList.includes(customer.id)) {
        return { nextAlerted: [...prevList, customer.id], triggered: true };
      }
      return { nextAlerted: prevList, triggered: false };
    }
    if (prevList.includes(customer.id)) {
      return {
        nextAlerted: prevList.filter((id) => id !== customer.id),
        triggered: false,
      };
    }
    return { nextAlerted: prevList, triggered: false };
  }

  function handleVoiceConfirm(params: {
    customer: Customer;
    isNewCustomer?: boolean;
    type: EntryType;
    amount: number;
    narration: string;
    source: "VOICE";
  }) {
    if (!ledger) return;
    const usedCount = getTotalEntriesUsed(ledger);
    if (!isShopSubscriptionActive(ledger.shop) && usedCount >= FREE_ENTRY_LIMIT) {
      setShowVoiceModal(false);
      setShowSubscriptionModal(true);
      return;
    }

    const { customer: rawCustomer, isNewCustomer, type, amount, narration } = params;
    const existingDup = isNewCustomer
      ? findDuplicateCustomer(
          ledger.customers,
          rawCustomer.name,
          rawCustomer.fatherName,
          rawCustomer.mobile
        )
      : null;
    const customer = existingDup || rawCustomer;
    const shouldAddNewCustomer = Boolean(isNewCustomer && !existingDup);

    const oldBalance = getCustomerBalance(customer.id, ledger.transactions);
    const newBalance =
      type === "UDHAAR" ? oldBalance + amount : oldBalance - amount;

    const newTx: Transaction = {
      id: `tx-${Date.now()}`,
      customerId: customer.id,
      type,
      amount,
      narration,
      createdAt: new Date().toISOString(),
      source: "VOICE",
      pendingSync: !isOnline,
    };

    const nextCustomers = shouldAddNewCustomer
      ? [...ledger.customers, customer]
      : ledger.customers;

    const alertCheck = evaluateTenKAlert(
      ledger.tenKAlertedCustomerIds,
      customer,
      newBalance
    );

    const nextState: ShopLedgerState = {
      ...ledger,
      shop: {
        ...ledger.shop,
        totalEntriesCreated: usedCount + 1,
      },
      customers: nextCustomers,
      transactions: [newTx, ...ledger.transactions],
      tenKAlertedCustomerIds: alertCheck.nextAlerted,
    };

    commitLedgerChange(nextState);
    setShowVoiceModal(false);

    if (alertCheck.triggered) {
      setTenKAlert({ customer, balance: newBalance });
    }

    if (nextState.whatsappSettings.autoSendOnEntry) {
      triggerWhatsAppReceipt({
        shopState: nextState,
        customer,
        kind: type,
        amount,
        oldBalance,
        newBalance,
      });
    }
  }

  function handleSaveManualEntry(
    customer: Customer,
    payload: {
      id?: string;
      type: EntryType;
      amount: number;
      narration: string;
      photoDataUrl?: string;
    }
  ) {
    if (!ledger) return;
    const usedCount = getTotalEntriesUsed(ledger);
    if (!payload.id && !isShopSubscriptionActive(ledger.shop) && usedCount >= FREE_ENTRY_LIMIT) {
      setShowSubscriptionModal(true);
      return;
    }

    const oldBalance = getCustomerBalance(customer.id, ledger.transactions);

    let nextTransactions: Transaction[];
    if (payload.id) {
      nextTransactions = ledger.transactions.map((tx) =>
        tx.id === payload.id
          ? {
              ...tx,
              type: payload.type,
              amount: payload.amount,
              narration: payload.narration,
              photoDataUrl: payload.photoDataUrl,
              updatedAt: new Date().toISOString(),
              pendingSync: !isOnline,
            }
          : tx
      );
    } else {
      const newTx: Transaction = {
        id: `tx-${Date.now()}`,
        customerId: customer.id,
        type: payload.type,
        amount: payload.amount,
        narration: payload.narration,
        photoDataUrl: payload.photoDataUrl,
        createdAt: new Date().toISOString(),
        source: "MANUAL",
        pendingSync: !isOnline,
      };
      nextTransactions = [newTx, ...ledger.transactions];
    }

    const newBalance = getCustomerBalance(customer.id, nextTransactions);
    const alertCheck = evaluateTenKAlert(
      ledger.tenKAlertedCustomerIds,
      customer,
      newBalance
    );

    const nextState: ShopLedgerState = {
      ...ledger,
      shop: {
        ...ledger.shop,
        totalEntriesCreated: payload.id ? usedCount : usedCount + 1,
      },
      transactions: nextTransactions,
      tenKAlertedCustomerIds: alertCheck.nextAlerted,
    };
    commitLedgerChange(nextState);

    if (alertCheck.triggered) {
      setTenKAlert({ customer, balance: newBalance });
    }

    if (!payload.id && nextState.whatsappSettings.autoSendOnEntry) {
      triggerWhatsAppReceipt({
        shopState: nextState,
        customer,
        kind: payload.type,
        amount: payload.amount,
        oldBalance,
        newBalance,
      });
    }
  }

  function handleDeleteTransaction(tx: Transaction) {
    if (!ledger) return;
    const customer = ledger.customers.find((c) => c.id === tx.customerId);
    const binItem = {
      id: `bin-${Date.now()}`,
      transaction: tx,
      customerName: customer?.name || "Unknown",
      fatherName: customer?.fatherName || "",
      customerUniqueId: customer?.uniqueId || "",
      deletedAt: new Date().toISOString(),
    };

    const next: ShopLedgerState = {
      ...ledger,
      transactions: ledger.transactions.filter((item) => item.id !== tx.id),
      recycleBin: [binItem, ...ledger.recycleBin],
    };
    commitLedgerChange(next);
    setReceiptBanner({
      title: t(language, "movedToRecycleBin"),
      subtitle: `${binItem.customerName} · ${formatINR(tx.amount)} ${tx.type}`,
    });
  }

  function handleRestoreFromBin(itemId: string) {
    if (!ledger) return;
    const found = ledger.recycleBin.find((b) => b.id === itemId);
    if (!found) return;
    const next: ShopLedgerState = {
      ...ledger,
      transactions: [found.transaction, ...ledger.transactions],
      recycleBin: ledger.recycleBin.filter((b) => b.id !== itemId),
    };
    commitLedgerChange(next);
  }

  function handlePermanentDelete(itemId: string) {
    if (!ledger) return;
    const next: ShopLedgerState = {
      ...ledger,
      recycleBin: ledger.recycleBin.filter((b) => b.id !== itemId),
    };
    commitLedgerChange(next);
  }

  async function handleSaveShopProfile(updated: {
    shopkeeperName: string;
    shopName: string;
    shopAddress: string;
    mobile: string;
    shopLogoDataUrl?: string;
  }): Promise<{ ok: boolean; error?: string }> {
    if (!ledger) return { ok: false, error: "Not signed in." };
    const oldMobile = ledger.shop.mobile;

    if (isOnline) {
      try {
        const res = await fetch("/api/shop/update-profile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            oldMobile,
            ...updated,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          return { ok: false, error: json.error || "Could not update shop profile." };
        }
        const serverData = json.data as ShopLedgerState;
        setActiveMobile(serverData.shop.mobile);
        saveLocalLedger(serverData, false);
        setLedger(serverData);
        setPendingSync(false);
        return { ok: true };
      } catch {
        // fallback to local update below if network failed
      }
    }

    const nextState: ShopLedgerState = {
      ...ledger,
      shop: {
        ...ledger.shop,
        ...updated,
        shopLogoDataUrl: updated.shopLogoDataUrl ? updated.shopLogoDataUrl : undefined,
      },
    };
    setActiveMobile(updated.mobile);
    commitLedgerChange(nextState);
    return { ok: true };
  }

  const customerMap = useMemo(() => {
    const map = new Map<string, Customer>();
    if (ledger) {
      for (const c of ledger.customers) {
        map.set(c.id, c);
      }
    }
    return map;
  }, [ledger]);

  const filteredLifoTransactions = useMemo(() => {
    if (!ledger) return [];
    const q = searchQuery.trim().toLowerCase();
    // When searching, search across ALL dates (10 months+ history included)
    const baseList = q
      ? [...ledger.transactions].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )
      : filterTransactionsByDate(ledger.transactions, dateFilter, customDate);

    if (!q) return baseList;
    return baseList.filter((tx) => {
      const c = customerMap.get(tx.customerId);
      if (!c) return false;
      return (
        c.name.toLowerCase().includes(q) ||
        c.fatherName.toLowerCase().includes(q) ||
        c.uniqueId.toLowerCase().includes(q) ||
        c.mobile.includes(q) ||
        tx.narration.toLowerCase().includes(q)
      );
    });
  }, [ledger, dateFilter, customDate, searchQuery, customerMap]);

  const filteredCustomersList = useMemo(() => {
    if (!ledger) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = [...ledger.customers];
    if (!q) return list;
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.fatherName.toLowerCase().includes(q) ||
        c.uniqueId.toLowerCase().includes(q) ||
        c.mobile.includes(q)
    );
  }, [ledger, searchQuery]);

  const dayStats = useMemo(() => {
    if (!ledger) {
      return { udhaar: 0, jama: 0, netCash: 0, totalMarketDue: 0 };
    }
    const txs = filterTransactionsByDate(
      ledger.transactions,
      dateFilter,
      customDate
    );
    const udhaar = txs
      .filter((x) => x.type === "UDHAAR")
      .reduce((s, x) => s + x.amount, 0);
    const jama = txs
      .filter((x) => x.type === "JAMA")
      .reduce((s, x) => s + x.amount, 0);

    const totalMarketDue = ledger.customers.reduce((sum, c) => {
      const bal = getCustomerBalance(c.id, ledger.transactions);
      return bal > 0 ? sum + bal : sum;
    }, 0);

    return {
      udhaar,
      jama,
      netCash: jama - udhaar,
      totalMarketDue,
    };
  }, [ledger, dateFilter, customDate]);

  // 0. Dedicated Owner Admin Panel (/admin) — completely separate from user screens
  if (isAdminRoute) {
    return (
      <MotionConfig reducedMotion="user">
        <AtmosphericBackground />
        <Suspense fallback={null}>
          <AdminPanelScreen
            onBackToApp={() => {
              window.history.pushState(null, "", "/");
              setIsAdminRoute(false);
            }}
          />
        </Suspense>
      </MotionConfig>
    );
  }

  // 1. Auth screen if not logged in
  if (!ledger) {
    return (
      <MotionConfig reducedMotion="user">
        <AtmosphericBackground />
        <AuthScreen onAuthenticated={handleAuthenticated} />
      </MotionConfig>
    );
  }

  // 2. PIN / Biometric lock screen if PIN configured and session not yet unlocked
  if (ledger.shop.pinHash && !unlocked) {
    return (
      <MotionConfig reducedMotion="user">
        <AtmosphericBackground />
        <PinLockScreen
          shopName={ledger.shop.shopName}
          language={language}
          pinHash={ledger.shop.pinHash}
          biometricEnabled={ledger.shop.biometricEnabled}
          onUnlock={() => {
            setUnlocked(true);
            setSessionUnlocked(true);
          }}
          onSignOut={handleSignOut}
        />
      </MotionConfig>
    );
  }

  // 3. Customer Detail Screen
  const selectedCustomer = selectedCustomerId
    ? customerMap.get(selectedCustomerId) || null
    : null;

  const tenKAlertModal = (
    <AnimatePresence>
      {tenKAlert && (
        <motion.div
          variants={STAGED_BACKDROP}
          initial="hidden"
          animate="visible"
          exit="exit"
          className="fixed inset-0 z-[60] bg-slate-950/60 flex items-center justify-center p-4"
        >
          <motion.div
            variants={ARC_MODAL_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="w-full max-w-sm bg-[#FCFBF7] rounded-2xl border border-red-300 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <motion.div
                animate={{ rotate: [0, -10, 8, -4, 0] }}
                transition={{ duration: 0.45 }}
                className="w-11 h-11 rounded-xl bg-red-100 border border-red-200 text-red-600 flex items-center justify-center shrink-0"
              >
                <AlertTriangle className="w-6 h-6" />
              </motion.div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-red-700">
                  ₹10,000+ Udhaar Alert!
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Customer ka udhaar ₹10,000 limit par pahunch gaya hai.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 space-y-1">
              <p className="text-sm font-bold text-slate-900">
                {tenKAlert.customer.name}{" "}
                <span className="font-mono text-xs text-slate-500">
                  ({tenKAlert.customer.uniqueId})
                </span>
              </p>
              <p className="text-xs text-slate-600">
                {t(language, "fatherPrefix")} {tenKAlert.customer.fatherName}
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-red-600 pt-1">
                {formatINR(tenKAlert.balance)} {t(language, "due")}
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              {tenKAlert.customer.mobile && (
                <motion.a
                  whileTap={SQUASH_TAP}
                  href={buildWhatsAppUrl(
                    tenKAlert.customer.mobile,
                    buildWhatsAppMessage({
                      template: ledger.templates.reminder,
                      shopName: ledger.shop.shopName,
                      customer: tenKAlert.customer,
                      amount: tenKAlert.balance,
                      oldBalance: tenKAlert.balance,
                      newBalance: tenKAlert.balance,
                    })
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setTenKAlert(null)}
                  className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>WhatsApp</span>
                </motion.a>
              )}
              <motion.button
                type="button"
                whileTap={SQUASH_TAP}
                onClick={() => {
                  const cid = tenKAlert.customer.id;
                  setTenKAlert(null);
                  setSelectedCustomerId(cid);
                }}
                className="flex-1 h-11 rounded-xl border border-[#C6D4C8] bg-[#E8EFE9] hover:bg-[#DCE6DE] text-[#2C4A3E] text-xs font-semibold cursor-pointer"
              >
                Open Ledger
              </motion.button>
              <motion.button
                type="button"
                whileTap={SQUASH_TAP}
                onClick={() => setTenKAlert(null)}
                className="h-11 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                OK
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  const totalEntriesUsed = getTotalEntriesUsed(ledger);
  const entryQuotaReached =
    !isShopSubscriptionActive(ledger.shop) && totalEntriesUsed >= FREE_ENTRY_LIMIT;

  const subscriptionModalNode = (
    <Suspense fallback={null}>
      <AnimatePresence>
        {showSubscriptionModal && (
          <SubscriptionModal
            shop={ledger.shop}
            totalEntriesUsed={totalEntriesUsed}
            limitReached={entryQuotaReached}
            isOnline={isOnline}
            onPlanUpdated={(updatedLedger) => {
              saveLocalLedger(updatedLedger, false);
              setLedger(updatedLedger);
              setPendingSync(false);
            }}
            onClose={() => setShowSubscriptionModal(false)}
          />
        )}
      </AnimatePresence>
    </Suspense>
  );

  if (selectedCustomer) {
    return (
      <MotionConfig reducedMotion="user">
        <AtmosphericBackground />
        <Suspense fallback={null}>
          <CustomerDetailScreen
            shop={ledger.shop}
            language={language}
            customer={selectedCustomer}
            transactions={ledger.transactions}
            templates={ledger.templates}
            entryQuotaReached={entryQuotaReached}
            onRequireSubscription={() => setShowSubscriptionModal(true)}
            onBack={() => setSelectedCustomerId(null)}
            onSaveManualEntry={(payload) =>
              handleSaveManualEntry(selectedCustomer, payload)
            }
            onDeleteTransaction={handleDeleteTransaction}
            onTriggerWhatsApp={({ customer, message, kind }) => {
              const bal = Math.max(
                0,
                getCustomerBalance(customer.id, ledger.transactions)
              );
              triggerWhatsAppReceipt({
                shopState: ledger,
                customer,
                kind,
                amount: bal,
                oldBalance: bal,
                newBalance: bal,
                customMessage: message,
              });
            }}
          />
        </Suspense>

        <AnimatePresence>
          {receiptBanner && (
            <motion.div
              variants={ARC_MODAL_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="fixed top-16 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-md bg-[#FCFBF7] border border-[#DCE2D9] text-[#1E2E27] rounded-2xl p-3.5 shadow-xl flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">{receiptBanner.title}</p>
                <p className="text-[11px] text-slate-600 truncate mt-0.5">
                  {receiptBanner.subtitle}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {receiptBanner.waUrl && (
                  <motion.a
                    whileTap={SQUASH_TAP}
                    href={receiptBanner.waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Send</span>
                  </motion.a>
                )}
                <button
                  type="button"
                  onClick={() => setReceiptBanner(null)}
                  aria-label="Dismiss"
                  className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {tenKAlertModal}
        {subscriptionModalNode}
      </MotionConfig>
    );
  }

  if (showDashboard) {
    return (
      <MotionConfig reducedMotion="user">
        <AtmosphericBackground />
        <Suspense fallback={null}>
          <DashboardScreen
            shop={ledger.shop}
            language={language}
            customers={ledger.customers}
            transactions={ledger.transactions}
            reminderTemplate={ledger.templates.reminder}
            isOnline={isOnline}
            onSyncNow={async () => {
              const res = await syncLedgerToCloud(ledger);
              if (res.synced && res.data) {
                setLedger(res.data);
                setPendingSync(false);
              }
            }}
            onSelectCustomer={(cid) => setSelectedCustomerId(cid)}
            onBack={() => setShowDashboard(false)}
          />
        </Suspense>
        {tenKAlertModal}
        {subscriptionModalNode}
      </MotionConfig>
    );
  }

  // 4. Home Ledger Screen
  return (
    <MotionConfig reducedMotion="user">
    <AtmosphericBackground />
    <div className="relative z-10 min-h-screen pb-24">
      {/* Compact Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-[#173B2D] border-b border-[#0E281E] text-white shadow-md">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
          <motion.button
            type="button"
            whileTap={SQUASH_TAP}
            onClick={() => setShowMenu(true)}
            aria-label="Open menu"
            className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-xl text-white hover:bg-white/15 cursor-pointer shrink-0"
          >
            <Menu className="w-6 h-6" />
          </motion.button>

          <div className="flex items-center justify-center gap-2.5 min-w-0 flex-1">
            {ledger.shop.shopLogoDataUrl && (
              <img
                src={ledger.shop.shopLogoDataUrl}
                alt={ledger.shop.shopName}
                className="w-8 h-8 rounded-lg object-cover border-2 border-white/30 shadow-xs shrink-0"
              />
            )}
            <h1 className="text-base sm:text-lg font-bold text-white truncate tracking-tight">
              {ledger.shop.shopName}
            </h1>
          </div>

          <motion.button
            type="button"
            whileHover={ANTICIPATION_HOVER}
            whileTap={SQUASH_TAP}
            onClick={() => setShowDueCustomersModal(true)}
            className={`min-h-[38px] px-3 rounded-xl border text-xs font-bold font-mono tabular-nums whitespace-nowrap shrink-0 shadow-sm cursor-pointer ${
              dayStats.totalMarketDue > 0
                ? "bg-red-600 hover:bg-red-500 border-red-400/60 text-white"
                : "bg-emerald-600 hover:bg-emerald-500 border-emerald-400/60 text-white"
            }`}
          >
            {formatINR(dayStats.totalMarketDue)} {t(language, "due")}
          </motion.button>
        </div>
      </header>

      {/* Offline / Pending Sync Notice */}
      {(!isOnline || pendingSync) && (
        <div className="bg-[#FAF0EA]/95 border-b border-[#E9C8B6] px-4 py-2">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-2 text-xs text-[#9A3D17]">
            <div className="flex items-center gap-2 font-medium">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>
                {!isOnline
                  ? t(language, "offlineBanner")
                  : `${t(language, "pendingSync")}...`}
              </span>
            </div>
            {isOnline && pendingSync && (
              <button
                type="button"
                onClick={() =>
                  syncLedgerToCloud(ledger).then((res) => {
                    if (res.synced && res.data) {
                      setLedger(res.data);
                      setPendingSync(false);
                    }
                  })
                }
                className="font-bold underline shrink-0 cursor-pointer"
              >
                {t(language, "syncNow")}
              </button>
            )}
          </div>
        </div>
      )}

      {/* WhatsApp Receipt Confirmation Banner */}
      <AnimatePresence>
      {receiptBanner && (
        <motion.div
          variants={ARC_MODAL_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="exit"
          className="max-w-6xl mx-auto px-4 sm:px-6 pt-3"
        >
          <div className="rounded-2xl bg-[#FCFBF7]/95 border border-[#DCE2D9] text-[#1E2E27] px-4 py-3 flex items-center justify-between gap-3 shadow-sm">
            <div className="flex items-start gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">
                  {receiptBanner.title}
                </p>
                <p className="text-[11px] text-slate-600 truncate mt-0.5">
                  {receiptBanner.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {receiptBanner.waUrl && (
                <motion.a
                  whileTap={SQUASH_TAP}
                  href={receiptBanner.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Send WhatsApp</span>
                </motion.a>
              )}
              <button
                type="button"
                onClick={() => setReceiptBanner(null)}
                aria-label="Dismiss notification"
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </motion.div>
      )}
      </AnimatePresence>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-4">
        <div className="lg:grid lg:grid-cols-12 lg:gap-6 items-start">
          {/* Main Column: Mobile Summary, Date Filter, Search & LIFO Feed */}
          <div className="lg:col-span-8 space-y-3.5">
            {/* Mobile Quick Udhaar / Jama Totals Strip */}
            <div className="grid grid-cols-2 gap-2.5 lg:hidden">
              <motion.button
                type="button"
                whileTap={SQUASH_TAP}
                onClick={() => setShowSummaryModal(true)}
                className="bg-white/[0.98] border border-[#B9C9BC] border-l-4 border-l-red-600 rounded-xl px-3.5 py-2.5 text-left shadow-md shadow-[#173B2D]/8 cursor-pointer"
              >
                <p className="text-[11px] font-bold text-red-700 uppercase tracking-wide">
                  {t(language, "udhaar")}
                </p>
                <p className="text-base font-bold font-mono tabular-nums text-red-700 mt-0.5">
                  {formatINR(dayStats.udhaar)}
                </p>
              </motion.button>
              <motion.button
                type="button"
                whileTap={SQUASH_TAP}
                onClick={() => setShowSummaryModal(true)}
                className="bg-white/[0.98] border border-[#B9C9BC] border-l-4 border-l-emerald-600 rounded-xl px-3.5 py-2.5 text-left shadow-md shadow-[#173B2D]/8 cursor-pointer"
              >
                <p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wide">
                  {t(language, "jama")}
                </p>
                <p className="text-base font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                  {formatINR(dayStats.jama)}
                </p>
              </motion.button>
            </div>

            {/* Date Filter & Customers Bar */}
            <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[#173B2D] border border-[#0E281E] rounded-xl shadow-md">
              {(
                [
                  { id: "today", label: t(language, "today") },
                  { id: "yesterday", label: t(language, "yesterday") },
                  { id: "all", label: t(language, "allEntries") },
                ] as const
              ).map((item) => {
                const active = homeTab === "feed" && dateFilter === item.id;
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={SQUASH_TAP}
                    onClick={() => {
                      setHomeTab("feed");
                      setDateFilter(item.id);
                    }}
                    className={`relative flex-1 min-h-[38px] px-2.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? "text-[#173B2D]"
                        : "text-emerald-100/90 hover:bg-white/12 hover:text-white"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="homeDatePill"
                        transition={SLOW_IN_OUT_TRANSITION}
                        className="absolute inset-0 bg-white rounded-lg shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </motion.button>
                );
              })}

              <motion.button
                type="button"
                whileTap={SQUASH_TAP}
                onClick={() => setHomeTab("customers")}
                className={`relative lg:hidden min-h-[38px] px-2.5 rounded-lg text-xs font-bold flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
                  homeTab === "customers"
                    ? "text-[#173B2D]"
                    : "text-emerald-100/90 hover:bg-white/12 hover:text-white"
                }`}
              >
                {homeTab === "customers" && (
                  <motion.span
                    layoutId="homeDatePill"
                    transition={SLOW_IN_OUT_TRANSITION}
                    className="absolute inset-0 bg-white rounded-lg shadow-sm"
                  />
                )}
                <Users className="w-3.5 h-3.5 shrink-0 relative z-10" />
                <span className="relative z-10">{t(language, "allCustomers")}</span>
              </motion.button>

              <label
                className={`relative min-h-[38px] px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  homeTab === "feed" && dateFilter === "custom"
                    ? "bg-white text-[#173B2D] shadow-sm"
                    : "text-emerald-100/90 hover:bg-white/12 hover:text-white"
                }`}
              >
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <input
                  type="date"
                  value={customDate}
                  onChange={(e) => {
                    setCustomDate(e.target.value);
                    setHomeTab("feed");
                    setDateFilter("custom");
                  }}
                  aria-label="Custom date picker"
                  className="bg-transparent text-xs font-bold focus:outline-none w-[108px] cursor-pointer"
                />
              </label>
            </div>

            {/* Search Bar */}
            <div className="relative">
              <Search className="w-4 h-4 text-[#2C4A3E] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(language, "searchPlaceholder")}
                className="w-full h-11 pl-10 pr-4 rounded-xl border border-[#B9C9BC] bg-white/[0.98] text-sm text-[#1E2E27] placeholder:text-[#68736C] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#173B2D]"
              />
            </div>

            {searchQuery.trim() && homeTab === "feed" && (
              <p className="text-xs text-[#D94E1F] font-bold px-1">
                Showing matching entries across all dates &amp; months
              </p>
            )}

            {/* Mobile Customers Directory View OR LIFO Transaction Feed */}
            <AnimatePresence mode="wait">
            {homeTab === "customers" ? (
              <motion.section
                key="tab-customers"
                variants={POSE_STAGE_VARIANTS}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="bg-white/[0.98] border border-[#B9C9BC] rounded-2xl overflow-hidden shadow-lg shadow-[#173B2D]/10"
              >
                {filteredCustomersList.length === 0 ? (
                  <div className="py-12 px-5 text-center text-sm text-[#68736C]">
                    No customers match your search.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E4EBE4]">
                    {filteredCustomersList.map((cust, idx) => {
                      const bal = getCustomerBalance(cust.id, ledger.transactions);
                      return (
                        <motion.button
                          key={cust.id}
                          type="button"
                          custom={idx}
                          variants={FEED_ROW_VARIANTS}
                          initial="hidden"
                          animate="visible"
                          whileTap={SQUASH_TAP}
                          onClick={() => setSelectedCustomerId(cust.id)}
                          className="w-full px-4 sm:px-5 py-3.5 hover:bg-[#EAF1EC] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-10 h-10 rounded-xl font-bold text-xs flex items-center justify-center shrink-0 border ${
                                bal > 0
                                  ? "bg-red-50 border-red-200 text-red-700"
                                  : bal < 0
                                  ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                  : "bg-[#E3EDE6] border-[#B9C9BC] text-[#173B2D]"
                              }`}
                            >
                              {cust.name.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-baseline gap-2">
                                <span className="text-base font-bold text-slate-900 truncate">
                                  {cust.name}
                                </span>
                                <span className="text-xs font-mono text-slate-500 shrink-0">
                                  {cust.uniqueId}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 mt-0.5 truncate">
                                {t(language, "fatherPrefix")} {cust.fatherName}
                                {cust.mobile ? ` · +91 ${cust.mobile}` : ""}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p
                              className={`text-base font-bold font-mono tabular-nums ${
                                bal > 0
                                  ? "text-red-600"
                                  : bal < 0
                                  ? "text-green-600"
                                  : "text-slate-700"
                              }`}
                            >
                              {formatINR(bal)}
                            </p>
                            <p
                              className={`text-xs font-semibold ${
                                bal > 0
                                  ? "text-red-600"
                                  : bal < 0
                                  ? "text-green-600"
                                  : "text-emerald-600"
                              }`}
                            >
                              {bal > 0
                                ? t(language, "due")
                                : bal < 0
                                ? t(language, "advance")
                                : t(language, "settled")}
                            </p>
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                )}
              </motion.section>
            ) : (
              <motion.section
                key={`tab-feed-${dateFilter}`}
                variants={POSE_STAGE_VARIANTS}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="bg-white/[0.98] border border-[#B9C9BC] rounded-2xl overflow-hidden shadow-lg shadow-[#173B2D]/10"
              >
                {filteredLifoTransactions.length === 0 ? (
                  <div className="py-12 px-5 text-center space-y-2">
                    <p className="text-sm font-semibold text-[#1E2E27]">
                      {t(language, "noEntriesForFilter")}
                    </p>
                    <p className="text-xs text-[#68736C]">
                      {t(language, "tapMicHint")}
                    </p>
                    {ledger.transactions.length > 0 && dateFilter !== "all" && (
                      <motion.button
                        type="button"
                        whileTap={SQUASH_TAP}
                        onClick={() => setDateFilter("all")}
                        className="mt-2 px-4 py-2 rounded-xl bg-[#173B2D] text-white text-xs font-bold cursor-pointer shadow-sm"
                      >
                        View {t(language, "allEntries")} ({ledger.transactions.length})
                      </motion.button>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-[#E4EBE4]">
                    {filteredLifoTransactions.map((tx, idx) => {
                      const cust = customerMap.get(tx.customerId);
                      if (!cust) return null;
                      const netBalance = getCustomerBalance(
                        cust.id,
                        ledger.transactions
                      );

                      return (
                        <motion.button
                          key={tx.id}
                          type="button"
                          custom={idx}
                          variants={FEED_ROW_VARIANTS}
                          initial="hidden"
                          animate="visible"
                          whileTap={SQUASH_TAP}
                          onClick={() => setSelectedCustomerId(cust.id)}
                          className="w-full px-4 sm:px-5 py-3.5 hover:bg-[#EAF1EC] active:bg-[#DDE8DF] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div
                              className={`w-10 h-10 rounded-xl font-bold text-xs flex items-center justify-center shrink-0 border ${
                                tx.type === "UDHAAR"
                                  ? "bg-red-50 border-red-200 text-red-700"
                                  : "bg-emerald-50 border-emerald-200 text-emerald-700"
                              }`}
                            >
                              {cust.name.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline gap-2">
                                <span className="text-base font-bold text-slate-900 truncate">
                                  {cust.name}
                                </span>
                                <span className="text-xs font-mono text-slate-500 shrink-0">
                                  {cust.uniqueId}
                                </span>
                              </div>

                              <p className="text-xs text-slate-600 mt-0.5 truncate">
                                {t(language, "fatherPrefix")} {cust.fatherName} ·{" "}
                                <span
                                  className={`font-bold ${
                                    tx.type === "UDHAAR"
                                      ? "text-red-600"
                                      : "text-green-600"
                                  }`}
                                >
                                  {tx.type === "UDHAAR"
                                    ? `${t(language, "udhaar")} ${formatINR(tx.amount)}`
                                    : `${t(language, "jama")} ${formatINR(tx.amount)}`}
                                </span>
                              </p>
                              <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                                {formatFeedTimestamp(tx.createdAt)}
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <p
                              className={`text-base font-bold font-mono tabular-nums ${
                                netBalance > 0
                                  ? "text-red-600"
                                  : netBalance < 0
                                  ? "text-green-600"
                                  : "text-slate-700"
                              }`}
                            >
                              {formatINR(netBalance)}
                            </p>
                            <p
                              className={`text-xs font-semibold ${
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
                        </motion.button>
                      );
                    })}
                  </div>
                )}
              </motion.section>
            )}
            </AnimatePresence>
          </div>

          {/* Desktop Secondary Column: Live Totals & Customer Quick Access */}
          <aside className="hidden lg:block lg:col-span-4 space-y-4">
            <div className="bg-white/[0.98] border border-[#B9C9BC] rounded-2xl p-5 space-y-4 shadow-lg shadow-[#173B2D]/10">
              <h2 className="text-sm font-bold text-[#173B2D]">
                {t(language, "dailySummary")}
              </h2>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-red-50 border border-red-200 border-l-4 border-l-red-600 p-3.5">
                  <p className="text-xs font-bold text-red-700">
                    {t(language, "udhaar")}
                  </p>
                  <p className="mt-1 text-xl font-bold font-mono tabular-nums text-red-700">
                    {formatINR(dayStats.udhaar)}
                  </p>
                </div>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 border-l-4 border-l-emerald-600 p-3.5">
                  <p className="text-xs font-bold text-emerald-700">
                    {t(language, "jama")}
                  </p>
                  <p className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-700">
                    {formatINR(dayStats.jama)}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-[#DCE2D9] flex items-center justify-between text-xs">
                <span className="font-semibold text-[#4A554E]">
                  {t(language, "totalPendingMarket")}
                </span>
                <span className="text-base font-bold font-mono tabular-nums text-red-600">
                  {formatINR(dayStats.totalMarketDue)}
                </span>
              </div>
            </div>

            <div className="bg-white/[0.98] border border-[#B9C9BC] rounded-2xl overflow-hidden shadow-lg shadow-[#173B2D]/10">
              <div className="px-5 py-3.5 border-b border-[#DCE2D9] bg-[#F4F7F4] flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#173B2D]">
                  Customers ({ledger.customers.length})
                </h2>
                <motion.button
                  type="button"
                  whileTap={SQUASH_TAP}
                  onClick={() => setShowNewCustomerModal(true)}
                  className="text-xs font-bold text-[#D94E1F] hover:underline cursor-pointer"
                >
                  + {t(language, "addCustomer")}
                </motion.button>
              </div>
              <div className="divide-y divide-[#E6EBE2] max-h-[380px] overflow-y-auto">
                {ledger.customers.map((c) => {
                  const bal = getCustomerBalance(c.id, ledger.transactions);
                  return (
                    <motion.button
                      key={c.id}
                      type="button"
                      whileTap={SQUASH_TAP}
                      onClick={() => setSelectedCustomerId(c.id)}
                      className="w-full px-4 py-3 hover:bg-[#E8EFE9]/60 flex items-center justify-between text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1E2E27] truncate">
                          {c.name}
                        </p>
                        <p className="text-xs text-[#68736C] truncate">
                          {t(language, "fatherPrefix")} {c.fatherName} ·{" "}
                          <span className="font-mono">{c.uniqueId}</span>
                        </p>
                      </div>
                      <span
                        className={`text-sm font-bold font-mono tabular-nums shrink-0 ${
                          bal > 0
                            ? "text-red-600"
                            : bal < 0
                            ? "text-green-600"
                            : "text-emerald-600"
                        }`}
                      >
                        {formatINR(bal)}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      </main>

      {/* Bottom Thumb-Zone Bar: Add Customer (+), Large MIC, Daily Summary */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-[#173B2D] border-t border-[#285A45] pb-safe shadow-[0_-4px_20px_rgba(12,34,25,0.22)]">
        <div className="max-w-xl mx-auto px-4 h-16 grid grid-cols-3 items-center">
          <motion.button
            type="button"
            whileHover={ANTICIPATION_HOVER}
            whileTap={SQUASH_TAP}
            onClick={() => setShowNewCustomerModal(true)}
            className="min-h-[48px] flex flex-col items-center justify-center rounded-xl text-emerald-100 hover:bg-white/12 hover:text-white transition-colors cursor-pointer"
          >
            <UserPlus className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-0.5 whitespace-nowrap">
              {t(language, "addCustomer")}
            </span>
          </motion.button>

          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => {
                if (entryQuotaReached) {
                  setShowSubscriptionModal(true);
                  return;
                }
                setShowVoiceModal(true);
              }}
              aria-label={t(language, "voiceEntry")}
              className="-mt-6 w-16 h-16 rounded-full bg-[#D94E1F] hover:bg-[#B83E14] text-white shadow-xl shadow-[#D94E1F]/40 flex flex-col items-center justify-center border-4 border-[#173B2D] ring-2 ring-white/30 cursor-pointer"
            >
              <Mic className="w-7 h-7" />
            </button>
          </div>

          <motion.button
            type="button"
            whileHover={ANTICIPATION_HOVER}
            whileTap={SQUASH_TAP}
            onClick={() => setShowSummaryModal(true)}
            className="min-h-[48px] flex flex-col items-center justify-center rounded-xl text-emerald-100 hover:bg-white/12 hover:text-white transition-colors cursor-pointer"
          >
            <BarChart3 className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-0.5 whitespace-nowrap">
              {t(language, "dailySummary")}
            </span>
          </motion.button>
        </div>
      </nav>

      {/* Modals & Drawers */}
      <Suspense fallback={null}>
      <AnimatePresence>
        {showMenu && (
          <HamburgerMenuDrawer
            shop={ledger.shop}
            language={language}
            recycleBinCount={ledger.recycleBin.length}
            pendingSync={pendingSync}
            totalEntriesUsed={totalEntriesUsed}
            onOpenDashboard={() => setShowDashboard(true)}
            onOpenSubscription={() => setShowSubscriptionModal(true)}
            onOpenEditProfile={() => setShowEditProfileModal(true)}
            onOpenPersonalMessage={() => setShowPersonalMessageModal(true)}
            onOpenLanguage={() => setShowLanguageModal(true)}
            onOpenWhatsAppSettings={() => setShowWhatsAppModal(true)}
            onOpenRecycleBin={() => setShowRecycleBinModal(true)}
            onOpenSecurityBackup={() => setShowSecurityModal(true)}
            onSignOut={handleSignOut}
            onClose={() => setShowMenu(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showEditProfileModal && (
          <EditShopProfileModal
            shop={ledger.shop}
            language={language}
            isOnline={isOnline}
            onSaveProfile={handleSaveShopProfile}
            onClose={() => setShowEditProfileModal(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showPersonalMessageModal && (
          <PersonalMessageModal
            shop={ledger.shop}
            language={language}
            customers={ledger.customers}
            transactions={ledger.transactions}
            reminderTemplate={ledger.templates.reminder}
            webhookUrl={ledger.whatsappSettings.webhookUrl}
            serverWaGateway={serverWaGateway}
            onClose={() => setShowPersonalMessageModal(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {(showLanguageModal || showOnboardingLang) && (
          <LanguageSelectorModal
            currentLanguage={language}
            isOnboarding={showOnboardingLang}
            onSelect={(nextLang) => {
              commitLedgerChange({
                ...ledger,
                shop: { ...ledger.shop, language: nextLang },
              });
            }}
            onClose={() => {
              setShowLanguageModal(false);
              setShowOnboardingLang(false);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showNewCustomerModal && (
          <NewCustomerModal
            language={language}
            existingCustomers={ledger.customers}
            onSave={handleAddCustomer}
            onClose={() => setShowNewCustomerModal(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showVoiceModal && (
          <SmartVoiceModal
            language={language}
            customers={ledger.customers}
            transactions={ledger.transactions}
            isOnline={isOnline}
            onConfirmTransaction={handleVoiceConfirm}
            onClose={() => setShowVoiceModal(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showSummaryModal && (
          <DailySummaryModal
            language={language}
            dateFilter={dateFilter}
            customDate={customDate}
            customers={ledger.customers}
            transactions={ledger.transactions}
            onSelectCustomer={(id) => setSelectedCustomerId(id)}
            onClose={() => setShowSummaryModal(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showDueCustomersModal && (
          <DueCustomersModal
            language={language}
            customers={ledger.customers}
            transactions={ledger.transactions}
            onSelectCustomer={(id) => setSelectedCustomerId(id)}
            onClose={() => setShowDueCustomersModal(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showWhatsAppModal && (
          <WhatsAppSettingsModal
            shop={ledger.shop}
            language={language}
            customers={ledger.customers}
            transactions={ledger.transactions}
            templates={ledger.templates}
            settings={ledger.whatsappSettings}
            outbox={outbox}
            serverWaGateway={serverWaGateway}
            onSave={(templates: WhatsAppTemplates, whatsappSettings: WhatsAppSettings) => {
              commitLedgerChange({
                ...ledger,
                templates,
                whatsappSettings,
              });
            }}
            onClose={() => setShowWhatsAppModal(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showRecycleBinModal && (
          <RecycleBinModal
            language={language}
            items={ledger.recycleBin}
            onRestore={handleRestoreFromBin}
            onPermanentDelete={handlePermanentDelete}
            onClose={() => setShowRecycleBinModal(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showSecurityModal && (
          <SecurityBackupModal
            shop={ledger.shop}
            language={language}
            isOnline={isOnline}
            pendingSync={pendingSync}
            onUpdateSecurity={(pinHash, biometricEnabled) => {
              commitLedgerChange({
                ...ledger,
                shop: { ...ledger.shop, pinHash, biometricEnabled },
              });
            }}
            onSyncNow={async () => {
              const res = await syncLedgerToCloud(ledger);
              if (res.synced && res.data) {
                setLedger(res.data);
                setPendingSync(false);
              }
            }}
            onClose={() => setShowSecurityModal(false)}
          />
        )}
      </AnimatePresence>
      </Suspense>

      {tenKAlertModal}
      {subscriptionModalNode}
    </div>
    </MotionConfig>
  );
}
