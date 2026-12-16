import React, { useState } from "react";
import {
  Camera,
  CheckCircle2,
  Cloud,
  Crown,
  Edit3,
  Globe,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Store,
  Trash2,
  User,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import {
  Customer,
  LanguageCode,
  PendingWhatsAppMessage,
  RecycleBinItem,
  ShopProfile,
  Transaction,
  WhatsAppSettings,
  WhatsAppTemplates,
} from "../types/ledger";
import { t } from "../utils/i18n";
import {
  buildWhatsAppMessage,
  buildWhatsAppUrl,
  compressImageFile,
  formatDateTimeReadable,
  formatINR,
  getCustomerBalance,
  hashPin,
  normalizeMobile,
} from "../utils/ledgerHelpers";
import {
  ANTICIPATION_HOVER,
  ARC_MODAL_VARIANTS,
  FOLLOW_THROUGH_SPRING,
  SLOW_IN_OUT_TRANSITION,
  SQUASH_TAP,
  STAGED_BACKDROP,
} from "../utils/motionPresets";

interface HamburgerMenuProps {
  shop: ShopProfile;
  language: LanguageCode;
  recycleBinCount: number;
  pendingSync: boolean;
  totalEntriesUsed: number;
  onOpenDashboard: () => void;
  onOpenSubscription: () => void;
  onOpenEditProfile: () => void;
  onOpenPersonalMessage: () => void;
  onOpenLanguage: () => void;
  onOpenWhatsAppSettings: () => void;
  onOpenRecycleBin: () => void;
  onOpenSecurityBackup: () => void;
  onSignOut: () => void;
  onClose: () => void;
}

export const HamburgerMenuDrawer: React.FC<HamburgerMenuProps> = ({
  shop,
  language,
  recycleBinCount,
  pendingSync,
  totalEntriesUsed,
  onOpenDashboard,
  onOpenSubscription,
  onOpenEditProfile,
  onOpenPersonalMessage,
  onOpenLanguage,
  onOpenWhatsAppSettings,
  onOpenRecycleBin,
  onOpenSecurityBackup,
  onSignOut,
  onClose,
}) => {
  const isProActive =
    shop.subscription?.status === "ACTIVE" &&
    Boolean(shop.subscription?.expiresAt) &&
    new Date(shop.subscription!.expiresAt!).getTime() > Date.now();
  const quotaReached = !isProActive && totalEntriesUsed >= 100;
  return (
    <div className="fixed inset-0 z-50 flex">
      <motion.div
        variants={STAGED_BACKDROP}
        initial="hidden"
        animate="visible"
        exit="exit"
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/55"
      />
      <motion.aside
        initial={{ x: -340, opacity: 0.5 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: -340, opacity: 0 }}
        transition={FOLLOW_THROUGH_SPRING}
        className="relative z-10 w-80 max-w-[85vw] bg-white h-full border-r border-[#B9C9BC] flex flex-col justify-between shadow-2xl overflow-y-auto"
      >
        <div>
          <div className="bg-[#173B2D] p-5 text-white flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {shop.shopLogoDataUrl && (
                <img
                  src={shop.shopLogoDataUrl}
                  alt={shop.shopName}
                  className="w-11 h-11 rounded-xl object-cover border-2 border-white/30 shadow-xs shrink-0"
                />
              )}
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-white truncate">
                  {shop.shopName}
                </h2>
                <p className="text-xs text-emerald-100/90 mt-0.5 truncate">
                  {shop.shopkeeperName} · +91 {shop.mobile}
                </p>
                <p className="text-xs text-emerald-100/75 mt-0.5 truncate">
                  {shop.shopAddress}
                </p>
              </div>
            </div>
            <motion.button
              type="button"
              whileTap={SQUASH_TAP}
              onClick={onClose}
              aria-label="Close menu"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/15 text-white hover:bg-white/25 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </motion.button>
          </div>

          <nav className="p-4 space-y-2">
            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => {
                onClose();
                onOpenDashboard();
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#173B2D] hover:bg-[#0F2A20] text-white text-sm font-bold flex items-center gap-3 text-left shadow-sm cursor-pointer"
            >
              <LayoutDashboard className="w-5 h-5 text-emerald-200 shrink-0" />
              <span>{t(language, "dashboard")}</span>
            </motion.button>

            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => {
                onClose();
                onOpenSubscription();
              }}
              className={`w-full min-h-[48px] px-3.5 rounded-xl border text-sm font-semibold flex items-center justify-between text-left cursor-pointer ${
                quotaReached
                  ? "bg-red-50 hover:bg-red-100 border-red-200 text-red-700"
                  : isProActive
                  ? "bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-800"
                  : "bg-[#FAF0EA] hover:bg-[#F3E2D8] border-[#E9C8B6] text-[#9A3D17]"
              }`}
            >
              <span className="flex items-center gap-3">
                <Crown
                  className={`w-5 h-5 shrink-0 ${
                    quotaReached
                      ? "text-red-600"
                      : isProActive
                      ? "text-emerald-600"
                      : "text-[#C25224]"
                  }`}
                />
                <span>
                  {isProActive && shop.subscription?.planName
                    ? shop.subscription.planName
                    : "Plans · ₹100 se shuru"}
                </span>
              </span>
              <span className="text-xs font-mono font-bold">
                {isProActive ? "ACTIVE" : `${Math.min(totalEntriesUsed, 100)}/100`}
              </span>
            </motion.button>

            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => {
                onClose();
                onOpenEditProfile();
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#F4F3EC] hover:bg-[#E8EFE9] border border-[#DCE2D9] text-[#1E2E27] text-sm font-semibold flex items-center gap-3 text-left cursor-pointer"
            >
              <Edit3 className="w-5 h-5 text-[#2C4A3E] shrink-0" />
              <span>{t(language, "editShopProfile")}</span>
            </motion.button>

            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => {
                onClose();
                onOpenPersonalMessage();
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#F4F3EC] hover:bg-[#E8EFE9] border border-[#DCE2D9] text-[#1E2E27] text-sm font-semibold flex items-center gap-3 text-left cursor-pointer"
            >
              <Send className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>{t(language, "sendPersonalMessage")}</span>
            </motion.button>

            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => {
                onClose();
                onOpenLanguage();
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#F4F3EC] hover:bg-[#E8EFE9] border border-[#DCE2D9] text-[#1E2E27] text-sm font-semibold flex items-center gap-3 text-left cursor-pointer"
            >
              <Globe className="w-5 h-5 text-[#2C4A3E] shrink-0" />
              <span>{t(language, "languageSettings")}</span>
            </motion.button>

            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => {
                onClose();
                onOpenWhatsAppSettings();
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#F4F3EC] hover:bg-[#E8EFE9] border border-[#DCE2D9] text-[#1E2E27] text-sm font-semibold flex items-center gap-3 text-left cursor-pointer"
            >
              <MessageSquare className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>{t(language, "whatsappSettings")}</span>
            </motion.button>

            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => {
                onClose();
                onOpenRecycleBin();
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#F4F3EC] hover:bg-[#E8EFE9] border border-[#DCE2D9] text-[#1E2E27] text-sm font-semibold flex items-center justify-between text-left cursor-pointer"
            >
              <span className="flex items-center gap-3">
                <Trash2 className="w-5 h-5 text-red-600 shrink-0" />
                <span>{t(language, "recycleBin")}</span>
              </span>
              {recycleBinCount > 0 && (
                <span className="text-xs font-mono font-bold text-[#4A554E]">
                  {recycleBinCount}
                </span>
              )}
            </motion.button>

            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => {
                onClose();
                onOpenSecurityBackup();
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#F4F3EC] hover:bg-[#E8EFE9] border border-[#DCE2D9] text-[#1E2E27] text-sm font-semibold flex items-center justify-between text-left cursor-pointer"
            >
              <span className="flex items-center gap-3">
                <ShieldCheck className="w-5 h-5 text-[#2C4A3E] shrink-0" />
                <span>{t(language, "securityBackup")}</span>
              </span>
              {pendingSync && (
                <span className="text-xs font-semibold text-[#D94E1F]">
                  Unsynced
                </span>
              )}
            </motion.button>
          </nav>
        </div>

        <div className="p-4 border-t border-[#DCE2D9]">
          <motion.button
            type="button"
            whileTap={SQUASH_TAP}
            onClick={onSignOut}
            className="w-full min-h-[48px] px-3.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-sm font-bold flex items-center gap-3 cursor-pointer"
          >
            <LogOut className="w-5 h-5" />
            <span>{t(language, "signOut")}</span>
          </motion.button>
        </div>
      </motion.aside>
    </div>
  );
};

interface WhatsAppSettingsModalProps {
  shop: ShopProfile;
  language: LanguageCode;
  customers: Customer[];
  transactions: Transaction[];
  templates: WhatsAppTemplates;
  settings: WhatsAppSettings;
  outbox: PendingWhatsAppMessage[];
  serverWaGateway?: {
    configured: boolean;
    provider: string | null;
    whatsappConfigured?: boolean;
    whatsappProvider?: string | null;
    smsConfigured?: boolean;
    smsProvider?: string | null;
  };
  onSave: (templates: WhatsAppTemplates, settings: WhatsAppSettings) => void;
  onClose: () => void;
}

const TEMPLATE_TAGS = [
  "{CustomerName}",
  "{FatherName}",
  "{CustomerID}",
  "{Amount}",
  "{OldBalance}",
  "{NewBalance}",
  "{ShopName}",
];

export const WhatsAppSettingsModal: React.FC<WhatsAppSettingsModalProps> = ({
  shop,
  language,
  customers,
  transactions,
  templates,
  settings,
  outbox,
  serverWaGateway,
  onSave,
  onClose,
}) => {
  const [tab, setTab] = useState<"templates" | "manual" | "outbox">("templates");
  const [activeTemplateKey, setActiveTemplateKey] = useState<
    "udhaar" | "jama" | "reminder"
  >("udhaar");
  const [draftTemplates, setDraftTemplates] = useState<WhatsAppTemplates>({
    ...templates,
  });
  const [draftSettings, setDraftSettings] = useState<WhatsAppSettings>({
    ...settings,
    senderNumber: settings.senderNumber || shop.mobile,
    deliveryChannel: settings.deliveryChannel || "whatsapp_then_sms",
  });

  // Manual reminder composer state
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    customers[0]?.id || ""
  );
  const [manualNumber, setManualNumber] = useState<string>(
    customers[0]?.mobile || ""
  );
  const [manualText, setManualText] = useState<string>(() => {
    const c = customers[0];
    if (!c) return "";
    const bal = Math.max(0, getCustomerBalance(c.id, transactions));
    return buildWhatsAppMessage({
      template: templates.reminder,
      shopName: shop.shopName,
      customer: c,
      amount: bal,
      oldBalance: bal,
      newBalance: bal,
    });
  });
  const [manualSending, setManualSending] = useState(false);
  const [manualSendNotice, setManualSendNotice] = useState<string | null>(null);
  const [manualFallbackUrl, setManualFallbackUrl] = useState<string | null>(null);

  const hasAutoGateway =
    Boolean(draftSettings.webhookUrl.trim()) ||
    Boolean(serverWaGateway?.configured);

  function insertTag(tag: string) {
    setDraftTemplates((prev) => ({
      ...prev,
      [activeTemplateKey]: prev[activeTemplateKey] + " " + tag,
    }));
  }

  function handleCustomerPick(customerId: string) {
    setSelectedCustomerId(customerId);
    const c = customers.find((item) => item.id === customerId);
    if (!c) return;
    setManualNumber(c.mobile);
    const bal = Math.max(0, getCustomerBalance(c.id, transactions));
    setManualText(
      buildWhatsAppMessage({
        template: draftTemplates.reminder,
        shopName: shop.shopName,
        customer: c,
        amount: bal,
        oldBalance: bal,
        newBalance: bal,
      })
    );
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
        className="w-full max-w-lg bg-[#FCFBF7] rounded-t-3xl sm:rounded-2xl border border-[#DCE2D9] p-6 shadow-xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-[#1E2E27]">
            {t(language, "whatsappSettings")}
          </h2>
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

        <div className="flex items-center gap-1 p-1 bg-[#EAECE4] border border-[#DCE2D9] rounded-xl mb-5">
          {(
            [
              { id: "templates", label: "Templates & API" },
              { id: "manual", label: "Manual Reminder" },
              { id: "outbox", label: `Outbox (${outbox.length})` },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={SQUASH_TAP}
                onClick={() => setTab(item.id)}
                className={`relative flex-1 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  active ? "text-[#2C4A3E]" : "text-[#4A554E]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="waModalTabPill"
                    transition={SLOW_IN_OUT_TRANSITION}
                    className="absolute inset-0 bg-[#FCFBF7] border border-[#C6D4C8] rounded-lg shadow-xs"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </motion.button>
            );
          })}
        </div>

        {tab === "templates" && (
          <div className="space-y-4">
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1 ${
                hasAutoGateway
                  ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                  : "bg-[#F4F3EC] border-[#DCE2D9] text-[#1E2E27]"
              }`}
            >
              <p className="font-bold">
                {hasAutoGateway
                  ? `Auto WhatsApp / SMS Active (${
                      serverWaGateway?.whatsappConfigured || Boolean(draftSettings.webhookUrl.trim())
                        ? "WhatsApp"
                        : ""
                    }${
                      (serverWaGateway?.whatsappConfigured || Boolean(draftSettings.webhookUrl.trim())) &&
                      serverWaGateway?.smsConfigured
                        ? " + "
                        : ""
                    }${serverWaGateway?.smsConfigured ? "Text SMS" : ""})`
                  : "Automatic Receipt Dispatch"}
              </p>
              <p className="text-[11px] leading-relaxed text-[#4A554E]">
                {hasAutoGateway
                  ? "Aapko koi extra login nahi karna hai. Har entry par customer ko automatic WhatsApp (ya Text SMS) aapki dukaan ke naam aur registered mobile ke saath chala jayega."
                  : "Aapko alag se WhatsApp login karne ki zaroorat nahi hai. Har entry par automatic receipt system aapke registered number aur shop name ke saath queue karta hai."}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(["udhaar", "jama", "reminder"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setActiveTemplateKey(k)}
                  className={`h-10 rounded-xl text-xs font-semibold border capitalize cursor-pointer ${
                    activeTemplateKey === k
                      ? "border-[#C6D4C8] bg-[#E8EFE9] text-[#2C4A3E]"
                      : "border-[#DCE2D9] bg-[#F4F3EC] text-[#4A554E]"
                  }`}
                >
                  {k} Template
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
                Message Text (Tap tags below to insert)
              </label>
              <textarea
                rows={5}
                value={draftTemplates[activeTemplateKey]}
                onChange={(e) =>
                  setDraftTemplates((prev) => ({
                    ...prev,
                    [activeTemplateKey]: e.target.value,
                  }))
                }
                className="w-full p-3 rounded-xl border border-[#DCE2D9] bg-white text-xs font-mono text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {TEMPLATE_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => insertTag(tag)}
                    className="px-2 py-1 rounded-lg bg-[#F4F3EC] hover:bg-[#E8EFE9] border border-[#DCE2D9] text-[11px] font-mono text-[#4A554E] cursor-pointer"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-[#E6EBE2] space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#4A554E] mb-1">
                  Auto Delivery Channel
                </label>
                <select
                  value={draftSettings.deliveryChannel || "whatsapp_then_sms"}
                  onChange={(e) =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      deliveryChannel: e.target.value as WhatsAppSettings["deliveryChannel"],
                    }))
                  }
                  className="w-full h-11 px-3 rounded-xl border border-[#DCE2D9] bg-white text-xs font-semibold text-[#1E2E27]"
                >
                  <option value="whatsapp_then_sms">
                    Auto: WhatsApp pehle, warna Text SMS
                  </option>
                  <option value="sms_only">
                    Sirf Text SMS (sabhi phone ke liye)
                  </option>
                  <option value="whatsapp_only">
                    Sirf WhatsApp
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#4A554E] mb-1">
                  Registered Shop Sender Number
                </label>
                <input
                  type="tel"
                  maxLength={10}
                  value={draftSettings.senderNumber}
                  onChange={(e) =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      senderNumber: normalizeMobile(e.target.value),
                    }))
                  }
                  className="w-full h-11 px-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm font-mono text-[#1E2E27]"
                />
              </div>

              <details className="rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] px-3.5 py-2.5">
                <summary className="text-xs font-semibold text-[#4A554E] cursor-pointer">
                  Optional: Apna Alag WhatsApp Webhook Lagayein (Advanced)
                </summary>
                <div className="mt-2.5">
                  <input
                    type="url"
                    value={draftSettings.webhookUrl}
                    onChange={(e) =>
                      setDraftSettings((prev) => ({
                        ...prev,
                        webhookUrl: e.target.value,
                      }))
                    }
                    placeholder="https://api.ultramsg.com/instanceXXXX/messages/chat"
                    className="w-full h-10 px-3 rounded-xl border border-[#DCE2D9] bg-white text-xs text-[#1E2E27]"
                  />
                </div>
              </details>

              <label className="flex items-center justify-between py-2 cursor-pointer">
                <span className="text-xs font-semibold text-[#4A554E]">
                  Auto-send receipt (WhatsApp / SMS) on every entry
                </span>
                <input
                  type="checkbox"
                  checked={draftSettings.autoSendOnEntry}
                  onChange={(e) =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      autoSendOnEntry: e.target.checked,
                    }))
                  }
                  className="w-5 h-5 accent-[#2C4A3E]"
                />
              </label>
            </div>

            <motion.button
              type="button"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              onClick={() => {
                onSave(draftTemplates, draftSettings);
                onClose();
              }}
              className="w-full h-12 rounded-xl bg-[#C25224] hover:bg-[#A6421B] text-white text-sm font-semibold cursor-pointer"
            >
              Save WhatsApp Settings
            </motion.button>
          </div>
        )}

        {tab === "manual" && (
          <div className="space-y-4">
            {customers.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pick Customer (optional)
                </label>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => handleCustomerPick(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm text-slate-900 bg-white"
                >
                  {customers.slice(0, 150).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (S/o {c.fatherName} · {c.uniqueId})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Recipient Mobile Number
              </label>
              <input
                type="tel"
                maxLength={10}
                value={manualNumber}
                onChange={(e) => setManualNumber(normalizeMobile(e.target.value))}
                placeholder="9826011223"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 font-mono text-sm text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reminder Message
              </label>
              <textarea
                rows={5}
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-300 text-xs text-slate-900"
              />
            </div>

            {manualSendNotice && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-medium text-emerald-800 flex items-center justify-between gap-2">
                <span>{manualSendNotice}</span>
                {manualFallbackUrl && (
                  <a
                    href={manualFallbackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-bold shrink-0"
                  >
                    Open WhatsApp
                  </a>
                )}
              </div>
            )}

            {hasAutoGateway ? (
              <button
                type="button"
                disabled={manualSending || normalizeMobile(manualNumber).length !== 10 || !manualText.trim()}
                onClick={async () => {
                  setManualSending(true);
                  setManualSendNotice(null);
                  setManualFallbackUrl(null);
                  try {
                    const res = await fetch("/api/whatsapp/send", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        mobile: manualNumber,
                        message: manualText,
                        webhookUrl: draftSettings.webhookUrl,
                        senderNumber: draftSettings.senderNumber || shop.mobile,
                        shopName: shop.shopName,
                        channelMode: draftSettings.deliveryChannel || "whatsapp_then_sms",
                      }),
                    });
                    const json = await res.json();
                    if (json.autoSent) {
                      setManualSendNotice(
                        json.channel === "sms"
                          ? `Text SMS automatically sent to +91 ${normalizeMobile(manualNumber)}!`
                          : `WhatsApp automatically sent to +91 ${normalizeMobile(manualNumber)}!`
                      );
                    } else {
                      setManualSendNotice(
                        json.warning || "Gateway unavailable — tap Open WhatsApp to send."
                      );
                      setManualFallbackUrl(json.waUrl || buildWhatsAppUrl(manualNumber, manualText));
                    }
                  } catch {
                    setManualSendNotice("Network error — tap Open WhatsApp to send.");
                    setManualFallbackUrl(buildWhatsAppUrl(manualNumber, manualText));
                  } finally {
                    setManualSending(false);
                  }
                }}
                className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                {manualSending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>{manualSending ? "Sending..." : "Send via WhatsApp"}</span>
              </button>
            ) : (
              <a
                href={buildWhatsAppUrl(manualNumber, manualText)}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center justify-center gap-2"
              >
                <Send className="w-4 h-4" />
                <span>Send via WhatsApp</span>
              </a>
            )}
          </div>
        )}

        {tab === "outbox" && (
          <div className="space-y-2.5">
            {outbox.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                No queued or recent WhatsApp receipts yet.
              </p>
            ) : (
              outbox.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {item.customerName} ({item.customerUniqueId})
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {item.kind} · {formatDateTimeReadable(item.createdAt)} ·{" "}
                      {item.status === "QUEUED_OFFLINE"
                        ? "Queued offline"
                        : item.status === "SENT"
                        ? "Sent"
                        : "Ready"}
                    </p>
                  </div>
                  <a
                    href={item.waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center shrink-0"
                  >
                    Open
                  </a>
                </div>
              ))
            )}
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};

