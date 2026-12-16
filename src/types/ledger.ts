export type LanguageCode = "en" | "hi" | "hinglish" | "mr" | "gu" | "ta";

export type EntryType = "UDHAAR" | "JAMA";

export type DateFilterMode = "today" | "yesterday" | "custom" | "all";

export type SubscriptionPlanId = "2m" | "4m" | "6m" | "12m";

export interface SubscriptionInfo {
  planId?: SubscriptionPlanId;
  planName: string;
  amountInr: number;
  planDays?: number;
  status: "FREE" | "ACTIVE" | "PENDING_VERIFICATION" | "EXPIRED";
  activatedAt?: string;
  expiresAt?: string;
  orderId?: string;
  paymentId?: string;
  receiptNo?: string;
  pendingUtr?: string;
  pendingTxRef?: string;
  pendingPlanId?: SubscriptionPlanId;
  verifiedBy?: "razorpay" | "webhook" | "upi_webhook" | "owner";
}

export interface ShopProfile {
  id: string;
  shopkeeperName: string;
  shopName: string;
  shopAddress: string;
  mobile: string;
  shopLogoDataUrl?: string;
  language: LanguageCode;
  pinHash?: string;
  biometricEnabled?: boolean;
  totalEntriesCreated?: number;
  subscription?: SubscriptionInfo;
  createdAt: string;
  lastSyncedAt: string;
}

export interface Customer {
  id: string;
  uniqueId: string;
  name: string;
  fatherName: string;
  mobile: string;
  address?: string;
  blocked?: boolean;
  createdAt: string;
}

export interface Transaction {
  id: string;
  customerId: string;
  type: EntryType;
  amount: number;
  narration: string;
  photoDataUrl?: string;
  createdAt: string;
  updatedAt?: string;
  source: "VOICE" | "MANUAL";
  pendingSync?: boolean;
}

export interface RecycleBinItem {
  id: string;
  transaction: Transaction;
  customerName: string;
  fatherName: string;
  customerUniqueId: string;
  deletedAt: string;
}

export interface WhatsAppTemplates {
  udhaar: string;
  jama: string;
  reminder: string;
}

export interface WhatsAppSettings {
  senderNumber: string;
  autoSendOnEntry: boolean;
  webhookUrl: string;
  deliveryChannel?: "whatsapp_then_sms" | "sms_only" | "whatsapp_only";
}

export interface PendingWhatsAppMessage {
  id: string;
  customerId: string;
  customerName: string;
  fatherName: string;
  customerUniqueId: string;
  mobile: string;
  message: string;
  waUrl: string;
  kind: "UDHAAR" | "JAMA" | "REMINDER";
  createdAt: string;
  status: "QUEUED_OFFLINE" | "READY" | "SENT";
}

export interface ShopLedgerState {
  shop: ShopProfile;
  customers: Customer[];
  transactions: Transaction[];
  recycleBin: RecycleBinItem[];
  templates: WhatsAppTemplates;
  whatsappSettings: WhatsAppSettings;
  tenKAlertedCustomerIds?: string[];
  purgedTxIds?: string[];
}

export interface VoiceParseResult {
  transcript: string;
  customerName: string;
  fatherName: string;
  customerUniqueId?: string;
  amount: number;
  type: EntryType;
  narration: string;
  matchedCustomerIds: string[];
  matchStatus: "EXACT" | "AMBIGUOUS" | "NEW_CUSTOMER";
  matchedBy?: "ID" | "NAME_FATHER" | "NAME_ONLY" | "NONE";
  confidence: "HIGH" | "MEDIUM" | "LOW";
  parsedOffline?: boolean;
}