interface RecycleBinModalProps {
  language: LanguageCode;
  items: RecycleBinItem[];
  onRestore: (itemId: string) => void;
  onPermanentDelete: (itemId: string) => void;
  onClose: () => void;
}

export const RecycleBinModal: React.FC<RecycleBinModalProps> = ({
  language,
  items,
  onRestore,
  onPermanentDelete,
  onClose,
}) => {
  function getDaysRemaining(deletedAt: string): number {
    const elapsedDays = Math.floor(
      (Date.now() - new Date(deletedAt).getTime()) / (24 * 60 * 60 * 1000)
    );
    return Math.max(0, 30 - elapsedDays);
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
        className="w-full max-w-lg bg-[#FCFBF7] rounded-t-3xl sm:rounded-2xl border border-[#DCE2D9] p-6 shadow-xl max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-lg font-bold text-[#1E2E27]">
            {t(language, "recycleBin")}
          </h2>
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
        <p className="text-xs text-[#68736C] mb-5">
          {t(language, "recycleBinHint")}
        </p>

        {items.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#68736C] border border-dashed border-[#DCE2D9] bg-[#EAECE4]/60 rounded-xl">
            Recycle Bin is empty.
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#1E2E27] truncate">
                    {item.customerName}
                  </p>
                  <p className="text-xs text-[#68736C] mt-0.5">
                    {t(language, "fatherPrefix")} {item.fatherName} ·{" "}
                    <span className="font-mono">{item.customerUniqueId}</span>
                  </p>
                  <p className="text-xs text-[#68736C] mt-1">
                    Deleted {formatDateTimeReadable(item.deletedAt)} ·{" "}
                    <span className="text-[#C25224] font-medium">
                      {getDaysRemaining(item.deletedAt)}d left
                    </span>
                  </p>
                </div>

                <div className="text-right shrink-0 space-y-2">
                  <p
                    className={`text-sm font-bold font-mono tabular-nums ${
                      item.transaction.type === "UDHAAR"
                        ? "text-red-600"
                        : "text-emerald-600"
                    }`}
                  >
                    {formatINR(item.transaction.amount)} ({item.transaction.type})
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <motion.button
                      type="button"
                      whileTap={SQUASH_TAP}
                      onClick={() => onPermanentDelete(item.id)}
                      className="text-xs font-medium text-[#68736C] hover:text-red-600 px-2 py-1 cursor-pointer"
                    >
                      Delete
                    </motion.button>
                    <motion.button
                      type="button"
                      whileHover={ANTICIPATION_HOVER}
                      whileTap={SQUASH_TAP}
                      onClick={() => onRestore(item.id)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#E8EFE9] hover:bg-[#DDE6DE] border border-[#C6D4C8] text-[#2C4A3E] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{t(language, "restore")}</span>
                    </motion.button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};

interface SecurityBackupModalProps {
  shop: ShopProfile;
  language: LanguageCode;
  isOnline: boolean;
  pendingSync: boolean;
  onUpdateSecurity: (pinHash: string | undefined, biometricEnabled: boolean) => void;
  onSyncNow: () => Promise<void>;
  onClose: () => void;
}

export const SecurityBackupModal: React.FC<SecurityBackupModalProps> = ({
  shop,
  language,
  isOnline,
  pendingSync,
  onUpdateSecurity,
  onSyncNow,
  onClose,
}) => {
  const [newPin, setNewPin] = useState("");
  const [biometric, setBiometric] = useState(Boolean(shop.biometricEnabled));
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function handleManualSync() {
    setSyncing(true);
    setStatusMsg(null);
    await onSyncNow();
    setSyncing(false);
    setStatusMsg("Cloud backup synced successfully.");
  }

  function handleSavePin(e: React.FormEvent) {
    e.preventDefault();
    if (newPin && newPin.length !== 4) {
      setStatusMsg("PIN must be exactly 4 digits.");
      return;
    }
    const nextHash = newPin.length === 4 ? hashPin(newPin) : shop.pinHash;
    onUpdateSecurity(nextHash, biometric);
    setNewPin("");
    setStatusMsg("Security settings updated.");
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
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-[#1E2E27]">
            {t(language, "securityBackup")}
          </h2>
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

        {statusMsg && (
          <div className="mb-4 rounded-xl bg-[#E8EFE9] border border-[#C6D4C8] px-3.5 py-2.5 text-xs font-medium text-[#2C4A3E]">
            {statusMsg}
          </div>
        )}

        <div className="rounded-xl border border-[#DCE2D9] bg-[#EAECE4] p-4 mb-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#1E2E27] flex items-center gap-2">
              <Cloud className="w-4 h-4 text-[#2C4A3E]" />
              <span>Automatic Cloud Backup</span>
            </span>
            <span className="text-xs font-semibold text-[#4A554E]">
              {isOnline ? (pendingSync ? "Pending sync" : "Backed up") : "Offline"}
            </span>
          </div>
          <p className="text-xs text-[#4A554E]">
            Last synced: {formatDateTimeReadable(shop.lastSyncedAt)}
          </p>
          <button
            type="button"
            disabled={!isOnline || syncing}
            onClick={handleManualSync}
            className="w-full h-11 rounded-xl bg-[#FCFBF7] hover:bg-[#E8EFE9] border border-[#DCE2D9] disabled:opacity-50 text-[#1E2E27] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 text-[#2C4A3E] ${syncing ? "animate-spin" : ""}`} />
            <span>{syncing ? "Syncing..." : t(language, "syncNow")}</span>
          </button>
        </div>

        <form onSubmit={handleSavePin} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
              {shop.pinHash ? "Change 4-Digit App PIN" : "Set 4-Digit App PIN (Optional)"}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#68736C] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ""))}
                placeholder={shop.pinHash ? "Enter new 4-digit PIN" : "e.g. 1234"}
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#DCE2D9] bg-white font-mono text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
            </div>
          </div>

          <label className="flex items-center justify-between py-1 cursor-pointer">
            <span className="text-xs font-semibold text-[#4A554E]">
              Enable Biometric / Device Passkey Unlock
            </span>
            <input
              type="checkbox"
              checked={biometric}
              onChange={(e) => setBiometric(e.target.checked)}
              className="w-5 h-5 accent-[#2C4A3E]"
            />
          </label>

          <div className="flex items-center gap-2.5 pt-1">
            {shop.pinHash && (
              <motion.button
                type="button"
                whileTap={SQUASH_TAP}
                onClick={() => {
                  onUpdateSecurity(undefined, false);
                  setBiometric(false);
                  setStatusMsg("App PIN Lock disabled.");
                }}
                className="h-11 px-4 rounded-xl border border-red-200 bg-[#F4F3EC] text-red-700 text-xs font-semibold hover:bg-red-50 cursor-pointer"
              >
                Remove PIN
              </motion.button>
            )}
            <motion.button
              type="submit"
              whileHover={ANTICIPATION_HOVER}
              whileTap={SQUASH_TAP}
              className="flex-1 h-11 rounded-xl bg-[#C25224] hover:bg-[#A6421B] text-white text-xs font-semibold cursor-pointer"
            >
              Save Security Settings
            </motion.button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
};

interface EditShopProfileModalProps {
  shop: ShopProfile;
  language: LanguageCode;
  isOnline: boolean;
  onSaveProfile: (updated: {
    shopkeeperName: string;
    shopName: string;
    shopAddress: string;
    mobile: string;
    shopLogoDataUrl?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

export const EditShopProfileModal: React.FC<EditShopProfileModalProps> = ({
  shop,
  language,
  isOnline,
  onSaveProfile,
  onClose,
}) => {
  const [shopkeeperName, setShopkeeperName] = useState(shop.shopkeeperName);
  const [shopName, setShopName] = useState(shop.shopName);
  const [shopAddress, setShopAddress] = useState(shop.shopAddress);
  const [mobile, setMobile] = useState(shop.mobile);
  const [shopLogoDataUrl, setShopLogoDataUrl] = useState(shop.shopLogoDataUrl || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cleanMob = normalizeMobile(mobile);
    if (!shopkeeperName.trim() || !shopName.trim() || !shopAddress.trim()) {
      setError("Please fill in Shopkeeper Name, Shop Name, and Shop Address.");
      return;
    }
    if (cleanMob.length !== 10) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }

    setSaving(true);
    const res = await onSaveProfile({
      shopkeeperName: shopkeeperName.trim(),
      shopName: shopName.trim(),
      shopAddress: shopAddress.trim(),
      mobile: cleanMob,
      shopLogoDataUrl: shopLogoDataUrl || "",
    });
    setSaving(false);

    if (!res.ok) {
      setError(res.error || "Could not update shop profile.");
      return;
    }
    onClose();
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
          <h2 className="text-lg font-bold text-[#1E2E27]">
            {t(language, "editShopProfile")}
          </h2>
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
                onChange={handleLogoChange}
                className="sr-only"
              />
            </label>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#1E2E27]">
                Shop Photo / Logo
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
                    onChange={handleLogoChange}
                    className="sr-only"
                  />
                </label>
                {shopLogoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setShopLogoDataUrl("")}
                    className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
              {t(language, "shopkeeperName")}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-[#68736C] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={shopkeeperName}
                onChange={(e) => setShopkeeperName(e.target.value)}
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
              {t(language, "shopName")}
            </label>
            <div className="relative">
              <Store className="w-4 h-4 text-[#68736C] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4A554E] mb-1.5">
              {t(language, "shopAddress")}
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-[#68736C] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={shopAddress}
                onChange={(e) => setShopAddress(e.target.value)}
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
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
                className="w-full h-11 pl-12 pr-10 rounded-xl border border-[#DCE2D9] bg-white font-mono text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
              <Phone className="w-4 h-4 text-[#68736C] absolute right-3.5" />
            </div>
            {!isOnline && (
              <p className="text-[11px] text-[#9A3D17] mt-1">
                Offline mode: changes will sync when internet returns.
              </p>
            )}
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
              disabled={saving}
              className="flex-1 h-12 rounded-xl bg-[#C25224] hover:bg-[#A6421B] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {saving ? "Saving..." : "Save Profile"}
            </motion.button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
};

interface PersonalMessageModalProps {
  shop: ShopProfile;
  language: LanguageCode;
  customers: Customer[];
  transactions: Transaction[];
  reminderTemplate: string;
  webhookUrl: string;
  serverWaGateway?: {
    configured: boolean;
    provider: string | null;
    whatsappConfigured?: boolean;
    whatsappProvider?: string | null;
    smsConfigured?: boolean;
    smsProvider?: string | null;
  };
  onClose: () => void;
}

export const PersonalMessageModal: React.FC<PersonalMessageModalProps> = ({
  shop,
  language,
  customers,
  transactions,
  reminderTemplate,
  webhookUrl,
  serverWaGateway,
  onClose,
}) => {
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [mobile, setMobile] = useState<string>("");
  const [message, setMessage] = useState<string>(
    `Namaste! *${shop.shopName}* ki taraf se sandesh:\n`
  );
  const [sending, setSending] = useState(false);
  const [sentNotice, setSentNotice] = useState<{
    ok: boolean;
    text: string;
    fallbackUrl?: string;
  } | null>(null);

  const cleanMobile = normalizeMobile(mobile);
  const hasAutoGateway =
    Boolean(webhookUrl.trim()) || Boolean(serverWaGateway?.configured);

  function handleSelectCustomer(cid: string) {
    setSelectedCustomerId(cid);
    const c = customers.find((item) => item.id === cid);
    if (!c) return;
    setMobile(c.mobile);
    const bal = Math.max(0, getCustomerBalance(c.id, transactions));
    setMessage(
      buildWhatsAppMessage({
        template: reminderTemplate,
        shopName: shop.shopName,
        customer: c,
        amount: bal,
        oldBalance: bal,
        newBalance: bal,
      })
    );
  }

  function applyQuickPreset(preset: "reminder" | "order" | "thanks") {
    const cust = customers.find((c) => c.id === selectedCustomerId);
    const namePart = cust ? `Namaste ${cust.name} ji, ` : "Namaste, ";
    if (preset === "reminder") {
      const bal = cust ? Math.max(0, getCustomerBalance(cust.id, transactions)) : 0;
      setMessage(
        `${namePart}${shop.shopName} par aapka ${
          bal > 0 ? `₹${bal} ka udhaar baki hai.` : "hisaab check karne hetu."
        } Kripya samay par bhugtan karein. Dhanyavaad!`
      );
    } else if (preset === "order") {
      setMessage(
        `${namePart}${shop.shopName} se aapka samaan / order taiyar hai. Kripya dukan se prapt kar lein. Dhanyavaad!`
      );
    } else {
      setMessage(
        `${namePart}${shop.shopName} par aane ke liye aapka bahut-bahut dhanyavaad!`
      );
    }
  }

  const isReady = cleanMobile.length === 10 && message.trim().length > 0;
  const waHref = isReady
    ? buildWhatsAppUrl(cleanMobile, message.trim())
    : undefined;
  const smsHref = isReady
    ? `sms:+91${cleanMobile}?body=${encodeURIComponent(message.trim())}`
    : undefined;

  async function handleAutoWhatsAppSend() {
    if (!isReady || sending) return;
    setSending(true);
    setSentNotice(null);
    try {
      const res = await fetch("/api/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mobile: cleanMobile,
          message: message.trim(),
          webhookUrl,
          senderNumber: shop.mobile,
          shopName: shop.shopName,
        }),
      });
      const json = await res.json();
      if (json.autoSent) {
        setSentNotice({
          ok: true,
          text:
            json.channel === "sms"
              ? `Text SMS +91 ${cleanMobile} par automatically bhej diya gaya!`
              : `WhatsApp message +91 ${cleanMobile} par automatically bhej diya gaya!`,
        });
      } else {
        setSentNotice({
          ok: false,
          text:
            json.warning ||
            "Auto-WhatsApp gateway connected nahi hai — neeche Open WhatsApp par tap karein.",
          fallbackUrl: json.waUrl || waHref,
        });
      }
    } catch {
      setSentNotice({
        ok: false,
        text: "Server connect nahi hua — neeche Open WhatsApp par tap karein.",
        fallbackUrl: waHref,
      });
    } finally {
      setSending(false);
    }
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
              {t(language, "sendPersonalMessage")}
            </h2>
            <p className="text-xs text-[#68736C] mt-0.5">
              Enter any customer mobile number &amp; send message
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

        {sentNotice && (
          <div
            className={`mb-4 rounded-xl border px-3.5 py-2.5 text-xs font-medium flex items-center justify-between gap-2 ${
              sentNotice.ok
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-[#E8EFE9] border-[#C6D4C8] text-[#2C4A3E]"
            }`}
          >
            <span className="flex items-center gap-1.5">
              {sentNotice.ok && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{sentNotice.text}</span>
            </span>
            {sentNotice.fallbackUrl && (
              <a
                href={sentNotice.fallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-bold shrink-0"
              >
                Open WhatsApp
              </a>
            )}
          </div>
        )}

        <div className="space-y-4">
          {customers.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-[#4A554E] mb-1">
                Pick Existing Customer (Optional)
              </label>
              <select
                value={selectedCustomerId}
                onChange={(e) => handleSelectCustomer(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-[#DCE2D9] text-sm text-[#1E2E27] bg-white focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              >
                <option value="">-- Enter Mobile Number Manually --</option>
                {customers.slice(0, 150).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (S/o {c.fatherName} · {c.uniqueId})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#4A554E] mb-1">
              Customer Mobile Number
            </label>
            <div className="relative flex items-center">
              <span className="absolute left-3.5 text-sm font-semibold text-[#68736C]">
                +91
              </span>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={cleanMobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="Enter 10-digit mobile number"
                className="w-full h-12 pl-12 pr-10 rounded-xl border border-[#DCE2D9] bg-white font-mono text-base text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
              <Phone className="w-4 h-4 text-[#68736C] absolute right-3.5" />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-[#4A554E]">
                Personal Message
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyQuickPreset("reminder")}
                  className="px-2 py-1 rounded-lg bg-[#F4F3EC] hover:bg-[#E8EFE9] border border-[#DCE2D9] text-[11px] font-semibold text-[#4A554E] cursor-pointer"
                >
                  Reminder
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickPreset("order")}
                  className="px-2 py-1 rounded-lg bg-[#F4F3EC] hover:bg-[#E8EFE9] border border-[#DCE2D9] text-[11px] font-semibold text-[#4A554E] cursor-pointer"
                >
                  Order Ready
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickPreset("thanks")}
                  className="px-2 py-1 rounded-lg bg-[#F4F3EC] hover:bg-[#E8EFE9] border border-[#DCE2D9] text-[11px] font-semibold text-[#4A554E] cursor-pointer"
                >
                  Thanks
                </button>
              </div>
            </div>
            <textarea
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write any personal message for the customer..."
              className="w-full p-3 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <motion.a
              whileHover={isReady ? ANTICIPATION_HOVER : undefined}
              whileTap={isReady ? SQUASH_TAP : undefined}
              href={smsHref || "#"}
              onClick={(e) => {
                if (!isReady) e.preventDefault();
              }}
              className={`h-12 rounded-xl border font-semibold text-xs flex items-center justify-center gap-1.5 ${
                isReady
                  ? "border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-[#1E2E27]"
                  : "border-[#E6EBE2] bg-[#EAECE4] text-[#68736C] pointer-events-none"
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span>Send SMS</span>
            </motion.a>

            {hasAutoGateway ? (
              <motion.button
                type="button"
                disabled={!isReady || sending}
                whileHover={isReady && !sending ? ANTICIPATION_HOVER : undefined}
                whileTap={isReady && !sending ? SQUASH_TAP : undefined}
                onClick={handleAutoWhatsAppSend}
                className={`h-12 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                  isReady && !sending
                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                    : "bg-[#EAECE4] text-[#68736C] cursor-not-allowed"
                }`}
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <MessageCircle className="w-4 h-4" />
                )}
                <span>{sending ? "Sending..." : "Send WhatsApp"}</span>
              </motion.button>
            ) : (
              <motion.a
                whileHover={isReady ? ANTICIPATION_HOVER : undefined}
                whileTap={isReady ? SQUASH_TAP : undefined}
                href={waHref || "#"}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (!isReady) {
                    e.preventDefault();
                  }
                }}
                className={`h-12 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 ${
                  isReady
                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                    : "bg-[#EAECE4] text-[#68736C] pointer-events-none"
                }`}
              >
                <MessageCircle className="w-4 h-4" />
                <span>Send WhatsApp</span>
              </motion.a>
            )}
          </div>

          {!hasAutoGateway && (
            <p className="text-[11px] text-[#68736C] text-center">
              Click karte hi WhatsApp number aur message ke saath khul jayega. Bina click ke background auto-send ke liye WhatsApp Settings mein Webhook/API jodein.
            </p>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

