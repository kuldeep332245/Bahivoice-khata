import "dotenv/config";
import crypto from "crypto";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import zlib from "zlib";
import QRCode from "qrcode";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DEFAULT_PROJECT_ROOT = path.resolve(__dirname, "..");

const FREE_ENTRY_LIMIT = 100;

export type SubscriptionPlanId = "2m" | "4m" | "6m" | "12m";

export interface SubscriptionPlanOption {
  id: SubscriptionPlanId;
  label: string;
  durationLabel: string;
  months: number;
  days: number;
  amountInr: number;
  amountPaise: number;
  title: string;
  badge?: string;
}

const SUBSCRIPTION_PLANS: Record<SubscriptionPlanId, SubscriptionPlanOption> = {
  "2m": {
    id: "2m",
    label: "2 Months",
    durationLabel: "2 Months (60 Days)",
    months: 2,
    days: 60,
    amountInr: 100,
    amountPaise: 10000,
    title: "2 Months Unlimited (₹100)",
  },
  "4m": {
    id: "4m",
    label: "4 Months",
    durationLabel: "4 Months (120 Days)",
    months: 4,
    days: 120,
    amountInr: 200,
    amountPaise: 20000,
    title: "4 Months Unlimited (₹200)",
  },
  "6m": {
    id: "6m",
    label: "6 Months",
    durationLabel: "6 Months (180 Days)",
    months: 6,
    days: 180,
    amountInr: 250,
    amountPaise: 25000,
    title: "6 Months Unlimited (₹250)",
    badge: "Popular",
  },
  "12m": {
    id: "12m",
    label: "1 Year",
    durationLabel: "1 Year (365 Days)",
    months: 12,
    days: 365,
    amountInr: 500,
    amountPaise: 50000,
    title: "1 Year Unlimited (₹500)",
    badge: "Best Value",
  },
};

function resolveSubscriptionPlan(rawPlanId?: unknown, rawAmountInr?: unknown): SubscriptionPlanOption {
  const key = String(rawPlanId || "").trim().toLowerCase() as SubscriptionPlanId;
  if (key && key in SUBSCRIPTION_PLANS) {
    return SUBSCRIPTION_PLANS[key];
  }
  const numAmount = Number(rawAmountInr);
  if (Number.isFinite(numAmount)) {
    const matched = Object.values(SUBSCRIPTION_PLANS).find((p) => p.amountInr === numAmount);
    if (matched) return matched;
  }
  return SUBSCRIPTION_PLANS["2m"];
}

const PORT = Number(process.env.PORT || 3000);
const IS_VERCEL = Boolean(process.env.VERCEL);

export interface SubscriptionRecord {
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

export interface PendingPaymentRecord {
  mobile: string;
  planId?: SubscriptionPlanId;
  amountInr: number;
  planDays: number;
  mode: "razorpay" | "upi";
  orderId?: string;
  txRef?: string;
  createdAt: string;
}

export interface ShopDataRecord {
  shop: {
    id: string;
    shopkeeperName: string;
    shopName: string;
    shopAddress: string;
    mobile: string;
    shopLogoDataUrl?: string;
    language: string;
    pinHash?: string;
    biometricEnabled?: boolean;
    totalEntriesCreated?: number;
    subscription?: SubscriptionRecord;
    createdAt: string;
    lastSyncedAt: string;
  };
  customers: Array<{
    id: string;
    uniqueId: string;
    name: string;
    fatherName: string;
    mobile: string;
    address?: string;
    blocked?: boolean;
    createdAt: string;
  }>;
  transactions: Array<{
    id: string;
    customerId: string;
    type: "UDHAAR" | "JAMA";
    amount: number;
    narration: string;
    photoDataUrl?: string;
    createdAt: string;
    updatedAt?: string;
    source: "VOICE" | "MANUAL";
  }>;
  recycleBin: Array<{
    id: string;
    transaction: {
      id: string;
      customerId: string;
      type: "UDHAAR" | "JAMA";
      amount: number;
      narration: string;
      photoDataUrl?: string;
      createdAt: string;
      updatedAt?: string;
      source: "VOICE" | "MANUAL";
    };
    customerName: string;
    fatherName: string;
    customerUniqueId: string;
    deletedAt: string;
  }>;
  templates: {
    udhaar: string;
    jama: string;
    reminder: string;
  };
  whatsappSettings: {
    senderNumber: string;
    autoSendOnEntry: boolean;
    webhookUrl: string;
    deliveryChannel?: "whatsapp_then_sms" | "sms_only" | "whatsapp_only";
  };
  tenKAlertedCustomerIds?: string[];
  purgedTxIds?: string[];
}

interface StoreShape {
  shops: Record<string, ShopDataRecord>;
  otps: Record<
    string,
    {
      code: string;
      expiresAt: number;
      provider?: string;
      wakitOtpId?: string;
      attempts?: number;
    }
  >;
  pendingPayments?: Record<string, PendingPaymentRecord>;
  ownerAdminHash?: string;
  globalWhatsappWebhookUrl?: string;
}

const DEFAULT_TEMPLATES = {
  udhaar:
    "🙏 *{ShopName}*\nNamaste {CustomerName} (S/o {FatherName} · ID: {CustomerID}),\n\nAapke khate mein *₹{Amount} Udhaar* likha gaya hai.\nPehle Baki The: ₹{OldBalance}\n*Ab Total Baki Hai: ₹{NewBalance}*\n\nDhanyavaad! 🙏",
  jama:
    "🙏 *{ShopName}*\nNamaste {CustomerName} (S/o {FatherName} · ID: {CustomerID}),\n\nAapke *₹{Amount} Jama* prapt hue.\nPehle Baki The: ₹{OldBalance}\n*Ab Total Baki Hai: ₹{NewBalance}*\n\nAapka bahut-bahut dhanyavaad! 🙏",
  reminder:
    "🙏 *{ShopName}*\nNamaste {CustomerName} (S/o {FatherName} · ID: {CustomerID}),\n\nAapka ₹{NewBalance} ka udhaar baki hai. Kripya suvidha anusar bhugtan karne ki kripa karein.\n\nDhanyavaad! 🙏",
};

function createSeedShop(): ShopDataRecord {
  const now = Date.now();
  const hour = 3600 * 1000;
  const day = 24 * hour;

  const todayMorning = new Date(now - 2 * hour).toISOString();
  const todayEarlier = new Date(now - 4 * hour).toISOString();
  const yesterdayA = new Date(now - day - 3 * hour).toISOString();
  const yesterdayB = new Date(now - day - 5 * hour).toISOString();
  const twoDaysAgo = new Date(now - 2 * day).toISOString();

  return {
    shop: {
      id: "shop-demo-1",
      shopkeeperName: "Mahesh Agrawal",
      shopName: "Shree Ganesh Kirana Store",
      shopAddress: "42 Sadar Bazaar, Indore (M.P.)",
      mobile: "9876543210",
      language: "en",
      createdAt: twoDaysAgo,
      lastSyncedAt: new Date(now).toISOString(),
    },
    customers: [
      {
        id: "cust-1001",
        uniqueId: "CUST-1001",
        name: "Ramesh Kumar",
        fatherName: "Chunilal",
        mobile: "9826011223",
        createdAt: twoDaysAgo,
      },
      {
        id: "cust-1002",
        uniqueId: "CUST-1002",
        name: "Ramesh Kumar",
        fatherName: "Babulal",
        mobile: "9826099887",
        createdAt: twoDaysAgo,
      },
      {
        id: "cust-1003",
        uniqueId: "CUST-1003",
        name: "Suresh Sharma",
        fatherName: "Mohanlal",
        mobile: "9981234567",
        createdAt: twoDaysAgo,
      },
      {
        id: "cust-1004",
        uniqueId: "CUST-1004",
        name: "Anita Verma",
        fatherName: "Ramlal",
        mobile: "9425012345",
        createdAt: twoDaysAgo,
      },
      {
        id: "cust-1005",
        uniqueId: "CUST-1005",
        name: "Kailash Patel",
        fatherName: "Gopaldas",
        mobile: "9755054321",
        createdAt: twoDaysAgo,
      },
    ],
    transactions: [
      {
        id: "tx-1",
        customerId: "cust-1001",
        type: "UDHAAR",
        amount: 650,
        narration: "Aata 10kg, Tel 1L",
        createdAt: twoDaysAgo,
        source: "MANUAL",
      },
      {
        id: "tx-2",
        customerId: "cust-1003",
        type: "UDHAAR",
        amount: 1200,
        narration: "Monthly ration",
        createdAt: yesterdayB,
        source: "MANUAL",
      },
      {
        id: "tx-3",
        customerId: "cust-1004",
        type: "UDHAAR",
        amount: 450,
        narration: "Chai patti, Shakkar",
        createdAt: yesterdayA,
        source: "VOICE",
      },
      {
        id: "tx-4",
        customerId: "cust-1004",
        type: "JAMA",
        amount: 450,
        narration: "UPI received",
        createdAt: todayEarlier,
        source: "MANUAL",
      },
      {
        id: "tx-5",
        customerId: "cust-1002",
        type: "UDHAAR",
        amount: 320,
        narration: "Dal chawal",
        createdAt: todayEarlier,
        source: "VOICE",
      },
      {
        id: "tx-6",
        customerId: "cust-1001",
        type: "JAMA",
        amount: 250,
        narration: "Cash jama",
        createdAt: todayMorning,
        source: "VOICE",
      },
    ],
    recycleBin: [],
    templates: { ...DEFAULT_TEMPLATES },
    whatsappSettings: {
      senderNumber: "9876543210",
      autoSendOnEntry: true,
      webhookUrl: "",
      deliveryChannel: "whatsapp_then_sms",
    },
  };
}

function getSigningSecret(): string {
  const seed =
    process.env.SESSION_SECRET?.trim() ||
    process.env.OWNER_ADMIN_PASSCODE?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.FAST2SMS_API_KEY?.trim() ||
    process.env.TWILIO_AUTH_TOKEN?.trim() ||
    "bahivoice-khata-local-hmac-seed";
  return crypto.createHash("sha256").update(`bahivoice:${seed}`).digest("hex");
}

function getEncryptionKey(): Buffer {
  return crypto.createHash("sha256").update(`enc:${getSigningSecret()}`).digest();
}

function signHmacToken(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyHmacToken<T extends object>(token: string): T | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  const bufA = Buffer.from(sig, "utf8");
  const bufB = Buffer.from(expected, "utf8");
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T & {
      exp?: number;
    };
    if (typeof parsed.exp === "number" && Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function encryptSessionPayload(payload: object): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

function decryptSessionPayload<T extends object>(token: string): T | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [ivB64, tagB64, dataB64] = parts;
  try {
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const data = Buffer.from(dataB64, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(decrypted) as T & { exp?: number };
    if (typeof parsed.exp === "number" && Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createApiApp(options?: { projectRoot?: string }): express.Express {
  const PROJECT_ROOT = path.resolve(options?.projectRoot || DEFAULT_PROJECT_ROOT);
  const DATA_DIR = IS_VERCEL
    ? path.join(os.tmpdir(), "bahivoice-khata-data")
    : path.resolve(PROJECT_ROOT, "data");
  const STORE_FILE = path.join(DATA_DIR, "ledger-store.json");

  let memoryStoreCache: StoreShape | null = null;
  let diskWriteInFlight = false;
  let diskWriteQueued = false;
  const otpRequestHistory = new Map<string, number[]>();

  function getCloudKvConfig(): { url: string; token: string } | null {
    const url = (
      process.env.UPSTASH_REDIS_REST_URL ||
      process.env.KV_REST_API_URL ||
      ""
    )
      .trim()
      .replace(/\/+$/, "");
    const token = (
      process.env.UPSTASH_REDIS_REST_TOKEN ||
      process.env.KV_REST_API_TOKEN ||
      ""
    ).trim();
    if (!url || !token || !/^https?:\/\//i.test(url)) return null;
    return { url, token };
  }

  async function kvCommand<T = unknown>(args: string[]): Promise<T | null> {
    const kv = getCloudKvConfig();
    if (!kv) return null;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(kv.url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${kv.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (!res.ok) return null;
      const json = (await res.json()) as { result?: T; error?: string };
      if (json.error) return null;
      return json.result ?? null;
    } catch {
      return null;
    }
  }

  function getStorageStatus(): {
    mode: "cloud_kv" | "local_disk" | "vercel_ephemeral";
    persistent: boolean;
    label: string;
  } {
    if (getCloudKvConfig()) {
      return {
        mode: "cloud_kv",
        persistent: true,
        label: "Cloud KV Database Active (Permanent Across All Devices & Deploys)",
      };
    }
    if (IS_VERCEL) {
      return {
        mode: "vercel_ephemeral",
        persistent: false,
        label: "Vercel Temporary /tmp Storage (Connect Upstash/Vercel KV for Permanent Cloud DB)",
      };
    }
    return {
      mode: "local_disk",
      persistent: true,
      label: "Server Disk Storage Active",
    };
  }

  async function hydrateShopFromKv(mobile: string): Promise<void> {
    const clean = normalizeMobile(mobile);
    if (clean.length !== 10 || !getCloudKvConfig()) return;
    const store = ensureStore();
    const raw = await kvCommand<string>(["GET", `bahivoice:shop:${clean}`]);
    if (typeof raw !== "string" || !raw) return;
    try {
      const parsed = JSON.parse(raw) as ShopDataRecord;
      if (parsed && parsed.shop && normalizeMobile(parsed.shop.mobile) === clean) {
        const localCached = store.shops[clean];
        if (!localCached) {
          store.shops[clean] = parsed;
        } else {
          const kvTime = new Date(parsed.shop.lastSyncedAt || 0).getTime();
          const memTime = new Date(localCached.shop.lastSyncedAt || 0).getTime();
          if (kvTime >= memTime) {
            store.shops[clean] = parsed;
          }
        }
      }
    } catch {
      // ignore corrupted KV entry
    }
  }

  async function saveShopToKv(record: ShopDataRecord): Promise<void> {
    if (!getCloudKvConfig()) return;
    const clean = normalizeMobile(record.shop.mobile);
    if (clean.length !== 10) return;
    await Promise.all([
      kvCommand(["SET", `bahivoice:shop:${clean}`, JSON.stringify(record)]),
      kvCommand(["SADD", "bahivoice:shop_mobiles", clean]),
    ]);
  }

  async function deleteShopFromKv(mobile: string): Promise<void> {
    if (!getCloudKvConfig()) return;
    const clean = normalizeMobile(mobile);
    if (clean.length !== 10) return;
    await Promise.all([
      kvCommand(["DEL", `bahivoice:shop:${clean}`]),
      kvCommand(["SREM", "bahivoice:shop_mobiles", clean]),
    ]);
  }

  async function hydrateGlobalMetaFromKv(): Promise<void> {
    if (!getCloudKvConfig()) return;
    const store = ensureStore();
    const raw = await kvCommand<string>(["GET", "bahivoice:meta"]);
    if (typeof raw !== "string" || !raw) return;
    try {
      const parsed = JSON.parse(raw) as {
        ownerAdminHash?: string;
        globalWhatsappWebhookUrl?: string;
      };
      if (parsed.ownerAdminHash && !store.ownerAdminHash) {
        store.ownerAdminHash = parsed.ownerAdminHash;
      }
      if (parsed.globalWhatsappWebhookUrl !== undefined) {
        store.globalWhatsappWebhookUrl = parsed.globalWhatsappWebhookUrl;
      }
    } catch {
      // ignore
    }
  }

  async function saveGlobalMetaToKv(store: StoreShape): Promise<void> {
    if (!getCloudKvConfig()) return;
    await kvCommand([
      "SET",
      "bahivoice:meta",
      JSON.stringify({
        ownerAdminHash: store.ownerAdminHash || undefined,
        globalWhatsappWebhookUrl: store.globalWhatsappWebhookUrl || undefined,
      }),
    ]);
  }

  async function hydrateAllShopsFromKv(): Promise<void> {
    if (!getCloudKvConfig()) return;
    await hydrateGlobalMetaFromKv();
    const store = ensureStore();
    const mobiles = await kvCommand<string[]>(["SMEMBERS", "bahivoice:shop_mobiles"]);
    if (!Array.isArray(mobiles) || mobiles.length === 0) return;
    const keys = mobiles
      .map((m) => normalizeMobile(m))
      .filter((m) => m.length === 10)
      .map((m) => `bahivoice:shop:${m}`);
    if (keys.length === 0) return;
    const values = await kvCommand<Array<string | null>>(["MGET", ...keys]);
    if (!Array.isArray(values)) return;
    for (const raw of values) {
      if (typeof raw !== "string" || !raw) continue;
      try {
        const parsed = JSON.parse(raw) as ShopDataRecord;
        const clean = normalizeMobile(parsed?.shop?.mobile || "");
        if (clean.length === 10) {
          store.shops[clean] = parsed;
        }
      } catch {
        // ignore
      }
    }
  }

  function ensureStore(): StoreShape {
    if (memoryStoreCache) {
      return memoryStoreCache;
    }
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (!fs.existsSync(STORE_FILE)) {
        const initial: StoreShape = {
          shops: {
            "9876543210": createSeedShop(),
          },
          otps: {},
        };
        fs.writeFileSync(STORE_FILE, JSON.stringify(initial), "utf8");
        memoryStoreCache = initial;
        return initial;
      }
      const raw = fs.readFileSync(STORE_FILE, "utf8");
      const parsed = JSON.parse(raw) as StoreShape;
      if (!parsed.shops) parsed.shops = {};
      if (!parsed.otps) parsed.otps = {};
      if (!parsed.pendingPayments) parsed.pendingPayments = {};
      if (!parsed.shops["9876543210"]) {
        parsed.shops["9876543210"] = createSeedShop();
      }
      memoryStoreCache = parsed;
      return parsed;
    } catch {
      const fallback: StoreShape = memoryStoreCache || {
        shops: { "9876543210": createSeedShop() },
        otps: {},
        pendingPayments: {},
      };
      memoryStoreCache = fallback;
      try {
        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        fs.writeFileSync(STORE_FILE, JSON.stringify(fallback), "utf8");
      } catch {
        // Ignore read-only errors in ephemeral environments; memoryStoreCache retains state
      }
      return fallback;
    }
  }

  async function flushStoreToDisk() {
    if (diskWriteInFlight) {
      diskWriteQueued = true;
      return;
    }
    diskWriteInFlight = true;
    try {
      do {
        diskWriteQueued = false;
        const snapshot = memoryStoreCache;
        if (!snapshot) break;
        const serialized = JSON.stringify(snapshot);
        await fs.promises.mkdir(DATA_DIR, { recursive: true }).catch(() => {});
        const tmpFile = `${STORE_FILE}.${process.pid}.tmp`;
        try {
          await fs.promises.writeFile(tmpFile, serialized, "utf8");
          await fs.promises.rename(tmpFile, STORE_FILE);
        } catch {
          await fs.promises.writeFile(STORE_FILE, serialized, "utf8").catch(() => {});
        }
      } while (diskWriteQueued);
    } finally {
      diskWriteInFlight = false;
    }
  }

  function saveStore(store: StoreShape, changedMobile?: string) {
    memoryStoreCache = store;
    void flushStoreToDisk();
    if (changedMobile && store.shops[changedMobile]) {
      void saveShopToKv(store.shops[changedMobile]);
    }
  }

  async function persistStoreAsync(store: StoreShape, changedMobile?: string): Promise<void> {
    memoryStoreCache = store;
    const tasks: Promise<unknown>[] = [flushStoreToDisk()];
    if (changedMobile && store.shops[changedMobile]) {
      tasks.push(saveShopToKv(store.shops[changedMobile]));
    }
    await Promise.all(tasks);
  }

  function normalizeMobile(mobile: string): string {
    const digits = String(mobile || "").replace(/\D/g, "");
    return digits.length > 10 ? digits.slice(-10) : digits;
  }

  function isValidIndianMobile(mobile: string): boolean {
    if (!/^[6-9]\d{9}$/.test(mobile)) return false;
    // Reject obvious fake repeated-digit numbers like 9999999999, 8888888888, 7777777777, 6666666666
    if (/^(\d)\1{9}$/.test(mobile)) return false;
    return true;
  }

  function maskShopName(name: string): string {
    const trimmed = String(name || "").trim();
    if (trimmed.length <= 4) return `${trimmed.slice(0, 1)}***`;
    return `${trimmed.slice(0, 2)}${"*".repeat(Math.min(5, trimmed.length - 4))}${trimmed.slice(-2)}`;
  }

  function sanitizeBackupRecord(
    raw: unknown,
    expectedMobile: string,
    allowClientSub: boolean
  ): ShopDataRecord | null {
    if (!raw || typeof raw !== "object") return null;
    const obj = raw as Partial<ShopDataRecord>;
    if (!obj.shop || normalizeMobile(obj.shop.mobile || "") !== expectedMobile) {
      return null;
    }
    const shopkeeperName = String(obj.shop.shopkeeperName || "").trim().slice(0, 80);
    const shopName = String(obj.shop.shopName || "").trim().slice(0, 100);
    const shopAddress = String(obj.shop.shopAddress || "").trim().slice(0, 180);
    if (!shopkeeperName || !shopName || !shopAddress) return null;

    const customers = Array.isArray(obj.customers)
      ? obj.customers
          .filter((c) => c && typeof c.id === "string" && typeof c.name === "string")
          .map((c) => {
            const cleanAddress = String(c.address || "").trim().slice(0, 180);
            return {
              id: String(c.id).slice(0, 64),
              uniqueId: String(c.uniqueId || "CUST-1000").slice(0, 32),
              name: String(c.name).trim().slice(0, 80),
              fatherName: String(c.fatherName || "").trim().slice(0, 80),
              mobile: normalizeMobile(c.mobile || ""),
              ...(cleanAddress ? { address: cleanAddress } : {}),
              ...(c.blocked ? { blocked: true } : {}),
              createdAt: typeof c.createdAt === "string" ? c.createdAt : new Date().toISOString(),
            };
          })
      : [];

    const transactions = Array.isArray(obj.transactions)
      ? obj.transactions
          .filter(
            (t) =>
              t &&
              typeof t.id === "string" &&
              typeof t.customerId === "string" &&
              (t.type === "UDHAAR" || t.type === "JAMA") &&
              Number.isFinite(Number(t.amount)) &&
              Number(t.amount) > 0
          )
          .map((t) => ({
            id: String(t.id).slice(0, 64),
            customerId: String(t.customerId).slice(0, 64),
            type: t.type,
            amount: Math.round(Number(t.amount)),
            narration: String(t.narration || "").trim().slice(0, 200),
            ...(typeof t.photoDataUrl === "string" && t.photoDataUrl.startsWith("data:image/")
              ? { photoDataUrl: t.photoDataUrl }
              : {}),
            createdAt: typeof t.createdAt === "string" ? t.createdAt : new Date().toISOString(),
            ...(typeof t.updatedAt === "string" ? { updatedAt: t.updatedAt } : {}),
            source: t.source === "VOICE" ? ("VOICE" as const) : ("MANUAL" as const),
          }))
      : [];

    const recycleBin = Array.isArray(obj.recycleBin)
      ? obj.recycleBin
          .filter((b) => b && typeof b.id === "string" && b.transaction && typeof b.transaction.id === "string")
          .map((b) => ({
            id: String(b.id).slice(0, 64),
            transaction: {
              id: String(b.transaction.id).slice(0, 64),
              customerId: String(b.transaction.customerId).slice(0, 64),
              type: b.transaction.type === "JAMA" ? ("JAMA" as const) : ("UDHAAR" as const),
              amount: Math.max(1, Math.round(Number(b.transaction.amount) || 0)),
              narration: String(b.transaction.narration || "").trim().slice(0, 200),
              createdAt:
                typeof b.transaction.createdAt === "string"
                  ? b.transaction.createdAt
                  : new Date().toISOString(),
              ...(typeof b.transaction.updatedAt === "string"
                ? { updatedAt: b.transaction.updatedAt }
                : {}),
              source: b.transaction.source === "VOICE" ? ("VOICE" as const) : ("MANUAL" as const),
            },
            customerName: String(b.customerName || "Unknown").slice(0, 80),
            fatherName: String(b.fatherName || "").slice(0, 80),
            customerUniqueId: String(b.customerUniqueId || "").slice(0, 32),
            deletedAt: typeof b.deletedAt === "string" ? b.deletedAt : new Date().toISOString(),
          }))
      : [];

    const purgedTxIds = Array.isArray(obj.purgedTxIds)
      ? obj.purgedTxIds.filter((id): id is string => typeof id === "string").slice(-300)
      : [];

    const nowIso = new Date().toISOString();
    return {
      shop: {
        id:
          typeof obj.shop.id === "string" && obj.shop.id.trim()
            ? obj.shop.id.trim().slice(0, 64)
            : `shop-${Date.now()}`,
        shopkeeperName,
        shopName,
        shopAddress,
        mobile: expectedMobile,
        ...(typeof obj.shop.shopLogoDataUrl === "string" &&
        obj.shop.shopLogoDataUrl.startsWith("data:image/") &&
        obj.shop.shopLogoDataUrl.length <= 600_000
          ? { shopLogoDataUrl: obj.shop.shopLogoDataUrl }
          : {}),
        language: typeof obj.shop.language === "string" ? obj.shop.language : "en",
        ...(typeof obj.shop.pinHash === "string" ? { pinHash: obj.shop.pinHash } : {}),
        ...(typeof obj.shop.biometricEnabled === "boolean"
          ? { biometricEnabled: obj.shop.biometricEnabled }
          : {}),
        totalEntriesCreated: Math.max(
          Number(obj.shop.totalEntriesCreated) || 0,
          transactions.length + recycleBin.length
        ),
        ...(allowClientSub && obj.shop.subscription ? { subscription: obj.shop.subscription } : {}),
        createdAt: typeof obj.shop.createdAt === "string" ? obj.shop.createdAt : nowIso,
        lastSyncedAt: nowIso,
      },
      customers,
      transactions,
      recycleBin,
      templates: {
        udhaar: obj.templates?.udhaar || DEFAULT_TEMPLATES.udhaar,
        jama: obj.templates?.jama || DEFAULT_TEMPLATES.jama,
        reminder: obj.templates?.reminder || DEFAULT_TEMPLATES.reminder,
      },
      whatsappSettings: {
        senderNumber: expectedMobile,
        autoSendOnEntry: obj.whatsappSettings?.autoSendOnEntry ?? true,
        webhookUrl: String(obj.whatsappSettings?.webhookUrl || ""),
        deliveryChannel: obj.whatsappSettings?.deliveryChannel || "whatsapp_then_sms",
      },
      ...(Array.isArray(obj.tenKAlertedCustomerIds)
        ? { tenKAlertedCustomerIds: obj.tenKAlertedCustomerIds }
        : {}),
      purgedTxIds,
    };
  }

  function mergeShopRecordsServer(
    serverRec: ShopDataRecord,
    incomingRec: ShopDataRecord,
    mode: "login" | "sync"
  ): ShopDataRecord {
    const purgedSet = new Set<string>([
      ...(serverRec.purgedTxIds || []),
      ...(incomingRec.purgedTxIds || []),
    ]);

    const binMap = new Map<string, ShopDataRecord["recycleBin"][number]>();
    for (const item of [...(serverRec.recycleBin || []), ...(incomingRec.recycleBin || [])]) {
      if (!purgedSet.has(item.transaction.id)) {
        binMap.set(item.id, item);
      }
    }
    const deletedTxIds = new Set(Array.from(binMap.values()).map((b) => b.transaction.id));

    const txMap = new Map<string, ShopDataRecord["transactions"][number]>();
    for (const tx of serverRec.transactions || []) {
      if (!purgedSet.has(tx.id) && !deletedTxIds.has(tx.id)) {
        txMap.set(tx.id, tx);
      }
    }
    for (const tx of incomingRec.transactions || []) {
      if (purgedSet.has(tx.id) || deletedTxIds.has(tx.id)) continue;
      const existing = txMap.get(tx.id);
      if (!existing) {
        txMap.set(tx.id, tx);
      } else if (
        tx.updatedAt &&
        (!existing.updatedAt ||
          new Date(tx.updatedAt).getTime() > new Date(existing.updatedAt).getTime())
      ) {
        txMap.set(tx.id, tx);
      }
    }

    const mergedTxs = Array.from(txMap.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    const custMap = new Map<string, ShopDataRecord["customers"][number]>();
    if (mode === "login") {
      for (const c of serverRec.customers || []) {
        custMap.set(c.id, c);
      }
      for (const c of incomingRec.customers || []) {
        if (!custMap.has(c.id)) {
          custMap.set(c.id, c);
        }
      }
    } else {
      // On active sync, trust incoming customer edits/deletions while keeping any customer still referenced by merged transactions
      for (const c of incomingRec.customers || []) {
        custMap.set(c.id, c);
      }
      const referencedCustIds = new Set(mergedTxs.map((t) => t.customerId));
      for (const c of serverRec.customers || []) {
        if (referencedCustIds.has(c.id) && !custMap.has(c.id)) {
          custMap.set(c.id, c);
        }
      }
    }

    const nextTotalEntries = Math.max(
      serverRec.shop.totalEntriesCreated ?? 0,
      incomingRec.shop.totalEntriesCreated ?? 0,
      mergedTxs.length + binMap.size
    );

    const baseShop = mode === "login" ? serverRec.shop : incomingRec.shop;
    return {
      ...serverRec,
      ...(mode === "sync" ? incomingRec : {}),
      shop: {
        ...baseShop,
        // Strictly lock shop ID & createdAt so 1 mobile never mutates into a second shop ID
        id: serverRec.shop.id,
        createdAt: serverRec.shop.createdAt,
        mobile: serverRec.shop.mobile,
        totalEntriesCreated: nextTotalEntries,
        subscription: serverRec.shop.subscription,
        lastSyncedAt: new Date().toISOString(),
      },
      customers: Array.from(custMap.values()),
      transactions: mergedTxs,
      recycleBin: Array.from(binMap.values()),
      purgedTxIds: Array.from(purgedSet).slice(-300),
    };
  }

  function purgeExpiredRecycleBin(record: ShopDataRecord): ShopDataRecord {
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    const cutoff = Date.now() - thirtyDaysMs;
    return {
      ...record,
      recycleBin: (record.recycleBin || []).filter(
        (item) => new Date(item.deletedAt).getTime() > cutoff
      ),
    };
  }

  function isSubscriptionActive(sub?: SubscriptionRecord): boolean {
    if (!sub || sub.status !== "ACTIVE" || !sub.expiresAt) return false;
    return new Date(sub.expiresAt).getTime() > Date.now();
  }

  function refreshShopSubscription(record: ShopDataRecord): ShopDataRecord {
    const baselineEntries =
      record.shop.totalEntriesCreated ??
      (record.transactions?.length || 0) + (record.recycleBin?.length || 0);
    let sub = record.shop.subscription;
    if (sub && sub.status === "ACTIVE" && sub.expiresAt) {
      if (new Date(sub.expiresAt).getTime() <= Date.now()) {
        sub = { ...sub, status: "EXPIRED" };
      }
    }
    return {
      ...record,
      shop: {
        ...record.shop,
        totalEntriesCreated: baselineEntries,
        subscription: sub,
      },
    };
  }

  function getStaticOwnerQrUrl(): string | null {
    const publicAssetsDir = path.resolve(PROJECT_ROOT, "public", "assets");
    const candidates = ["owner-qr.webp", "owner-qr.png", "owner-qr.jpg", "owner-qr.jpeg"];
    for (const name of candidates) {
      const full = path.join(publicAssetsDir, name);
      if (fs.existsSync(full)) {
        return `/assets/${name}`;
      }
    }
    return null;
  }

  function safeTimingEqualHex(a: string, b: string): boolean {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");
    return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
  }

  function generateReceiptNo(): string {
    return `RCP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  }

  function activateSubscriptionPlan(
    record: ShopDataRecord,
    details: {
      planId?: SubscriptionPlanId;
      orderId?: string;
      paymentId?: string;
      verifiedBy: "razorpay" | "webhook" | "upi_webhook" | "owner";
    }
  ): ShopDataRecord {
    const plan = resolveSubscriptionPlan(
      details.planId || record.shop.subscription?.pendingPlanId,
      record.shop.subscription?.amountInr
    );
    const now = new Date();
    const baseMs =
      isSubscriptionActive(record.shop.subscription) && record.shop.subscription?.expiresAt
        ? new Date(record.shop.subscription.expiresAt).getTime()
        : now.getTime();
    const expiresAt = new Date(
      baseMs + plan.days * 24 * 60 * 60 * 1000
    ).toISOString();

    return {
      ...record,
      shop: {
        ...record.shop,
        lastSyncedAt: now.toISOString(),
        subscription: {
          planId: plan.id,
          planName: plan.title,
          amountInr: plan.amountInr,
          planDays: plan.days,
          status: "ACTIVE",
          activatedAt: now.toISOString(),
          expiresAt,
          orderId: details.orderId,
          paymentId: details.paymentId,
          receiptNo: generateReceiptNo(),
          verifiedBy: details.verifiedBy,
        },
      },
    };
  }

  function getGenAiClient(): GoogleGenAI {
    return new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }

  const app = express();
  const jsonParser = express.json({
    limit: "35mb",
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  });
  app.use((req, res, next) => {
    if (req.body !== undefined) {
      if (typeof req.body === "string" && req.body.trim().startsWith("{")) {
        try {
          req.body = JSON.parse(req.body);
        } catch {
          // leave as-is
        }
      }
      if (req.readableEnded) {
        next();
        return;
      }
    }
    jsonParser(req, res, next);
  });

  function parseCookieHeader(header: string | undefined): Record<string, string> {
    const out: Record<string, string> = {};
    if (!header) return out;
    for (const part of header.split(";")) {
      const idx = part.indexOf("=");
      if (idx === -1) continue;
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      if (key) {
        try {
          out[key] = decodeURIComponent(val);
        } catch {
          out[key] = val;
        }
      }
    }
    return out;
  }

  function getWakitApiKey(): string {
    const direct =
      process.env.WAKIT_API_KEY?.trim() ||
      process.env.WAKIT_KEY?.trim() ||
      process.env.WAKIT_TOKEN?.trim() ||
      process.env.WAKIT_SECRET?.trim() ||
      process.env.NEXT_PUBLIC_WAKIT_API_KEY?.trim() ||
      process.env.VITE_WAKIT_API_KEY?.trim() ||
      "";
    if (direct) return direct;
    for (const candidate of [
      process.env.FAST2SMS_API_KEY,
      process.env.WHATSAPP_CLOUD_ACCESS_TOKEN,
      process.env.OTP_API_KEY,
      process.env.SMS_API_KEY,
    ]) {
      const val = (candidate || "").trim();
      if (/^wk_(live|test)_/i.test(val)) return val;
    }
    return "";
  }

  async function sendWakitOtp(
    mobile: string,
    wakitKey: string
  ): Promise<{ sent: boolean; otpId?: string; error?: string }> {
    try {
      const resp = await fetch("https://wakit.in/api/v1/otp/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${wakitKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          to: `+91${mobile}`,
          code_length: 6,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        success?: boolean;
        id?: string;
        otp_id?: string;
        message?: string;
        error?: string | { message?: string };
        data?: { id?: string; otp_id?: string };
      };
      const otpId = json.data?.id || json.id || json.data?.otp_id || json.otp_id;
      if (resp.ok && json.success !== false && otpId) {
        return { sent: true, otpId };
      }
      const errMsg =
        (typeof json.error === "string" ? json.error : json.error?.message) ||
        json.message ||
        `Wakit OTP error (${resp.status})`;
      return { sent: false, error: errMsg };
    } catch (err: unknown) {
      return {
        sent: false,
        error: err instanceof Error ? err.message : "Wakit network error",
      };
    }
  }

  async function verifyWakitOtp(
    otpId: string,
    code: string,
    wakitKey: string
  ): Promise<{ verified: boolean; error?: string }> {
    try {
      const resp = await fetch("https://wakit.in/api/v1/otp/verify", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${wakitKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          id: otpId,
          code,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        success?: boolean;
        verified?: boolean;
        status?: string;
        message?: string;
        error?: string | { message?: string };
        data?: { verified?: boolean; status?: string };
      };
      const isOk =
        resp.ok &&
        json.success !== false &&
        (json.data?.verified === true ||
          json.verified === true ||
          json.data?.status === "verified" ||
          json.status === "verified");
      if (isOk) {
        return { verified: true };
      }
      const errMsg =
        (typeof json.error === "string" ? json.error : json.error?.message) ||
        json.message ||
        "Incorrect or expired WhatsApp OTP.";
      return { verified: false, error: errMsg };
    } catch (err: unknown) {
      return {
        verified: false,
        error: err instanceof Error ? err.message : "Wakit verification network error",
      };
    }
  }

  async function sendRealTimeSmsOtp(
    mobile: string,
    otp: string
  ): Promise<{ configured: boolean; sent: boolean; provider?: string; error?: string }> {
    const fast2SmsKey = process.env.FAST2SMS_API_KEY?.trim();
    if (fast2SmsKey && !/^wk_(live|test)_/i.test(fast2SmsKey)) {
      try {
        const resp = await fetch("https://www.fast2sms.com/dev/bulkV2", {
          method: "POST",
          headers: {
            authorization: fast2SmsKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            route: "otp",
            variables_values: otp,
            numbers: mobile,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          return?: boolean;
          message?: string | string[];
        };
        if (resp.ok && data.return !== false) {
          return { configured: true, sent: true, provider: "fast2sms" };
        }
        const msg = Array.isArray(data.message)
          ? data.message.join(", ")
          : data.message || "Fast2SMS delivery failed";
        return { configured: true, sent: false, provider: "fast2sms", error: msg };
      } catch (err: unknown) {
        return {
          configured: true,
          sent: false,
          provider: "fast2sms",
          error: err instanceof Error ? err.message : "Fast2SMS network error",
        };
      }
    }

    const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
    const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    const twilioFrom = process.env.TWILIO_FROM_NUMBER?.trim();
    if (twilioSid && twilioToken && twilioFrom) {
      try {
        const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString("base64");
        const body = new URLSearchParams({
          To: `+91${mobile}`,
          From: twilioFrom,
          Body: `Your BahiVoice Khata verification OTP is ${otp}. Valid for 5 minutes.`,
        });
        const resp = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
          {
            method: "POST",
            headers: {
              Authorization: `Basic ${auth}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: body.toString(),
            signal: AbortSignal.timeout(8000),
          }
        );
        if (resp.ok) {
          return { configured: true, sent: true, provider: "twilio" };
        }
        const errJson = (await resp.json().catch(() => ({}))) as { message?: string };
        return {
          configured: true,
          sent: false,
          provider: "twilio",
          error: errJson.message || "Twilio SMS failed",
        };
      } catch (err: unknown) {
        return {
          configured: true,
          sent: false,
          provider: "twilio",
          error: err instanceof Error ? err.message : "Twilio network error",
        };
      }
    }

    return { configured: false, sent: false };
  }

  // Health Check
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, vercel: IS_VERCEL });
  });

  // Auth: Check whether a mobile number already has a registered shop (1 Mobile = 1 Shop)
  app.get("/api/auth/check-mobile/:mobile", async (req, res) => {
    const mobile = normalizeMobile(req.params.mobile);
    if (mobile.length !== 10) {
      res.status(400).json({ error: "Valid 10-digit mobile number is required." });
      return;
    }
    const validFormat = isValidIndianMobile(mobile);
    await hydrateShopFromKv(mobile);
    const store = ensureStore();
    const existing = store.shops[mobile];
    res.json({
      ok: true,
      validFormat,
      registered: Boolean(existing),
      maskedShopName: existing ? maskShopName(existing.shop.shopName) : undefined,
    });
  });

  // Auth: Request OTP (Wakit WhatsApp OTP, Fast2SMS, or Twilio + stateless HMAC OTP token)
  app.post("/api/auth/request-otp", async (req, res) => {
    try {
      const mobile = normalizeMobile(req.body?.mobile);
      const mode = req.body?.mode === "register" ? "register" : "login";
      const hasLocalBackup = Boolean(req.body?.hasLocalBackup);

      if (!isValidIndianMobile(mobile)) {
        res.status(400).json({
          error:
            "Kripya sahi 10-digit Indian mobile number daalein (6, 7, 8 ya 9 se shuru hone wala asli number).",
        });
        return;
      }

      if (mode === "register" && mobile === "9876543210") {
        res.status(409).json({
          error:
            "Yeh Demo Shop ka number hai. Nayi dukan register karne ke liye apna asli 10-digit mobile number daalein.",
          alreadyRegistered: true,
        });
        return;
      }

      await hydrateShopFromKv(mobile);
      const store = ensureStore();
      const existing = store.shops[mobile];
      const exists = Boolean(existing);

      if (mode === "register" && (exists || hasLocalBackup)) {
        res.status(409).json({
          error:
            "Is mobile number se pehle se ek dukan registered hai. Ek mobile number se sirf 1 hi dukan ban sakti hai — kripya Login karein.",
          alreadyRegistered: true,
          maskedShopName: existing ? maskShopName(existing.shop.shopName) : undefined,
        });
        return;
      }

      if (mode === "login" && !exists && !hasLocalBackup) {
        res.status(404).json({
          error: "No shop found for this mobile number. Please register your shop first.",
        });
        return;
      }

      // Per-mobile OTP request rate limit (max 6 per 10 minutes)
      const nowMs = Date.now();
      const recentReqs = (otpRequestHistory.get(mobile) || []).filter(
        (ts) => nowMs - ts < 10 * 60 * 1000
      );
      if (recentReqs.length >= 6) {
        res.status(429).json({
          error: "Bahut zyada OTP requests ho gayi hain. Kripya kuch der baad retry karein.",
        });
        return;
      }
      otpRequestHistory.set(mobile, [...recentReqs, nowMs]);

      const expiresAt = nowMs + 5 * 60 * 1000;
      const wakitKey = getWakitApiKey();
      if (wakitKey) {
        const wakitRes = await sendWakitOtp(mobile, wakitKey);
        if (!wakitRes.sent || !wakitRes.otpId) {
          res.status(502).json({
            error: `Wakit WhatsApp OTP send nahi ho paya: ${wakitRes.error || "Unknown error"}`,
          });
          return;
        }

        store.otps[mobile] = {
          code: "",
          expiresAt,
          provider: "wakit",
          wakitOtpId: wakitRes.otpId,
          attempts: 0,
        };
        saveStore(store);

        const otpToken = signHmacToken({
          mobile,
          mode,
          provider: "wakit",
          wakitOtpId: wakitRes.otpId,
          exp: expiresAt,
        });

        res.cookie("otp_challenge", otpToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production" || IS_VERCEL,
          sameSite: "lax",
          maxAge: 5 * 60 * 1000,
        });

        res.json({
          ok: true,
          mobile,
          realSmsSent: true,
          channel: "whatsapp",
          provider: "wakit",
          expiresInSeconds: 300,
          otpToken,
        });
        return;
      }

      const otp = String(Math.floor(100000 + Math.random() * 900000));
      store.otps[mobile] = {
        code: otp,
        expiresAt,
        attempts: 0,
      };
      saveStore(store);

      const smsResult = await sendRealTimeSmsOtp(mobile, otp);
      if (!smsResult.configured) {
        delete store.otps[mobile];
        saveStore(store);
        res.status(503).json({
          error:
            "OTP active karne ke liye Settings / Environment Variables mein WAKIT_API_KEY (WhatsApp OTP) ya FAST2SMS_API_KEY add karein.",
        });
        return;
      }

      if (!smsResult.sent) {
        delete store.otps[mobile];
        saveStore(store);
        res.status(502).json({
          error: `SMS OTP send nahi ho paya (${smsResult.provider}): ${smsResult.error}`,
        });
        return;
      }

      const otpDigest = crypto
        .createHash("sha256")
        .update(`${mobile}:${mode}:${otp}`)
        .digest("hex");
      const otpToken = signHmacToken({
        mobile,
        mode,
        provider: smsResult.provider || "sms",
        digest: otpDigest,
        exp: expiresAt,
      });

      res.cookie("otp_challenge", otpToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production" || IS_VERCEL,
        sameSite: "lax",
        maxAge: 5 * 60 * 1000,
      });

      res.json({
        ok: true,
        mobile,
        realSmsSent: true,
        channel: "sms",
        provider: smsResult.provider,
        expiresInSeconds: 300,
        otpToken,
      });
    } catch (err: unknown) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `OTP request server error: ${err.message}`
            : "Unexpected server error while sending OTP.",
      });
    }
  });

  // Auth: Verify OTP & Login or Register (enforces 1 Mobile = 1 Shop + restores & merges full history)
  app.post("/api/auth/verify-otp", async (req, res) => {
    try {
      const mobile = normalizeMobile(req.body?.mobile);
      const otp = String(req.body?.otp || "").trim();
      const mode = req.body?.mode === "register" ? "register" : "login";

      if (!isValidIndianMobile(mobile) || !/^\d{6}$/.test(otp)) {
        res.status(400).json({ error: "Please enter a valid 10-digit mobile number and 6-digit OTP." });
        return;
      }

      await hydrateShopFromKv(mobile);
      const store = ensureStore();
      const recordOtp = store.otps[mobile];
      if (recordOtp && (recordOtp.attempts || 0) >= 5) {
        delete store.otps[mobile];
        saveStore(store);
        res.status(429).json({
          error: "Bahut zyada galat OTP attempts ho gaye. Kripya naya OTP mangwayein.",
        });
        return;
      }

      const cookies = parseCookieHeader(req.headers.cookie);
      const rawOtpToken =
        (typeof req.body?.otpToken === "string" && req.body.otpToken.trim()) ||
        cookies.otp_challenge ||
        "";

      const tokenPayload = rawOtpToken
        ? verifyHmacToken<{
            mobile?: string;
            mode?: string;
            provider?: string;
            wakitOtpId?: string;
            digest?: string;
          }>(rawOtpToken)
        : null;

      const wakitOtpId =
        (recordOtp && Date.now() <= recordOtp.expiresAt ? recordOtp.wakitOtpId : undefined) ||
        (tokenPayload &&
        tokenPayload.mobile === mobile &&
        tokenPayload.mode === mode &&
        tokenPayload.provider === "wakit"
          ? tokenPayload.wakitOtpId
          : undefined);

      let otpVerified = false;
      let verifyErrorMsg = "Incorrect or expired OTP. Please check and try again.";

      if (wakitOtpId) {
        const wakitKey = getWakitApiKey();
        if (!wakitKey) {
          res.status(503).json({ error: "WAKIT_API_KEY missing on server." });
          return;
        }
        const wakitCheck = await verifyWakitOtp(wakitOtpId, otp, wakitKey);
        otpVerified = wakitCheck.verified;
        if (!otpVerified && wakitCheck.error) {
          verifyErrorMsg = wakitCheck.error;
        }
      } else if (recordOtp && Date.now() <= recordOtp.expiresAt && recordOtp.code === otp) {
        otpVerified = true;
      } else if (
        tokenPayload &&
        tokenPayload.mobile === mobile &&
        tokenPayload.mode === mode &&
        tokenPayload.digest
      ) {
        const expectedDigest = crypto
          .createHash("sha256")
          .update(`${mobile}:${mode}:${otp}`)
          .digest("hex");
        if (safeTimingEqualHex(expectedDigest, tokenPayload.digest)) {
          otpVerified = true;
        }
      }

      if (!otpVerified) {
        if (recordOtp) {
          recordOtp.attempts = (recordOtp.attempts || 0) + 1;
          saveStore(store);
        }
        res.status(401).json({ error: verifyErrorMsg });
        return;
      }

      delete store.otps[mobile];
      res.clearCookie("otp_challenge");

      if (mode === "register") {
        // STRICT LOCK: Never overwrite or create a second shop for an already registered mobile
        if (store.shops[mobile]) {
          res.status(409).json({
            error:
              "Is mobile number se pehle se ek dukan registered hai. Ek mobile number se sirf 1 hi dukan ban sakti hai — kripya Login karein.",
            alreadyRegistered: true,
          });
          return;
        }

        const shopkeeperName = String(req.body?.shopkeeperName || "").trim().slice(0, 80);
        const shopName = String(req.body?.shopName || "").trim().slice(0, 100);
        const shopAddress = String(req.body?.shopAddress || "").trim().slice(0, 180);
        const rawLogo =
          typeof req.body?.shopLogoDataUrl === "string" ? req.body.shopLogoDataUrl.trim() : "";
        const shopLogoDataUrl =
          rawLogo.startsWith("data:image/") && rawLogo.length <= 600_000
            ? rawLogo
            : undefined;

        if (
          shopkeeperName.length < 2 ||
          shopName.length < 2 ||
          shopAddress.length < 2 ||
          /^\d+$/.test(shopkeeperName) ||
          /^\d+$/.test(shopName)
        ) {
          res.status(400).json({
            error: "Kripya sahi Shopkeeper Name, Shop Name, aur Shop Address daalein.",
          });
          return;
        }

        const nowIso = new Date().toISOString();
        const newShop: ShopDataRecord = {
          shop: {
            id: `shop-${Date.now()}`,
            shopkeeperName,
            shopName,
            shopAddress,
            mobile,
            ...(shopLogoDataUrl ? { shopLogoDataUrl } : {}),
            language: "en",
            createdAt: nowIso,
            lastSyncedAt: nowIso,
          },
          customers: [],
          transactions: [],
          recycleBin: [],
          templates: { ...DEFAULT_TEMPLATES },
          whatsappSettings: {
            senderNumber: mobile,
            autoSendOnEntry: true,
            webhookUrl: "",
            deliveryChannel: "whatsapp_then_sms",
          },
        };

        store.shops[mobile] = newShop;
        await persistStoreAsync(store, mobile);
        res.json({ ok: true, isNewUser: true, data: newShop });
        return;
      }

      let existing = store.shops[mobile];
      const sanitizedBackup = sanitizeBackupRecord(
        req.body?.localBackup,
        mobile,
        !existing && IS_VERCEL
      );

      if (existing && sanitizedBackup) {
        existing = mergeShopRecordsServer(existing, sanitizedBackup, "login");
      } else if (!existing && sanitizedBackup) {
        existing = sanitizedBackup;
      }

      if (!existing) {
        res.status(404).json({ error: "Shop account not found. Please register your shop first." });
        return;
      }

      const cleaned = refreshShopSubscription(purgeExpiredRecycleBin(existing));
      store.shops[mobile] = cleaned;
      await persistStoreAsync(store, mobile);
      res.json({ ok: true, isNewUser: false, data: cleaned });
    } catch (err: unknown) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `OTP verify server error: ${err.message}`
            : "Unexpected server error while verifying OTP.",
      });
    }
  });

  // Cloud Backup / Sync GET (supports lightweight ?since=... diff check for instant background auto-refresh)
  app.get("/api/sync/:mobile", async (req, res) => {
    const mobile = normalizeMobile(req.params.mobile);
    await hydrateShopFromKv(mobile);
    const store = ensureStore();
    const shopData = store.shops[mobile];
    if (!shopData) {
      res.status(404).json({ error: "Shop backup not found." });
      return;
    }
    const cleaned = refreshShopSubscription(purgeExpiredRecycleBin(shopData));
    const changed =
      cleaned.recycleBin.length !== shopData.recycleBin.length ||
      cleaned.shop.subscription?.status !== shopData.shop.subscription?.status ||
      cleaned.shop.totalEntriesCreated !== shopData.shop.totalEntriesCreated;
    if (changed) {
      store.shops[mobile] = cleaned;
      saveStore(store, mobile);
    }

    const since = typeof req.query.since === "string" ? req.query.since : "";
    const reqTx = Number(req.query.tx);
    const reqCust = Number(req.query.cust);
    const reqBin = Number(req.query.bin);
    const reqSub = typeof req.query.sub === "string" ? req.query.sub : "";
    const currentSub = cleaned.shop.subscription?.status || "FREE";

    if (
      since &&
      cleaned.shop.lastSyncedAt === since &&
      Number.isFinite(reqTx) &&
      reqTx === cleaned.transactions.length &&
      Number.isFinite(reqCust) &&
      reqCust === cleaned.customers.length &&
      Number.isFinite(reqBin) &&
      reqBin === cleaned.recycleBin.length &&
      (!reqSub || reqSub === currentSub)
    ) {
      res.json({ ok: true, unchanged: true });
      return;
    }

    res.json({ ok: true, unchanged: false, data: cleaned });
  });

  // Cloud Backup / Sync POST (with server-authoritative quota & shop-identity preservation)
  app.post("/api/sync/:mobile", async (req, res) => {
    const mobile = normalizeMobile(req.params.mobile);
    const payload = req.body as ShopDataRecord | undefined;
    if (!mobile || !payload || !payload.shop) {
      res.status(400).json({ error: "Invalid shop backup payload." });
      return;
    }
    await hydrateShopFromKv(mobile);
    const store = ensureStore();
    const existing = store.shops[mobile]
      ? refreshShopSubscription(store.shops[mobile])
      : undefined;

    const existingTxIds = new Set((existing?.transactions || []).map((t) => t.id));
    const existingBinIds = new Set(
      (existing?.recycleBin || []).map((b) => b.transaction.id)
    );
    const incomingTxs = Array.isArray(payload.transactions) ? payload.transactions : [];
    let addedEntriesCount = 0;
    for (const tx of incomingTxs) {
      if (
        tx &&
        typeof tx.id === "string" &&
        !existingTxIds.has(tx.id) &&
        !existingBinIds.has(tx.id)
      ) {
        addedEntriesCount += 1;
      }
    }

    const existingTotalEntries =
      existing?.shop.totalEntriesCreated ??
      (existing?.transactions.length || 0) + (existing?.recycleBin.length || 0);
    const nextTotalEntries = Math.max(
      existingTotalEntries + addedEntriesCount,
      incomingTxs.length + (Array.isArray(payload.recycleBin) ? payload.recycleBin.length : 0)
    );

    const serverSub = existing?.shop.subscription ?? (IS_VERCEL ? payload.shop.subscription : undefined);
    if (
      addedEntriesCount > 0 &&
      nextTotalEntries > FREE_ENTRY_LIMIT &&
      !isSubscriptionActive(serverSub)
    ) {
      res.status(402).json({
        error:
          "100 free entries limit reached. Pack activate karein (₹100 se shuru) aur unlimited entries likhein.",
        code: "SUBSCRIPTION_REQUIRED",
        totalEntriesCreated: existingTotalEntries,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const sanitizedIncoming = sanitizeBackupRecord(payload, mobile, IS_VERCEL && !existing);
    const candidatePayload: ShopDataRecord = sanitizedIncoming || {
      ...payload,
      shop: {
        ...payload.shop,
        mobile,
        totalEntriesCreated: nextTotalEntries,
        subscription: serverSub,
        lastSyncedAt: nowIso,
      },
    };

    const mergedRecord = existing
      ? mergeShopRecordsServer(
          {
            ...existing,
            shop: {
              ...existing.shop,
              subscription: serverSub,
            },
          },
          candidatePayload,
          "sync"
        )
      : candidatePayload;

    const cleaned = refreshShopSubscription(
      purgeExpiredRecycleBin({
        ...mergedRecord,
        shop: {
          ...mergedRecord.shop,
          mobile,
          totalEntriesCreated: Math.max(
            nextTotalEntries,
            mergedRecord.shop.totalEntriesCreated ?? 0
          ),
          subscription: serverSub,
          lastSyncedAt: nowIso,
        },
      })
    );
    store.shops[mobile] = cleaned;
    await persistStoreAsync(store, mobile);
    res.json({ ok: true, lastSyncedAt: nowIso, data: cleaned });
  });

  // Update Shop Profile
  app.post("/api/shop/update-profile", async (req, res) => {
    const oldMobile = normalizeMobile(req.body?.oldMobile);
    const newMobile = normalizeMobile(req.body?.mobile || oldMobile);
    const shopkeeperName = String(req.body?.shopkeeperName || "").trim().slice(0, 80);
    const shopName = String(req.body?.shopName || "").trim().slice(0, 100);
    const shopAddress = String(req.body?.shopAddress || "").trim().slice(0, 180);

    if (
      !oldMobile ||
      !isValidIndianMobile(newMobile) ||
      shopkeeperName.length < 2 ||
      shopName.length < 2 ||
      shopAddress.length < 2
    ) {
      res.status(400).json({
        error: "All shop profile fields and a valid 10-digit Indian mobile are required.",
      });
      return;
    }

    await Promise.all([hydrateShopFromKv(oldMobile), hydrateShopFromKv(newMobile)]);
    const store = ensureStore();
    const existing = store.shops[oldMobile];
    if (!existing) {
      res.status(404).json({ error: "Shop account not found." });
      return;
    }

    if (newMobile !== oldMobile && store.shops[newMobile]) {
      res.status(409).json({
        error: "Another shop is already registered with this mobile number.",
      });
      return;
    }

    const rawLogo = req.body?.shopLogoDataUrl;
    let nextLogo = existing.shop.shopLogoDataUrl;
    if (typeof rawLogo === "string") {
      const trimmedLogo = rawLogo.trim();
      if (!trimmedLogo) {
        nextLogo = undefined;
      } else if (trimmedLogo.startsWith("data:image/") && trimmedLogo.length <= 600_000) {
        nextLogo = trimmedLogo;
      }
    }

    const updatedRecord: ShopDataRecord = {
      ...existing,
      shop: {
        ...existing.shop,
        shopkeeperName,
        shopName,
        shopAddress,
        mobile: newMobile,
        shopLogoDataUrl: nextLogo,
        lastSyncedAt: new Date().toISOString(),
      },
    };

    if (newMobile !== oldMobile) {
      delete store.shops[oldMobile];
      await deleteShopFromKv(oldMobile);
    }
    store.shops[newMobile] = updatedRecord;
    await persistStoreAsync(store, newMobile);

    res.json({ ok: true, data: updatedRecord });
  });

  function formatGeminiError(err: unknown): string {
    const raw = err instanceof Error ? err.message : String(err || "Voice parser error");
    try {
      const parsedErr = JSON.parse(raw) as { error?: { message?: string } };
      if (parsedErr?.error?.message) return parsedErr.error.message;
    } catch {
      // not JSON
    }
    return raw;
  }

  function isTransientGeminiError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err || "");
    return /\b(429|500|502|503|504|UNAVAILABLE|RESOURCE_EXHAUSTED)\b/i.test(msg);
  }

  async function runGeminiWithRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
    let lastErr: unknown;
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        if (!isTransientGeminiError(err) || i === attempts - 1) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
    }
    throw lastErr;
  }

  // Smart Voice Entry Parser via Gemini (Single-pass ultra-fast)
  app.post("/api/voice/parse", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error:
            "Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Environment Variables / Secrets.",
        });
        return;
      }

      const {
        transcript: incomingTranscript,
        audioBase64,
        mimeType,
        customers = [],
        language = "en",
      } = req.body as {
        transcript?: string;
        audioBase64?: string;
        mimeType?: string;
        customers?: Array<{
          id: string;
          uniqueId: string;
          name: string;
          fatherName: string;
          balance: number;
        }>;
        language?: string;
      };

      const transcriptText = String(incomingTranscript || "").trim();
      const cleanMimeType =
        String(mimeType || "audio/wav").split(";")[0].trim() || "audio/wav";

      if (!transcriptText && !audioBase64) {
        res.status(400).json({ error: "No speech or audio command was received." });
        return;
      }

      // Fast server-side silence guard for WAV recordings (returns in <1ms without hitting AI)
      if (!transcriptText && audioBase64 && cleanMimeType === "audio/wav") {
        try {
          const wavBuf = Buffer.from(audioBase64, "base64");
          if (
            wavBuf.length >= 44 &&
            wavBuf.toString("ascii", 0, 4) === "RIFF" &&
            wavBuf.toString("ascii", 8, 12) === "WAVE"
          ) {
            const bitsPerSample = wavBuf.readUInt16LE(34);
            if (bitsPerSample === 16) {
              let peakAbs = 0;
              for (let off = 44; off + 1 < wavBuf.length; off += 2) {
                const sample = Math.abs(wavBuf.readInt16LE(off));
                if (sample > peakAbs) {
                  peakAbs = sample;
                  if (peakAbs >= 60) break;
                }
              }
              if (peakAbs < 60) {
                res.json({
                  ok: true,
                  parsed: {
                    transcript: "",
                    customerName: "",
                    fatherName: "",
                    amount: 0,
                    type: "UDHAAR",
                    narration: "",
                    matchedCustomerIds: [],
                    matchStatus: "NEW_CUSTOMER",
                    confidence: "LOW",
                  },
                });
                return;
              }
            }
          }
        } catch {
          // ignore malformed WAV header and let AI inspect
        }
      }

      const ai = getGenAiClient();

      const customerDirectory = customers.map((c) => ({
        id: c.id,
        uniqueId: c.uniqueId,
        name: c.name,
        father: c.fatherName,
      }));

      const instructionPrompt = `You are a strict Indian shopkeeper ledger (Udhaar / Khata) voice parser. Language: ${language}.
${
  transcriptText
    ? `Command: "${transcriptText}"`
    : "Listen ONLY to the clearest, closest foreground speaker giving a shop ledger command and transcribe into 'transcript'. Completely IGNORE faint background chatter, distant/side voices, TV/fan noise, or unclear murmur. If only faint/side noise or silence is heard with no clear foreground ledger command, set transcript='', customerName='', fatherName='', customerUniqueId='', amount=0, confidence='LOW'. NEVER invent or guess names or numbers."
}
Customers:${JSON.stringify(customerDirectory)}
Rules:
1. CUSTOMER ID ENTRY: If user speaks a customer ID or khata number (e.g. "1003 ke 400 jama", "CUST-1003 200 udhar", "id 1003 500 jama"), match customer by uniqueId, set customerUniqueId=c.uniqueId, customerName=c.name, fatherName=c.fatherName, matchedCustomerIds=[c.id], matchStatus="EXACT", and amount=the rupee amount (NEVER put the customer ID number into amount!).
2. NAME + FATHER NAME STRICT RULE: Extract spoken customerName and spoken fatherName (transliterate Devanagari/regional speech to Latin script). ONLY match a customer if BOTH customerName AND fatherName match (small phonetic/spelling differences like "Kian"/"Kisan" or "Chunni Lal"/"Chunilal" are OK). If the speaker gives a DIFFERENT fatherName (e.g. spoken father "Ram Lala" vs stored father "Chunilal"), NEVER match that customer — return matchedCustomerIds=[] and matchStatus="NEW_CUSTOMER".
3. If ONLY customerName was spoken without any fatherName, match customer(s) with matching name (if >1 -> matchStatus="AMBIGUOUS").
4. type: "UDHAAR" (udhar/baki/likho/credit) or "JAMA" (jama/diya/paid/vasool/received).
5. amount: numeric INR amount from speech/text (convert Hindi/regional number words like "do sau"=200, "paanch sau"=500, "ek hazar"=1000). Use 0 if no amount was spoken.
6. narration: short items/note if spoken, else "".`;

      const inputBlocks: Array<
        | { type: "text"; text: string }
        | { type: "audio"; mime_type: string; data: string }
      > = [];

      if (!transcriptText && audioBase64) {
        inputBlocks.push({
          type: "audio",
          mime_type: cleanMimeType,
          data: audioBase64,
        });
      }
      inputBlocks.push({ type: "text", text: instructionPrompt });

      const responseFormat = {
        type: "text" as const,
        mime_type: "application/json" as const,
        schema: {
          type: "object",
          properties: {
            transcript: { type: "string" },
            customerName: { type: "string" },
            fatherName: { type: "string" },
            customerUniqueId: { type: "string" },
            amount: { type: "number" },
            type: { type: "string" },
            narration: { type: "string" },
            matchedCustomerIds: {
              type: "array",
              items: { type: "string" },
            },
            matchStatus: { type: "string" },
            confidence: { type: "string" },
          },
          required: [
            "transcript",
            "customerName",
            "fatherName",
            "customerUniqueId",
            "amount",
            "type",
            "narration",
            "matchedCustomerIds",
            "matchStatus",
            "confidence",
          ],
        },
      };

      let parseInteraction;
      try {
        parseInteraction = await runGeminiWithRetry(() =>
          ai.interactions.create({
            model: "gemini-3.5-flash-lite",
            input: inputBlocks,
            generation_config: { thinking_level: "minimal" },
            store: false,
            response_format: responseFormat,
          })
        );
      } catch (primaryErr) {
        if (isTransientGeminiError(primaryErr)) {
          parseInteraction = await runGeminiWithRetry(() =>
            ai.interactions.create({
              model: "gemini-4-hydrogen",
              input: inputBlocks,
              generation_config: { thinking_level: "low" },
              store: false,
              response_format: responseFormat,
            })
          );
        } else {
          throw primaryErr;
        }
      }

      const rawJson = (parseInteraction.output_text || "{}").trim();
      const parsed = JSON.parse(rawJson) as {
        transcript?: string;
        customerName?: string;
        fatherName?: string;
        customerUniqueId?: string;
        amount?: number;
        type?: string;
        narration?: string;
        matchedCustomerIds?: string[];
        matchStatus?: string;
        confidence?: string;
      };

      // Deterministic server-side verification to enforce ID & strict Name + Father Name rules
      const finalTranscript = String(parsed.transcript || transcriptText || "").trim();
      const normalizeServerTokens = (val: string) =>
        String(val || "")
          .toLowerCase()
          .replace(/[.,/#!$%^&*;:{}=\-_`~()'"?।|]/g, " ")
          .replace(/\b(mr|shri|sri|smt|s\/o|son of|pita|father|ji)\b/gi, " ")
          .split(/\s+/)
          .filter(Boolean);
      const compactServer = (val: string) =>
        normalizeServerTokens(val)
          .join("")
          .replace(/sh/g, "s")
          .replace(/ph/g, "f")
          .replace(/ee/g, "i")
          .replace(/oo/g, "u")
          .replace(/w/g, "v")
          .replace(/(.)\1+/g, "$1");
      const levenshtein = (a: string, b: string): number => {
        const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
        for (let i = 1; i <= a.length; i++) {
          let prev = dp[0];
          dp[0] = i;
          for (let j = 1; j <= b.length; j++) {
            const tmp = dp[j];
            dp[j] = Math.min(
              dp[j] + 1,
              dp[j - 1] + 1,
              prev + (a[i - 1] === b[j - 1] ? 0 : 1)
            );
            prev = tmp;
          }
        }
        return dp[b.length];
      };
      const serverNamesMatch = (spoken: string, stored: string): boolean => {
        const a = compactServer(spoken);
        const b = compactServer(stored);
        if (!a || !b) return false;
        if (a === b) return true;
        if (a[0] === b[0] && Math.min(a.length, b.length) >= 4) {
          const maxD = Math.min(a.length, b.length) >= 8 ? 2 : 1;
          if (levenshtein(a, b) <= maxD) return true;
        }
        const tA = normalizeServerTokens(spoken).map(compactServer);
        const tB = normalizeServerTokens(stored).map(compactServer);
        if (tA.length !== tB.length || tA.length === 0) return false;
        return tA.every((ta, idx) => {
          const tb = tB[idx];
          if (ta === tb) return true;
          return (
            ta[0] === tb[0] &&
            Math.min(ta.length, tb.length) >= 4 &&
            levenshtein(ta, tb) <= 1
          );
        });
      };

      const indicDigits = "०१२३४५६७८९";
      const asciiTranscript = finalTranscript.replace(/[०-९]/g, (ch) =>
        String(indicDigits.indexOf(ch))
      );
      const idLookup = new Map<string, (typeof customers)[number]>();
      const numSuffixLookup = new Map<string, (typeof customers)[number]>();
      for (const c of customers) {
        idLookup.set(c.uniqueId.trim().toUpperCase(), c);
        const m = c.uniqueId.match(/(\d+)$/);
        if (m) numSuffixLookup.set(m[1], c);
      }

      let idMatchedCustomer: (typeof customers)[number] | undefined;
      const aiUid = String(parsed.customerUniqueId || "").trim().toUpperCase();
      if (aiUid) {
        const numOnly = aiUid.match(/(\d+)$/)?.[1];
        if (numOnly && new RegExp(`\\b(?:cust[\\s\\-_#]*)?${numOnly}\\b`, "i").test(asciiTranscript)) {
          idMatchedCustomer =
            idLookup.get(aiUid) || numSuffixLookup.get(numOnly);
        }
      }
      if (!idMatchedCustomer) {
        const explicitMatch =
          asciiTranscript.match(/\bcust[\s\-_#]*(\d{3,6})\b/i) ||
          asciiTranscript.match(
            /(?:\b(?:id|customer|khata|account|no|number)\b[\s:#\-]*|#)(\d{3,6})\b/i
          ) ||
          asciiTranscript.match(
            /^\s*(\d{3,6})\s+(?:ke|ki|ka|ko|ne|me|mein|par|pr|के|की|का|को|में)\b/i
          );
        if (explicitMatch) {
          idMatchedCustomer = numSuffixLookup.get(explicitMatch[1]);
        } else {
          const nums = Array.from(asciiTranscript.matchAll(/\b(\d{3,6})\b/g));
          if (nums.length >= 2) {
            for (const nm of nums) {
              const found = numSuffixLookup.get(nm[1]);
              if (found) {
                idMatchedCustomer = found;
                break;
              }
            }
          }
        }
      }

      let finalAmount = Math.max(0, Number(parsed.amount) || 0);
      let finalName = String(parsed.customerName || "").trim();
      let finalFather = String(parsed.fatherName || "").trim();
      let finalUniqueId = "";
      let finalMatchedIds: string[] = [];
      let finalMatchStatus: "EXACT" | "AMBIGUOUS" | "NEW_CUSTOMER" = "NEW_CUSTOMER";
      let finalMatchedBy: "ID" | "NAME_FATHER" | "NAME_ONLY" | "NONE" = "NONE";
      let finalConfidence: "HIGH" | "MEDIUM" | "LOW" =
        parsed.confidence === "HIGH" || parsed.confidence === "MEDIUM"
          ? parsed.confidence
          : "LOW";

      if (idMatchedCustomer) {
        finalMatchedIds = [idMatchedCustomer.id];
        finalMatchStatus = "EXACT";
        finalMatchedBy = "ID";
        finalUniqueId = idMatchedCustomer.uniqueId;
        finalName = idMatchedCustomer.name;
        finalFather = idMatchedCustomer.fatherName;
        // Ensure customer ID digits weren't mistakenly put into amount
        const idNum = Number(idMatchedCustomer.uniqueId.match(/(\d+)$/)?.[1] || -1);
        if (finalAmount === idNum) {
          const stripped = asciiTranscript.replace(
            new RegExp(`\\b(?:cust[\\s\\-_#]*)?${idNum}\\b`, "ig"),
            " "
          );
          const nextNum = stripped.match(/(\d+(?:\.\d+)?)/);
          finalAmount = nextNum ? Number(nextNum[1]) : 0;
        }
        finalConfidence = finalAmount > 0 ? "HIGH" : "MEDIUM";
      } else if (finalName) {
        const hasFather = finalFather.length > 0 && finalFather !== "—";
        if (hasFather) {
          const strictHits = customers.filter(
            (c) =>
              serverNamesMatch(finalName, c.name) &&
              serverNamesMatch(finalFather, c.fatherName)
          );
          if (strictHits.length === 1) {
            finalMatchedIds = [strictHits[0].id];
            finalMatchStatus = "EXACT";
            finalMatchedBy = "NAME_FATHER";
            finalUniqueId = strictHits[0].uniqueId;
            finalName = strictHits[0].name;
            finalFather = strictHits[0].fatherName;
            finalConfidence = finalAmount > 0 ? "HIGH" : "MEDIUM";
          } else if (strictHits.length > 1) {
            finalMatchedIds = strictHits.map((c) => c.id);
            finalMatchStatus = "AMBIGUOUS";
            finalMatchedBy = "NAME_FATHER";
            finalConfidence = "MEDIUM";
          } else {
            // Different father's name -> NEVER match existing customer!
            finalMatchedIds = [];
            finalMatchStatus = "NEW_CUSTOMER";
            finalMatchedBy = "NONE";
          }
        } else {
          const nameOnlyHits = customers.filter((c) =>
            serverNamesMatch(finalName, c.name)
          );
          if (nameOnlyHits.length === 1) {
            finalMatchedIds = [nameOnlyHits[0].id];
            finalMatchStatus = "EXACT";
            finalMatchedBy = "NAME_ONLY";
            finalConfidence = "MEDIUM";
          } else if (nameOnlyHits.length > 1) {
            finalMatchedIds = nameOnlyHits.map((c) => c.id);
            finalMatchStatus = "AMBIGUOUS";
            finalMatchedBy = "NAME_ONLY";
            finalConfidence = "MEDIUM";
          }
        }
      }

      res.json({
        ok: true,
        parsed: {
          transcript: finalTranscript,
          customerName: finalName,
          fatherName: finalFather,
          customerUniqueId: finalUniqueId,
          type: parsed.type === "JAMA" ? "JAMA" : "UDHAAR",
          amount: finalAmount,
          narration: String(parsed.narration || "").trim(),
          matchedCustomerIds: finalMatchedIds,
          matchStatus: finalMatchStatus,
          matchedBy: finalMatchedBy,
          confidence: finalConfidence,
        },
      });
    } catch (err: unknown) {
      const message = formatGeminiError(err);
      console.error("Voice parse error:", message);
      res.status(500).json({
        error: `Voice samajhne mein dikkat aayi: ${message}`,
      });
    }
  });

  function getWhatsAppGatewayStatus(customWebhookUrl?: string): {
    configured: boolean;
    provider: "meta_cloud" | "twilio_whatsapp" | "webhook" | "twilio_sms" | "fast2sms" | null;
    whatsappConfigured: boolean;
    whatsappProvider: "meta_cloud" | "twilio_whatsapp" | "webhook" | null;
    smsConfigured: boolean;
    smsProvider: "twilio_sms" | "fast2sms" | null;
  } {
    const store = ensureStore();
    let whatsappProvider: "meta_cloud" | "twilio_whatsapp" | "webhook" | null = null;
    const hook = (
      customWebhookUrl ||
      store.globalWhatsappWebhookUrl ||
      process.env.WHATSAPP_WEBHOOK_URL ||
      ""
    ).trim();
    if (/^https?:\/\//i.test(hook)) {
      whatsappProvider = "webhook";
    } else if (
      process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim() &&
      process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
    ) {
      whatsappProvider = "meta_cloud";
    } else if (
      process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_WHATSAPP_FROM?.trim()
    ) {
      whatsappProvider = "twilio_whatsapp";
    }

    let smsProvider: "twilio_sms" | "fast2sms" | null = null;
    if (
      process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_FROM_NUMBER?.trim()
    ) {
      smsProvider = "twilio_sms";
    } else {
      const f2s = process.env.FAST2SMS_API_KEY?.trim();
      if (f2s && !/^wk_(live|test)_/i.test(f2s)) {
        smsProvider = "fast2sms";
      }
    }

    const whatsappConfigured = whatsappProvider !== null;
    const smsConfigured = smsProvider !== null;
    return {
      configured: whatsappConfigured || smsConfigured,
      provider: whatsappProvider || smsProvider,
      whatsappConfigured,
      whatsappProvider,
      smsConfigured,
      smsProvider,
    };
  }

  async function sendTransactionalSms(
    cleanMobile: string,
    messageText: string
  ): Promise<{ sent: boolean; provider?: "twilio_sms" | "fast2sms"; error?: string }> {
    const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
    const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    const twilioFrom = process.env.TWILIO_FROM_NUMBER?.trim();
    if (twilioSid && twilioToken && twilioFrom) {
      try {
        const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString("base64");
        const body = new URLSearchParams({
          To: `+91${cleanMobile}`,
          From: twilioFrom,
          Body: messageText,
        });
        const twRes = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
          {
            method: "POST",
            headers: {
              Authorization: `Basic ${auth}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: body.toString(),
            signal: AbortSignal.timeout(8000),
          }
        );
        if (twRes.ok) {
          return { sent: true, provider: "twilio_sms" };
        }
        const twErr = (await twRes.json().catch(() => ({}))) as { message?: string };
        return {
          sent: false,
          provider: "twilio_sms",
          error: twErr.message || `Twilio SMS error (${twRes.status})`,
        };
      } catch (err: unknown) {
        return {
          sent: false,
          provider: "twilio_sms",
          error: err instanceof Error ? err.message : "Twilio SMS network error",
        };
      }
    }

    const fast2SmsKey = process.env.FAST2SMS_API_KEY?.trim();
    if (fast2SmsKey && !/^wk_(live|test)_/i.test(fast2SmsKey)) {
      try {
        const compactSms = messageText.replace(/\*/g, "").replace(/\s+/g, " ").trim();
        const hasUnicode = /[^\x20-\x7E]/.test(compactSms);
        const resp = await fetch("https://www.fast2sms.com/dev/bulkV2", {
          method: "POST",
          headers: {
            authorization: fast2SmsKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            route: "q",
            message: compactSms.slice(0, 450),
            language: hasUnicode ? "unicode" : "english",
            flash: 0,
            numbers: cleanMobile,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          return?: boolean;
          message?: string | string[];
        };
        if (resp.ok && data.return !== false) {
          return { sent: true, provider: "fast2sms" };
        }
        const msg = Array.isArray(data.message)
          ? data.message.join(", ")
          : data.message || `Fast2SMS error (${resp.status})`;
        return { sent: false, provider: "fast2sms", error: msg };
      } catch (err: unknown) {
        return {
          sent: false,
          provider: "fast2sms",
          error: err instanceof Error ? err.message : "Fast2SMS network error",
        };
      }
    }

    return { sent: false };
  }

  async function dispatchAutoMessage(params: {
    cleanMobile: string;
    cleanMessage: string;
    webhookUrl?: string;
    cleanSender?: string;
    shopName?: string;
    channelMode?: "whatsapp_then_sms" | "sms_only" | "whatsapp_only";
  }) {
    const { cleanMobile, cleanMessage, webhookUrl, cleanSender = "", shopName = "" } = params;
    const effectiveMode =
      params.channelMode === "sms_only" || params.channelMode === "whatsapp_only"
        ? params.channelMode
        : "whatsapp_then_sms";
    const waUrl = `https://wa.me/91${cleanMobile}?text=${encodeURIComponent(cleanMessage)}`;
    const senderFooter =
      cleanSender && !cleanMessage.includes(cleanSender)
        ? `\nShop Mob: +91 ${cleanSender}`
        : "";
    const messageWithShopMob = `${cleanMessage}${senderFooter}`;
    const smsPlainText = messageWithShopMob.replace(/\*/g, "").trim();
    const smsUrl = `sms:+91${cleanMobile}?body=${encodeURIComponent(smsPlainText)}`;
    let failureReason: string | undefined;

    if (effectiveMode !== "sms_only") {
      // 1. Per-shop or Owner Global WhatsApp Webhook Bridge
      const store = ensureStore();
      const effectiveWebhook = (
        webhookUrl ||
        store.globalWhatsappWebhookUrl ||
        process.env.WHATSAPP_WEBHOOK_URL ||
        ""
      ).trim();
      if (/^https?:\/\//i.test(effectiveWebhook)) {
        const waBodyText = webhookUrl?.trim() ? cleanMessage : messageWithShopMob;
        try {
          const parsedHook = new URL(effectiveWebhook);
          const hostLower = parsedHook.hostname.toLowerCase();
          let payloadBody: Record<string, unknown>;

          if (hostLower.includes("ultramsg.com")) {
            const hookToken = parsedHook.searchParams.get("token") || "";
            payloadBody = {
              ...(hookToken ? { token: hookToken } : {}),
              to: `+91${cleanMobile}`,
              body: waBodyText,
            };
          } else if (hostLower.includes("green-api.com")) {
            payloadBody = {
              chatId: `91${cleanMobile}@c.us`,
              message: waBodyText,
            };
          } else {
            payloadBody = {
              to: cleanMobile,
              phoneWithCountryCode: `91${cleanMobile}`,
              from: cleanSender,
              shopName: String(shopName || "").trim(),
              message: waBodyText,
              body: waBodyText,
              text: waBodyText,
              channel: "whatsapp",
              sentAt: new Date().toISOString(),
            };
          }

          const hookRes = await fetch(effectiveWebhook, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payloadBody),
            signal: AbortSignal.timeout(8000),
          });
          const hookJson = (await hookRes.json().catch(() => null)) as {
            error?: string | { message?: string };
            sent?: string | boolean;
            message?: string;
          } | null;
          const hookHasError =
            Boolean(hookJson?.error) || hookJson?.sent === "false" || hookJson?.sent === false;
          if (hookRes.ok && !hookHasError) {
            return {
              ok: true,
              mode: "webhook" as const,
              channel: "whatsapp" as const,
              autoSent: true,
              provider: "webhook",
              status: hookRes.status,
              waUrl,
              smsUrl,
            };
          }
          const errDetail =
            typeof hookJson?.error === "string"
              ? hookJson.error
              : hookJson?.error?.message || hookJson?.message;
          failureReason = errDetail || `Webhook returned status ${hookRes.status}`;
        } catch (err: unknown) {
          failureReason = err instanceof Error ? err.message : "Webhook delivery failed";
        }
      }

      // 2. Meta WhatsApp Business Cloud API
      const waToken = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim();
      const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
      if (waToken && waPhoneId) {
        try {
          const metaRes = await fetch(
            `https://graph.facebook.com/v21.0/${waPhoneId}/messages`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${waToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                messaging_product: "whatsapp",
                recipient_type: "individual",
                to: `91${cleanMobile}`,
                type: "text",
                text: { preview_url: false, body: messageWithShopMob },
              }),
              signal: AbortSignal.timeout(8000),
            }
          );
          if (metaRes.ok) {
            return {
              ok: true,
              mode: "api" as const,
              channel: "whatsapp" as const,
              autoSent: true,
              provider: "meta_cloud",
              waUrl,
              smsUrl,
            };
          }
          const errBody = (await metaRes.json().catch(() => ({}))) as {
            error?: { message?: string };
          };
          failureReason = errBody.error?.message || `Meta WhatsApp API error (${metaRes.status})`;
        } catch (err: unknown) {
          failureReason = err instanceof Error ? err.message : "Meta WhatsApp API network error";
        }
      }

      // 3. Twilio WhatsApp
      const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
      const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim();
      const twilioWaFrom = process.env.TWILIO_WHATSAPP_FROM?.trim();
      if (twilioSid && twilioToken && twilioWaFrom) {
        try {
          const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString("base64");
          const fromNormalized = twilioWaFrom.startsWith("whatsapp:")
            ? twilioWaFrom
            : `whatsapp:${twilioWaFrom}`;
          const body = new URLSearchParams({
            To: `whatsapp:+91${cleanMobile}`,
            From: fromNormalized,
            Body: messageWithShopMob,
          });
          const twRes = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
            {
              method: "POST",
              headers: {
                Authorization: `Basic ${auth}`,
                "Content-Type": "application/x-www-form-urlencoded",
              },
              body: body.toString(),
              signal: AbortSignal.timeout(8000),
            }
          );
          if (twRes.ok) {
            return {
              ok: true,
              mode: "api" as const,
              channel: "whatsapp" as const,
              autoSent: true,
              provider: "twilio_whatsapp",
              waUrl,
              smsUrl,
            };
          }
          const twErr = (await twRes.json().catch(() => ({}))) as { message?: string };
          failureReason = twErr.message || `Twilio WhatsApp error (${twRes.status})`;
        } catch (err: unknown) {
          failureReason = err instanceof Error ? err.message : "Twilio WhatsApp network error";
        }
      }
    }

    // 4. Automatic Text SMS Fallback / Default SMS Dispatch
    if (effectiveMode !== "whatsapp_only") {
      const smsRes = await sendTransactionalSms(cleanMobile, messageWithShopMob);
      if (smsRes.sent) {
        return {
          ok: true,
          mode: "sms" as const,
          channel: "sms" as const,
          autoSent: true,
          provider: smsRes.provider,
          waUrl,
          smsUrl,
        };
      }
      if (smsRes.error) {
        failureReason = smsRes.error;
      }
    }

    return {
      ok: true,
      mode: "link" as const,
      autoSent: false,
      warning: failureReason,
      waUrl,
      smsUrl,
    };
  }

  app.get("/api/whatsapp/status", (_req, res) => {
    const status = getWhatsAppGatewayStatus();
    res.json({ ok: true, ...status });
  });

  // Automatic WhatsApp + Text SMS Dispatch
  app.post("/api/whatsapp/send", async (req, res) => {
    const { mobile, message, webhookUrl, senderNumber, shopName, channelMode } = req.body as {
      mobile?: string;
      message?: string;
      webhookUrl?: string;
      senderNumber?: string;
      shopName?: string;
      channelMode?: "whatsapp_then_sms" | "sms_only" | "whatsapp_only";
    };

    const cleanMobile = normalizeMobile(mobile || "");
    const cleanSender = normalizeMobile(senderNumber || "");
    const cleanMessage = String(message || "").trim();

    if (cleanMobile.length !== 10 || !cleanMessage) {
      res.status(400).json({ error: "Valid 10-digit customer mobile and message are required." });
      return;
    }

    const result = await dispatchAutoMessage({
      cleanMobile,
      cleanMessage,
      webhookUrl,
      cleanSender,
      shopName,
      channelMode,
    });
    res.json(result);
  });

  function getOwnerBankDetails() {
    return {
      accountHolder: process.env.OWNER_BANK_HOLDER?.trim() || "Kuldeep Singh",
      accountNumber: process.env.OWNER_BANK_ACCOUNT?.trim() || "365810001978",
      ifscCode: process.env.OWNER_BANK_IFSC?.trim() || "BARB0SWAROO",
      bankName: process.env.OWNER_BANK_NAME?.trim() || "Bank of Baroda",
    };
  }

  // Subscription Config & Plans
  app.get("/api/subscription/config", (_req, res) => {
    const rzpKeyId = process.env.RAZORPAY_KEY_ID?.trim() || "";
    const rzpSecret = process.env.RAZORPAY_KEY_SECRET?.trim() || "";
    const ownerUpiId = process.env.OWNER_UPI_ID?.trim() || "";
    const ownerUpiName = process.env.OWNER_UPI_NAME?.trim() || "Kuldeep Singh";
    const staticQrUrl = getStaticOwnerQrUrl();
    const defaultPlan = SUBSCRIPTION_PLANS["2m"];

    res.json({
      ok: true,
      freeEntryLimit: FREE_ENTRY_LIMIT,
      planPriceInr: defaultPlan.amountInr,
      planDays: defaultPlan.days,
      plans: Object.values(SUBSCRIPTION_PLANS),
      razorpayEnabled: Boolean(rzpKeyId && rzpSecret),
      razorpayKeyId: rzpKeyId || null,
      ownerUpiConfigured: Boolean(ownerUpiId),
      ownerUpiName,
      staticQrUrl,
      bankDetails: getOwnerBankDetails(),
    });
  });

  app.get("/api/subscription/status/:mobile", async (req, res) => {
    const mobile = normalizeMobile(req.params.mobile);
    await hydrateShopFromKv(mobile);
    const store = ensureStore();
    const existing = store.shops[mobile];
    if (!existing) {
      res.status(404).json({ error: "Shop account not found." });
      return;
    }
    const refreshed = refreshShopSubscription(existing);
    if (
      refreshed.shop.subscription?.status !== existing.shop.subscription?.status ||
      refreshed.shop.totalEntriesCreated !== existing.shop.totalEntriesCreated
    ) {
      store.shops[mobile] = refreshed;
      saveStore(store, mobile);
    }

    const totalEntriesCreated = refreshed.shop.totalEntriesCreated ?? 0;
    const subscriptionActive = isSubscriptionActive(refreshed.shop.subscription);
    res.json({
      ok: true,
      totalEntriesCreated,
      freeEntryLimit: FREE_ENTRY_LIMIT,
      freeEntriesRemaining: Math.max(0, FREE_ENTRY_LIMIT - totalEntriesCreated),
      subscriptionActive,
      subscription: refreshed.shop.subscription || null,
      data: refreshed,
    });
  });

  function ensureShopInStoreForBilling(
    store: StoreShape,
    mobile: string,
    bodyShopProfile?: Partial<ShopDataRecord["shop"]>
  ): ShopDataRecord | null {
    const found = store.shops[mobile];
    if (found) return found;
    if (IS_VERCEL && bodyShopProfile && normalizeMobile(bodyShopProfile.mobile || "") === mobile) {
      const nowIso = new Date().toISOString();
      const restored: ShopDataRecord = {
        shop: {
          id: bodyShopProfile.id || `shop-${Date.now()}`,
          shopkeeperName: String(bodyShopProfile.shopkeeperName || "Shopkeeper"),
          shopName: String(bodyShopProfile.shopName || "BahiVoice Shop"),
          shopAddress: String(bodyShopProfile.shopAddress || ""),
          mobile,
          language: String(bodyShopProfile.language || "en"),
          totalEntriesCreated: Number(bodyShopProfile.totalEntriesCreated || 0),
          subscription: bodyShopProfile.subscription,
          createdAt: bodyShopProfile.createdAt || nowIso,
          lastSyncedAt: nowIso,
        },
        customers: [],
        transactions: [],
        recycleBin: [],
        templates: { ...DEFAULT_TEMPLATES },
        whatsappSettings: {
          senderNumber: mobile,
          autoSendOnEntry: true,
          webhookUrl: "",
          deliveryChannel: "whatsapp_then_sms",
        },
      };
      store.shops[mobile] = restored;
      saveStore(store);
      return restored;
    }
    return null;
  }

  app.post("/api/subscription/create-order", async (req, res) => {
    const mobile = normalizeMobile(req.body?.mobile);
    if (mobile.length !== 10) {
      res.status(400).json({ error: "Valid 10-digit shop mobile number is required." });
      return;
    }

    await hydrateShopFromKv(mobile);
    const plan = resolveSubscriptionPlan(req.body?.planId, req.body?.amountInr);
    const store = ensureStore();
    const existing = ensureShopInStoreForBilling(store, mobile, req.body?.shopProfile);
    if (!existing) {
      res.status(404).json({ error: "Shop account not found." });
      return;
    }

    const rzpKeyId = process.env.RAZORPAY_KEY_ID?.trim() || "";
    const rzpSecret = process.env.RAZORPAY_KEY_SECRET?.trim() || "";
    const ownerUpiId = process.env.OWNER_UPI_ID?.trim() || "";
    const ownerUpiName = process.env.OWNER_UPI_NAME?.trim() || "BahiVoice Khata";
    const staticQrUrl = getStaticOwnerQrUrl();

    const txRef = `BVK${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

    if (!store.pendingPayments) store.pendingPayments = {};

    let upiPayload: {
      txRef: string;
      qrDataUrl: string | null;
      staticQrUrl: string | null;
      upiLinks: {
        gpay: string;
        phonepe: string;
        paytm: string;
        generic: string;
      } | null;
    } = {
      txRef,
      qrDataUrl: null,
      staticQrUrl,
      upiLinks: null,
    };

    if (ownerUpiId) {
      const params = new URLSearchParams({
        pa: ownerUpiId,
        pn: ownerUpiName,
        am: plan.amountInr.toFixed(2),
        cu: "INR",
        tr: txRef,
        tn: `BahiVoice ${plan.label} Plan`,
      });
      const qs = params.toString();
      const genericUri = `upi://pay?${qs}`;
      const qrDataUrl = staticQrUrl
        ? null
        : await QRCode.toDataURL(genericUri, { width: 320, margin: 2 }).catch(() => null);

      upiPayload = {
        txRef,
        qrDataUrl,
        staticQrUrl,
        upiLinks: {
          gpay: `tez://upi/pay?${qs}`,
          phonepe: `phonepe://pay?${qs}`,
          paytm: `paytmmp://pay?${qs}`,
          generic: genericUri,
        },
      };
    }

    if (rzpKeyId && rzpSecret) {
      try {
        const auth = Buffer.from(`${rzpKeyId}:${rzpSecret}`).toString("base64");
        const orderRes = await fetch("https://api.razorpay.com/v1/orders", {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            amount: plan.amountPaise,
            currency: "INR",
            receipt: txRef,
            notes: {
              mobile,
              planId: plan.id,
              plan: `${plan.id.toUpperCase()}_${plan.amountInr}`,
            },
          }),
          signal: AbortSignal.timeout(8000),
        });
        const orderJson = (await orderRes.json().catch(() => ({}))) as {
          id?: string;
          error?: { description?: string };
        };
        if (orderRes.ok && orderJson.id) {
          store.pendingPayments[orderJson.id] = {
            mobile,
            planId: plan.id,
            amountInr: plan.amountInr,
            planDays: plan.days,
            mode: "razorpay",
            orderId: orderJson.id,
            txRef,
            createdAt: new Date().toISOString(),
          };
          saveStore(store);
          res.json({
            ok: true,
            mode: "razorpay",
            keyId: rzpKeyId,
            orderId: orderJson.id,
            planId: plan.id,
            planName: plan.title,
            amountPaise: plan.amountPaise,
            amountInr: plan.amountInr,
            planDays: plan.days,
            shopName: existing.shop.shopName,
            ...upiPayload,
          });
          return;
        }
        console.warn("Razorpay order creation error:", orderJson.error?.description);
      } catch (err) {
        console.warn("Razorpay order creation failed:", err);
      }
    }

    store.pendingPayments[txRef] = {
      mobile,
      planId: plan.id,
      amountInr: plan.amountInr,
      planDays: plan.days,
      mode: "upi",
      txRef,
      createdAt: new Date().toISOString(),
    };
    saveStore(store);

    res.json({
      ok: true,
      mode: "upi",
      planId: plan.id,
      planName: plan.title,
      amountPaise: plan.amountPaise,
      amountInr: plan.amountInr,
      planDays: plan.days,
      shopName: existing.shop.shopName,
      ...upiPayload,
    });
  });

  app.post("/api/subscription/verify-razorpay", async (req, res) => {
    const mobile = normalizeMobile(req.body?.mobile);
    const orderId = String(req.body?.razorpay_order_id || "").trim();
    const paymentId = String(req.body?.razorpay_payment_id || "").trim();
    const signature = String(req.body?.razorpay_signature || "").trim();

    if (mobile.length !== 10 || !orderId || !paymentId || !signature) {
      res.status(400).json({ error: "Missing required payment verification parameters." });
      return;
    }

    const rzpKeyId = process.env.RAZORPAY_KEY_ID?.trim() || "";
    const rzpSecret = process.env.RAZORPAY_KEY_SECRET?.trim() || "";
    if (!rzpKeyId || !rzpSecret) {
      res.status(503).json({
        error: "Razorpay gateway credentials are not configured on server.",
      });
      return;
    }

    const store = ensureStore();
    const pending = store.pendingPayments?.[orderId];
    if (!pending || pending.mobile !== mobile) {
      res.status(400).json({ error: "Payment order does not match this shop account." });
      return;
    }

    const plan = resolveSubscriptionPlan(pending.planId, pending.amountInr);
    const expectedSig = crypto
      .createHmac("sha256", rzpSecret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    if (!safeTimingEqualHex(expectedSig, signature.toLowerCase())) {
      res.status(401).json({ error: "Payment signature verification failed." });
      return;
    }

    try {
      const auth = Buffer.from(`${rzpKeyId}:${rzpSecret}`).toString("base64");
      const payRes = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
        {
          headers: { Authorization: `Basic ${auth}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      const payJson = (await payRes.json().catch(() => ({}))) as {
        status?: string;
        amount?: number;
        currency?: string;
        order_id?: string;
      };
      if (
        !payRes.ok ||
        payJson.order_id !== orderId ||
        payJson.amount !== plan.amountPaise ||
        payJson.currency !== "INR" ||
        (payJson.status !== "captured" && payJson.status !== "authorized")
      ) {
        res.status(400).json({
          error: `Payment is not completed or amount does not match ₹${plan.amountInr}.`,
        });
        return;
      }
    } catch {
      res.status(502).json({
        error: "Could not verify payment with Razorpay API. Please retry.",
      });
      return;
    }

    await hydrateShopFromKv(mobile);
    const existing = store.shops[mobile];
    if (!existing) {
      res.status(404).json({ error: "Shop account not found." });
      return;
    }

    const updated = activateSubscriptionPlan(refreshShopSubscription(existing), {
      planId: plan.id,
      orderId,
      paymentId,
      verifiedBy: "razorpay",
    });
    store.shops[mobile] = updated;
    if (store.pendingPayments) {
      delete store.pendingPayments[orderId];
    }
    await persistStoreAsync(store, mobile);

    res.json({ ok: true, verified: true, data: updated });
  });

  app.post("/api/subscription/webhook", (req, res) => {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || "";
    const sigHeader = String(req.headers["x-razorpay-signature"] || "").trim();
    const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody;

    if (!webhookSecret || !sigHeader || !rawBody) {
      res.status(400).json({ error: "Invalid webhook signature or configuration." });
      return;
    }

    const expected = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");
    if (!safeTimingEqualHex(expected, sigHeader.toLowerCase())) {
      res.status(401).json({ error: "Webhook signature mismatch." });
      return;
    }

    const event = req.body as {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            currency?: string;
            status?: string;
            notes?: { mobile?: string; planId?: string };
          };
        };
      };
    };

    if (event.event === "payment.captured" || event.event === "order.paid") {
      const entity = event.payload?.payment?.entity;
      if (entity && entity.currency === "INR" && typeof entity.amount === "number") {
        const store = ensureStore();
        const orderId = entity.order_id || "";
        const pending = store.pendingPayments?.[orderId];
        const mobile = normalizeMobile(
          entity.notes?.mobile || pending?.mobile || ""
        );
        const amountInr = Math.round(entity.amount / 100);
        const plan = resolveSubscriptionPlan(
          entity.notes?.planId || pending?.planId,
          amountInr
        );
        if (mobile && store.shops[mobile] && entity.amount === plan.amountPaise) {
          store.shops[mobile] = activateSubscriptionPlan(
            refreshShopSubscription(store.shops[mobile]),
            {
              planId: plan.id,
              orderId,
              paymentId: entity.id,
              verifiedBy: "webhook",
            }
          );
          if (orderId && store.pendingPayments) {
            delete store.pendingPayments[orderId];
          }
          saveStore(store);
        }
      }
    }

    res.json({ ok: true });
  });

  // Automated UPI / Bank SMS Notification Webhook (for MacroDroid / Tasker / Payment Alerts)
  app.post("/api/subscription/upi-webhook", (req, res) => {
    const secret =
      process.env.UPI_WEBHOOK_SECRET?.trim() ||
      process.env.OWNER_ADMIN_PASSCODE?.trim() ||
      "";
    const provided = String(
      req.headers["x-webhook-secret"] || req.body?.secret || ""
    ).trim();

    if (!secret || !provided || !safeTimingEqualHex(provided, secret)) {
      res.status(401).json({ error: "Invalid UPI webhook secret." });
      return;
    }

    const utr = String(req.body?.utr || "").trim().toUpperCase();
    const mobileArg = normalizeMobile(req.body?.mobile || "");
    const amountInr = Number(req.body?.amountInr || req.body?.amount || 0);

    const store = ensureStore();
    let targetMobile = mobileArg && store.shops[mobileArg] ? mobileArg : "";

    if (!targetMobile && utr) {
      const matched = Object.values(store.shops).find(
        (s) =>
          s.shop.subscription?.status === "PENDING_VERIFICATION" &&
          s.shop.subscription?.pendingUtr === utr
      );
      if (matched) targetMobile = matched.shop.mobile;
    }

    if (!targetMobile && amountInr > 0) {
      const candidates = Object.values(store.shops).filter(
        (s) =>
          s.shop.subscription?.status === "PENDING_VERIFICATION" &&
          s.shop.subscription?.amountInr === amountInr
      );
      if (candidates.length === 1) {
        targetMobile = candidates[0].shop.mobile;
      }
    }

    if (!targetMobile || !store.shops[targetMobile]) {
      res.status(404).json({ error: "No matching pending subscription found." });
      return;
    }

    const existing = refreshShopSubscription(store.shops[targetMobile]);
    const plan = resolveSubscriptionPlan(
      existing.shop.subscription?.pendingPlanId,
      amountInr || existing.shop.subscription?.amountInr
    );
    const updated = activateSubscriptionPlan(existing, {
      planId: plan.id,
      paymentId: utr || existing.shop.subscription?.pendingUtr || `UPI_${Date.now()}`,
      verifiedBy: "upi_webhook",
    });
    store.shops[targetMobile] = updated;
    saveStore(store);

    res.json({ ok: true, verified: true, mobile: targetMobile, data: updated });
  });

  app.post("/api/subscription/submit-utr", async (req, res) => {
    const mobile = normalizeMobile(req.body?.mobile);
    const utr = String(req.body?.utr || "").trim().toUpperCase();
    const txRef = String(req.body?.txRef || "").trim();
    const plan = resolveSubscriptionPlan(req.body?.planId, req.body?.amountInr);

    if (mobile.length !== 10 || !/^[A-Z0-9]{10,24}$/.test(utr)) {
      res.status(400).json({
        error: "Please enter a valid 12-digit UPI UTR / Reference number.",
      });
      return;
    }

    await hydrateShopFromKv(mobile);
    const store = ensureStore();
    const existing = ensureShopInStoreForBilling(store, mobile, req.body?.shopProfile);
    if (!existing) {
      res.status(404).json({ error: "Shop account not found." });
      return;
    }

    const refreshed = refreshShopSubscription(existing);
    if (isSubscriptionActive(refreshed.shop.subscription)) {
      res.json({ ok: true, alreadyActive: true, data: refreshed });
      return;
    }

    const updated: ShopDataRecord = {
      ...refreshed,
      shop: {
        ...refreshed.shop,
        lastSyncedAt: new Date().toISOString(),
        subscription: {
          planId: plan.id,
          planName: plan.title,
          amountInr: plan.amountInr,
          planDays: plan.days,
          status: "PENDING_VERIFICATION",
          pendingUtr: utr,
          pendingTxRef: txRef || undefined,
          pendingPlanId: plan.id,
        },
      },
    };
    store.shops[mobile] = updated;
    await persistStoreAsync(store, mobile);

    res.json({
      ok: true,
      status: "PENDING_VERIFICATION",
      data: updated,
    });
  });

  app.post("/api/subscription/owner-verify-utr", (req, res) => {
    const mobile = normalizeMobile(req.body?.mobile);
    const passcode = String(req.body?.passcode || "");
    const configuredPasscode = process.env.OWNER_ADMIN_PASSCODE?.trim() || "";

    if (!configuredPasscode) {
      res.status(503).json({
        error: "OWNER_ADMIN_PASSCODE secret is not configured on the server.",
      });
      return;
    }
    if (!safeTimingEqualHex(passcode, configuredPasscode)) {
      res.status(401).json({ error: "Invalid owner verification passcode." });
      return;
    }
    if (mobile.length !== 10) {
      res.status(400).json({ error: "Valid shop mobile number is required." });
      return;
    }

    const store = ensureStore();
    const existing = store.shops[mobile];
    if (!existing) {
      res.status(404).json({ error: "Shop account not found." });
      return;
    }

    const refreshed = refreshShopSubscription(existing);
    const utr = refreshed.shop.subscription?.pendingUtr;
    const plan = resolveSubscriptionPlan(
      req.body?.planId || refreshed.shop.subscription?.pendingPlanId,
      req.body?.amountInr || refreshed.shop.subscription?.amountInr
    );
    const updated = activateSubscriptionPlan(refreshed, {
      planId: plan.id,
      paymentId: utr || `UTR_${Date.now()}`,
      verifiedBy: "owner",
    });
    store.shops[mobile] = updated;
    saveStore(store);

    res.json({ ok: true, verified: true, data: updated });
  });

  // ============================================================================
  // Owner Admin Auth & Admin-Only GitHub Upload (stateless + local compatible)
  // ============================================================================
  const revokedAdminJtis = new Set<string>();
  const ADMIN_SESSION_TTL_MS = 4 * 60 * 60 * 1000;
  const GITHUB_STATE_TTL_MS = 10 * 60 * 1000;
  const GITHUB_SESSION_TTL_MS = 2 * 60 * 60 * 1000;

  function hashAdminPasscode(passcode: string): string {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(passcode, salt, 64).toString("hex");
    return `${salt}:${derived}`;
  }

  function verifyAdminPasscodeHash(passcode: string, storedHash: string): boolean {
    const parts = storedHash.split(":");
    if (parts.length !== 2) return false;
    const [salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    try {
      const derivedHex = crypto.scryptSync(passcode, salt, 64).toString("hex");
      return safeTimingEqualHex(derivedHex, expectedHex);
    } catch {
      return false;
    }
  }

  function createAdminToken(): string {
    return signHmacToken({
      role: "owner_admin",
      jti: crypto.randomBytes(16).toString("hex"),
      exp: Date.now() + ADMIN_SESSION_TTL_MS,
    });
  }

  function getAdminSessionFromRequest(req: express.Request): {
    token: string;
    jti: string;
  } | null {
    const authHeader = String(req.headers.authorization || "");
    if (!authHeader.startsWith("Bearer ")) return null;
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    const verified = verifyHmacToken<{ role?: string; jti?: string }>(token);
    if (!verified || verified.role !== "owner_admin" || !verified.jti) return null;
    if (revokedAdminJtis.has(verified.jti)) return null;
    return { token, jti: verified.jti };
  }

  function requireAdmin(
    req: express.Request,
    res: express.Response
  ): { token: string; jti: string } | null {
    const adminSess = getAdminSessionFromRequest(req);
    if (!adminSess) {
      res.status(401).json({ error: "Owner Admin login required." });
      return null;
    }
    return adminSess;
  }

  app.get("/api/admin/auth-status", async (req, res) => {
    await hydrateGlobalMetaFromKv();
    const store = ensureStore();
    const configuredViaEnv = Boolean(process.env.OWNER_ADMIN_PASSCODE?.trim());
    const claimed = Boolean(store.ownerAdminHash);
    const authenticated = Boolean(getAdminSessionFromRequest(req));
    res.json({ ok: true, configuredViaEnv, claimed, authenticated });
  });

  app.post("/api/admin/claim", async (req, res) => {
    await hydrateGlobalMetaFromKv();
    const envPasscode = process.env.OWNER_ADMIN_PASSCODE?.trim() || "";
    const store = ensureStore();
    if (envPasscode || store.ownerAdminHash) {
      res.status(409).json({
        error: "Admin passcode already configured. Please sign in instead.",
      });
      return;
    }

    const passcode = String(req.body?.passcode || "").trim();
    if (passcode.length < 6 || passcode.length > 128) {
      res.status(400).json({
        error: "Please choose an admin passcode between 6 and 128 characters.",
      });
      return;
    }

    store.ownerAdminHash = hashAdminPasscode(passcode);
    await persistStoreAsync(store);
    await saveGlobalMetaToKv(store);

    const adminToken = createAdminToken();
    res.json({ ok: true, adminToken });
  });

  app.post("/api/admin/login", async (req, res) => {
    await hydrateGlobalMetaFromKv();
    const passcode = String(req.body?.passcode || "");
    const envPasscode = process.env.OWNER_ADMIN_PASSCODE?.trim() || "";
    const store = ensureStore();

    if (!envPasscode && !store.ownerAdminHash) {
      res.status(400).json({
        error: "Admin passcode has not been set up yet. Please complete first-run setup.",
      });
      return;
    }

    let valid = false;
    if (envPasscode) {
      const incomingDigest = crypto.createHash("sha256").update(passcode).digest("hex");
      const expectedDigest = crypto.createHash("sha256").update(envPasscode).digest("hex");
      valid = safeTimingEqualHex(incomingDigest, expectedDigest);
    } else if (store.ownerAdminHash) {
      valid = verifyAdminPasscodeHash(passcode, store.ownerAdminHash);
    }

    if (!valid) {
      res.status(401).json({ error: "Incorrect Owner Admin passcode." });
      return;
    }

    const adminToken = createAdminToken();
    res.json({ ok: true, adminToken });
  });

  app.post("/api/admin/logout", (req, res) => {
    const adminSess = getAdminSessionFromRequest(req);
    if (adminSess) {
      revokedAdminJtis.add(adminSess.jti);
    }
    res.json({ ok: true });
  });

  app.get("/api/admin/overview", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    await hydrateAllShopsFromKv();
    const store = ensureStore();
    const shops = Object.values(store.shops).map((record) => {
      const refreshed = refreshShopSubscription(record);
      return {
        id: refreshed.shop.id,
        shopName: refreshed.shop.shopName,
        shopkeeperName: refreshed.shop.shopkeeperName,
        mobile: refreshed.shop.mobile,
        shopAddress: refreshed.shop.shopAddress,
        customersCount: refreshed.customers.length,
        transactionsCount: refreshed.transactions.length,
        totalEntriesCreated: refreshed.shop.totalEntriesCreated ?? 0,
        subscription: refreshed.shop.subscription || {
          planName: "Free (100 Entries)",
          amountInr: 0,
          status: "FREE",
        },
        lastSyncedAt: refreshed.shop.lastSyncedAt,
      };
    });

    shops.sort((a, b) => {
      const aPending = a.subscription.status === "PENDING_VERIFICATION" ? 1 : 0;
      const bPending = b.subscription.status === "PENDING_VERIFICATION" ? 1 : 0;
      if (aPending !== bPending) return bPending - aPending;
      return b.totalEntriesCreated - a.totalEntriesCreated;
    });

    const stats = {
      totalShops: shops.length,
      totalCustomers: shops.reduce((sum, s) => sum + s.customersCount, 0),
      totalEntries: shops.reduce((sum, s) => sum + s.totalEntriesCreated, 0),
      activePlans: shops.filter(
        (s) =>
          s.subscription.status === "ACTIVE" &&
          s.subscription.expiresAt &&
          new Date(s.subscription.expiresAt).getTime() > Date.now()
      ).length,
      pendingUtrCount: shops.filter(
        (s) => s.subscription.status === "PENDING_VERIFICATION"
      ).length,
    };

    res.json({
      ok: true,
      stats,
      shops,
      messagingStatus: getWhatsAppGatewayStatus(),
      globalWhatsappWebhookUrl: store.globalWhatsappWebhookUrl || "",
      storageStatus: getStorageStatus(),
    });
  });

  app.post("/api/admin/delete-shop", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const mobile = normalizeMobile(req.body?.mobile);
    if (mobile.length !== 10 || mobile === "9876543210") {
      res.status(400).json({ error: "Demo shop delete nahi kar sakte." });
      return;
    }
    await hydrateShopFromKv(mobile);
    const store = ensureStore();
    if (!store.shops[mobile]) {
      res.status(404).json({ error: "Shop not found." });
      return;
    }
    delete store.shops[mobile];
    await Promise.all([persistStoreAsync(store), deleteShopFromKv(mobile)]);
    res.json({ ok: true });
  });

  app.post("/api/admin/messaging-config", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const rawUrl = String(req.body?.globalWhatsappWebhookUrl || "").trim();
    if (rawUrl) {
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        res.status(400).json({ error: "Please enter a valid https:// WhatsApp Webhook URL." });
        return;
      }
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        res.status(400).json({ error: "Webhook URL must start with https:// or http://." });
        return;
      }
      const host = parsed.hostname.toLowerCase();
      if (
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "::1" ||
        host.startsWith("169.254.") ||
        host.startsWith("10.") ||
        host.startsWith("192.168.")
      ) {
        res.status(400).json({ error: "Private or localhost webhook URLs are not allowed." });
        return;
      }
    }

    const store = ensureStore();
    store.globalWhatsappWebhookUrl = rawUrl || undefined;
    await persistStoreAsync(store);
    await saveGlobalMetaToKv(store);

    res.json({
      ok: true,
      globalWhatsappWebhookUrl: store.globalWhatsappWebhookUrl || "",
      messagingStatus: getWhatsAppGatewayStatus(),
    });
  });

  app.post("/api/admin/messaging-test", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const cleanMobile = normalizeMobile(req.body?.mobile || "");
    if (cleanMobile.length !== 10) {
      res.status(400).json({ error: "Please enter a valid 10-digit test mobile number." });
      return;
    }

    const testMessage =
      "🙏 *BahiVoice Khata Test*\nAapke shopkeepers ke liye silent Auto WhatsApp / Text SMS gateway active hai.\nShop Mob: +91 9876543210";
    const result = await dispatchAutoMessage({
      cleanMobile,
      cleanMessage: testMessage,
      cleanSender: "9876543210",
      shopName: "BahiVoice Khata",
      channelMode: "whatsapp_then_sms",
    });

    res.json({
      ...result,
      messagingStatus: getWhatsAppGatewayStatus(),
    });
  });

  app.post("/api/admin/verify-shop-plan", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const mobile = normalizeMobile(req.body?.mobile);
    if (mobile.length !== 10) {
      res.status(400).json({ error: "Valid 10-digit shop mobile number is required." });
      return;
    }
    await hydrateShopFromKv(mobile);
    const store = ensureStore();
    const existing = store.shops[mobile];
    if (!existing) {
      res.status(404).json({ error: "Shop account not found." });
      return;
    }

    const refreshed = refreshShopSubscription(existing);
    const utr = refreshed.shop.subscription?.pendingUtr;
    const plan = resolveSubscriptionPlan(
      req.body?.planId || refreshed.shop.subscription?.pendingPlanId,
      req.body?.amountInr || refreshed.shop.subscription?.amountInr
    );
    const updated = activateSubscriptionPlan(refreshed, {
      planId: plan.id,
      paymentId: utr || `ADMIN_${Date.now()}`,
      verifiedBy: "owner",
    });
    store.shops[mobile] = updated;
    await persistStoreAsync(store, mobile);

    res.json({ ok: true, data: updated.shop });
  });

  interface GitHubSessionRecord {
    accessToken: string;
    login: string;
    avatarUrl: string;
    name?: string;
    exp: number;
  }

  function getGitHubSessionFromRequest(req: express.Request): GitHubSessionRecord | null {
    const headerToken = String(req.headers["x-github-session"] || "").trim();
    if (headerToken) {
      const sess = decryptSessionPayload<GitHubSessionRecord>(headerToken);
      if (sess) return sess;
    }
    const cookies = parseCookieHeader(req.headers.cookie);
    const cookieToken = cookies.gh_sid;
    if (cookieToken) {
      const sess = decryptSessionPayload<GitHubSessionRecord>(cookieToken);
      if (sess) {
        if (req.method !== "GET" && req.method !== "HEAD") {
          const hasCustomHeader = req.headers["x-requested-with"] === "BahiVoice";
          const originHeader = String(req.headers.origin || "");
          const hostHeader = String(req.headers["x-forwarded-host"] || req.headers.host || "");
          let originMatchesHost = false;
          if (originHeader && hostHeader) {
            try {
              originMatchesHost =
                new URL(originHeader).host === hostHeader.split(",")[0].trim();
            } catch {
              originMatchesHost = false;
            }
          }
          if (!hasCustomHeader && !originMatchesHost) {
            return null;
          }
        }
        return sess;
      }
    }
    return null;
  }

  interface ResolvedGitHubAuth {
    source: "oauth" | "token";
    accessToken: string;
    login: string;
    avatarUrl: string;
    name?: string;
  }

  let cachedTokenProfile: {
    tokenHash: string;
    login: string;
    avatarUrl: string;
    name?: string;
    fetchedAt: number;
  } | null = null;

  async function resolveGitHubAuth(
    req: express.Request
  ): Promise<{ auth: ResolvedGitHubAuth | null; tokenError?: string }> {
    const oauthFound = getGitHubSessionFromRequest(req);
    if (oauthFound) {
      return {
        auth: {
          source: "oauth",
          accessToken: oauthFound.accessToken,
          login: oauthFound.login,
          avatarUrl: oauthFound.avatarUrl,
          name: oauthFound.name,
        },
      };
    }

    const envToken = process.env.GITHUB_TOKEN?.trim() || "";
    if (!envToken) {
      return { auth: null };
    }

    const tokenHash = crypto.createHash("sha256").update(envToken).digest("hex");
    const FIVE_MIN_MS = 5 * 60 * 1000;
    if (
      cachedTokenProfile &&
      cachedTokenProfile.tokenHash === tokenHash &&
      Date.now() - cachedTokenProfile.fetchedAt < FIVE_MIN_MS
    ) {
      return {
        auth: {
          source: "token",
          accessToken: envToken,
          login: cachedTokenProfile.login,
          avatarUrl: cachedTokenProfile.avatarUrl,
          name: cachedTokenProfile.name,
        },
      };
    }

    try {
      const userRes = await githubApiFetch<{
        login?: string;
        avatar_url?: string;
        name?: string;
      }>(envToken, "/user");

      if (!userRes.ok || !userRes.data.login) {
        cachedTokenProfile = null;
        return {
          auth: null,
          tokenError:
            userRes.errorMessage ||
            "GITHUB_TOKEN invalid ya expired hai. Settings > Secrets mein naya classic token (repo scope) daalein.",
        };
      }

      cachedTokenProfile = {
        tokenHash,
        login: userRes.data.login,
        avatarUrl: userRes.data.avatar_url || "",
        name: userRes.data.name || userRes.data.login,
        fetchedAt: Date.now(),
      };

      return {
        auth: {
          source: "token",
          accessToken: envToken,
          login: cachedTokenProfile.login,
          avatarUrl: cachedTokenProfile.avatarUrl,
          name: cachedTokenProfile.name,
        },
      };
    } catch {
      return {
        auth: null,
        tokenError: "GitHub API se verify karte waqt network error aaya.",
      };
    }
  }

  function getAppBaseUrl(req?: express.Request): string {
    const envUrl = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
    if (envUrl) return envUrl;
    if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
    if (req) {
      const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
      const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
      if (host) return `${proto}://${host}`;
    }
    return `http://localhost:${PORT}`;
  }

  function collectProjectFiles(
    rootDir: string
  ): Array<{ path: string; contentBase64: string }> {
    const ignoredDirs = new Set([
      "node_modules",
      ".git",
      ".aistudio",
      ".vercel",
      "dist",
      "build",
      "coverage",
      "data",
    ]);
    const collected: Array<{ path: string; contentBase64: string }> = [];

    function walk(currentDir: string) {
      if (!fs.existsSync(currentDir)) return;
      const entries = fs.readdirSync(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const resolved = path.resolve(currentDir, entry.name);
        if (!resolved.startsWith(rootDir + path.sep)) continue;

        const relPath = path.relative(rootDir, resolved).split(path.sep).join("/");
        if (entry.isDirectory()) {
          if (ignoredDirs.has(entry.name)) continue;
          if (relPath === "public/assets/aistudio") continue;
          walk(resolved);
          continue;
        }

        if (!entry.isFile()) continue;
        if (entry.name === ".DS_Store" || entry.name.endsWith(".log")) continue;
        if (entry.name.startsWith(".env") && entry.name !== ".env.example") continue;

        const buf = fs.readFileSync(resolved);
        if (buf.byteLength > 25 * 1024 * 1024) continue;
        collected.push({
          path: relPath,
          contentBase64: buf.toString("base64"),
        });
      }
    }

    walk(path.resolve(rootDir));
    return collected;
  }

  async function githubApiFetch<T>(
    accessToken: string,
    apiPath: string,
    init?: RequestInit
  ): Promise<{ ok: boolean; status: number; data: T; errorMessage?: string }> {
    const url = `https://api.github.com${apiPath}`;
    const res = await fetch(url, {
      ...init,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${accessToken}`,
        "User-Agent": "BahiVoice-Khata-App",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(init?.headers || {}),
      },
      signal: AbortSignal.timeout(15000),
    });
    const data = (await res.json().catch(() => ({}))) as T & {
      message?: string;
      errors?: Array<{ message?: string }>;
    };
    const errMsg = data?.errors?.[0]?.message || data?.message;
    return { ok: res.ok, status: res.status, data, errorMessage: errMsg };
  }

  function createZipArchiveBuffer(
    files: Array<{ path: string; contentBase64: string }>
  ): Buffer {
    const localParts: Buffer[] = [];
    const centralParts: Buffer[] = [];
    let offset = 0;

    for (const file of files) {
      const fileNameBuf = Buffer.from(`bahivoice-khata/${file.path}`, "utf8");
      const rawData = Buffer.from(file.contentBase64, "base64");
      const compressed = zlib.deflateRawSync(rawData);
      const crc = zlib.crc32(rawData) >>> 0;

      const localHeader = Buffer.alloc(30);
      localHeader.writeUInt32LE(0x04034b50, 0);
      localHeader.writeUInt16LE(20, 4);
      localHeader.writeUInt16LE(0x0800, 6);
      localHeader.writeUInt16LE(8, 8);
      localHeader.writeUInt16LE(0, 10);
      localHeader.writeUInt16LE(0x5421, 12);
      localHeader.writeUInt32LE(crc, 14);
      localHeader.writeUInt32LE(compressed.length, 18);
      localHeader.writeUInt32LE(rawData.length, 22);
      localHeader.writeUInt16LE(fileNameBuf.length, 26);
      localHeader.writeUInt16LE(0, 28);

      localParts.push(localHeader, fileNameBuf, compressed);

      const centralHeader = Buffer.alloc(46);
      centralHeader.writeUInt32LE(0x02014b50, 0);
      centralHeader.writeUInt16LE(20, 4);
      centralHeader.writeUInt16LE(20, 6);
      centralHeader.writeUInt16LE(0x0800, 8);
      centralHeader.writeUInt16LE(8, 10);
      centralHeader.writeUInt16LE(0, 12);
      centralHeader.writeUInt16LE(0x5421, 14);
      centralHeader.writeUInt32LE(crc, 16);
      centralHeader.writeUInt32LE(compressed.length, 20);
      centralHeader.writeUInt32LE(rawData.length, 24);
      centralHeader.writeUInt16LE(fileNameBuf.length, 28);
      centralHeader.writeUInt16LE(0, 30);
      centralHeader.writeUInt16LE(0, 32);
      centralHeader.writeUInt16LE(0, 34);
      centralHeader.writeUInt16LE(0, 36);
      centralHeader.writeUInt32LE(0, 38);
      centralHeader.writeUInt32LE(offset, 42);

      centralParts.push(centralHeader, fileNameBuf);
      offset += localHeader.length + fileNameBuf.length + compressed.length;
    }

    const centralDir = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(centralDir.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...localParts, centralDir, eocd]);
  }

  app.get("/api/admin/download-code.zip", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const files = collectProjectFiles(PROJECT_ROOT);
    const zipBuffer = createZipArchiveBuffer(files);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="bahivoice-khata-code.zip"'
    );
    res.setHeader("Content-Length", String(zipBuffer.length));
    res.send(zipBuffer);
  });

  app.get("/api/github/config", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const hasEnvToken = Boolean(process.env.GITHUB_TOKEN?.trim());
    const clientId = process.env.GITHUB_CLIENT_ID?.trim() || "";
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim() || "";
    const rawTargetRepo = (process.env.GITHUB_TARGET_REPO || "").trim();
    const parsedRepoName = rawTargetRepo.includes("/")
      ? rawTargetRepo.split("/").pop()?.trim() || ""
      : rawTargetRepo;
    const defaultRepoName = /^[A-Za-z0-9._-]{1,100}$/.test(parsedRepoName)
      ? parsedRepoName
      : "bahivoice-khata";
    const appBaseUrl = getAppBaseUrl(req);
    const files = collectProjectFiles(PROJECT_ROOT);

    res.json({
      ok: true,
      tokenConfigured: hasEnvToken,
      oauthConfigured: Boolean(clientId && clientSecret),
      defaultRepoName,
      callbackUrl: appBaseUrl ? `${appBaseUrl}/auth/github/callback` : null,
      fileCount: files.length,
    });
  });

  app.get("/api/github/auth-url", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const clientId = process.env.GITHUB_CLIENT_ID?.trim() || "";
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim() || "";
    if (!clientId || !clientSecret) {
      res.status(503).json({
        error:
          "GitHub OAuth credentials (GITHUB_CLIENT_ID & GITHUB_CLIENT_SECRET) are not configured in Settings > Secrets.",
      });
      return;
    }

    const appBaseUrl = getAppBaseUrl(req);
    const redirectUri = `${appBaseUrl}/auth/github/callback`;
    const state = signHmacToken({
      nonce: crypto.randomBytes(12).toString("hex"),
      exp: Date.now() + GITHUB_STATE_TTL_MS,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "repo read:user",
      state,
    });

    res.json({
      ok: true,
      url: `https://github.com/login/oauth/authorize?${params.toString()}`,
    });
  });

  async function handleGitHubOAuthCallback(req: express.Request, res: express.Response) {
    const code = typeof req.query.code === "string" ? req.query.code.trim() : "";
    const state = typeof req.query.state === "string" ? req.query.state.trim() : "";
    const oauthError =
      typeof req.query.error_description === "string"
        ? req.query.error_description
        : typeof req.query.error === "string"
        ? req.query.error
        : "";

    const renderPopupResult = (payload: Record<string, unknown>, titleText: string) => {
      const safeJson = JSON.stringify(payload).replace(/</g, "\\u003c");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.send(`<!DOCTYPE html>
<html>
  <head><meta charset="utf-8" /><title>GitHub Auth</title></head>
  <body style="font-family:system-ui,sans-serif;padding:24px;background:#F4F4EE;color:#1E2E27;text-align:center;">
    <p>${titleText}</p>
    <script>
      (function () {
        var data = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(data, "*");
          window.close();
        } else {
          window.location.href = "/admin";
        }
      })();
    </script>
  </body>
</html>`);
    };

    if (oauthError) {
      renderPopupResult(
        { type: "GITHUB_OAUTH_ERROR", error: oauthError },
        "GitHub authorization was cancelled. You can close this window."
      );
      return;
    }

    if (!code || !state || !verifyHmacToken(state)) {
      renderPopupResult(
        { type: "GITHUB_OAUTH_ERROR", error: "Invalid or expired GitHub OAuth state." },
        "Authorization session expired. Please close this window and try again."
      );
      return;
    }

    const clientId = process.env.GITHUB_CLIENT_ID?.trim() || "";
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim() || "";
    const appBaseUrl = getAppBaseUrl(req);
    const redirectUri = `${appBaseUrl}/auth/github/callback`;

    if (!clientId || !clientSecret) {
      renderPopupResult(
        {
          type: "GITHUB_OAUTH_ERROR",
          error: "GitHub OAuth secrets not configured on server.",
        },
        "GitHub OAuth secrets are missing on server."
      );
      return;
    }

    try {
      const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const tokenData = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        error_description?: string;
        error?: string;
      };

      if (!tokenRes.ok || !tokenData.access_token) {
        renderPopupResult(
          {
            type: "GITHUB_OAUTH_ERROR",
            error:
              tokenData.error_description || tokenData.error || "Token exchange failed.",
          },
          "Could not complete GitHub login. Please close this window and retry."
        );
        return;
      }

      const userRes = await githubApiFetch<{
        login?: string;
        avatar_url?: string;
        name?: string;
      }>(tokenData.access_token, "/user");

      if (!userRes.ok || !userRes.data.login) {
        renderPopupResult(
          { type: "GITHUB_OAUTH_ERROR", error: "Failed to fetch GitHub profile." },
          "Could not read GitHub profile. Please retry."
        );
        return;
      }

      const userObj = {
        login: userRes.data.login,
        avatarUrl: userRes.data.avatar_url || "",
        name: userRes.data.name || userRes.data.login,
      };

      const sessionToken = encryptSessionPayload({
        accessToken: tokenData.access_token,
        login: userObj.login,
        avatarUrl: userObj.avatarUrl,
        name: userObj.name,
        exp: Date.now() + GITHUB_SESSION_TTL_MS,
      });

      res.cookie("gh_sid", sessionToken, {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        partitioned: true,
        maxAge: GITHUB_SESSION_TTL_MS,
      });

      renderPopupResult(
        {
          type: "GITHUB_OAUTH_SUCCESS",
          sessionToken,
          user: userObj,
        },
        "GitHub connected! Closing window..."
      );
    } catch {
      renderPopupResult(
        {
          type: "GITHUB_OAUTH_ERROR",
          error: "Network error communicating with GitHub.",
        },
        "Network error connecting to GitHub. Please close this window and retry."
      );
    }
  }

  app.get(
    ["/auth/github/callback", "/auth/github/callback/", "/api/github-callback"],
    handleGitHubOAuthCallback
  );

  app.get("/api/github/session", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const { auth, tokenError } = await resolveGitHubAuth(req);
    if (!auth) {
      res.json({
        ok: true,
        connected: false,
        authSource: null,
        user: null,
        ...(tokenError ? { tokenError } : {}),
      });
      return;
    }
    res.json({
      ok: true,
      connected: true,
      authSource: auth.source,
      user: {
        login: auth.login,
        avatarUrl: auth.avatarUrl,
        name: auth.name,
      },
    });
  });

  app.get("/api/github/repos", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const { auth, tokenError } = await resolveGitHubAuth(req);
    if (!auth) {
      res.status(401).json({
        error:
          tokenError ||
          "Please add GITHUB_TOKEN in Settings > Secrets or connect GitHub OAuth.",
      });
      return;
    }

    const reposRes = await githubApiFetch<
      Array<{
        name: string;
        full_name: string;
        private: boolean;
        html_url: string;
        default_branch: string;
      }>
    >(auth.accessToken, "/user/repos?sort=updated&per_page=40&affiliation=owner");

    if (!reposRes.ok || !Array.isArray(reposRes.data)) {
      res.status(502).json({
        error: reposRes.errorMessage || "Could not load your GitHub repositories.",
      });
      return;
    }

    res.json({
      ok: true,
      repos: reposRes.data.map((r) => ({
        name: r.name,
        fullName: r.full_name,
        private: r.private,
        htmlUrl: r.html_url,
        defaultBranch: r.default_branch,
      })),
    });
  });

  app.post("/api/github/upload", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const { auth, tokenError } = await resolveGitHubAuth(req);
    if (!auth) {
      res.status(401).json({
        error:
          tokenError ||
          "Please add GITHUB_TOKEN in Settings > Secrets or connect your GitHub account first.",
      });
      return;
    }

    const rawRepoName = String(req.body?.repoName || "bahivoice-khata").trim();
    const mode = req.body?.mode === "existing" ? "existing" : "create";
    const isPrivate = req.body?.isPrivate !== false;
    const rawCommitMsg = String(
      req.body?.commitMessage || "Upload BahiVoice Khata website source code"
    )
      .trim()
      .slice(0, 200);
    const commitMessage = rawCommitMsg || "Upload BahiVoice Khata website source code";

    if (!/^[A-Za-z0-9._-]{1,100}$/.test(rawRepoName)) {
      res.status(400).json({
        error:
          "Repository name can only contain letters, numbers, dots, underscores, or hyphens.",
      });
      return;
    }

    const accessToken = auth.accessToken;
    const owner = auth.login;
    const encodedOwner = encodeURIComponent(owner);
    const encodedRepo = encodeURIComponent(rawRepoName);

    try {
      let defaultBranch = "main";
      let repoHtmlUrl = `https://github.com/${owner}/${rawRepoName}`;

      if (mode === "create") {
        const createRes = await githubApiFetch<{
          html_url?: string;
          default_branch?: string;
        }>(accessToken, "/user/repos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: rawRepoName,
            description:
              "BahiVoice Khata — Voice-first & manual digital Udhaar / Khata ledger web app",
            private: isPrivate,
            auto_init: true,
          }),
        });

        if (createRes.ok) {
          defaultBranch = createRes.data.default_branch || "main";
          repoHtmlUrl = createRes.data.html_url || repoHtmlUrl;
        } else if (createRes.status === 422) {
          const existingRes = await githubApiFetch<{
            html_url?: string;
            default_branch?: string;
          }>(accessToken, `/repos/${encodedOwner}/${encodedRepo}`);
          if (!existingRes.ok) {
            res.status(422).json({
              error:
                createRes.errorMessage ||
                "Repository already exists and could not be accessed.",
            });
            return;
          }
          defaultBranch = existingRes.data.default_branch || "main";
          repoHtmlUrl = existingRes.data.html_url || repoHtmlUrl;
        } else {
          res.status(createRes.status || 502).json({
            error: createRes.errorMessage || "Could not create GitHub repository.",
          });
          return;
        }
      } else {
        const existingRes = await githubApiFetch<{
          html_url?: string;
          default_branch?: string;
        }>(accessToken, `/repos/${encodedOwner}/${encodedRepo}`);
        if (!existingRes.ok) {
          res.status(existingRes.status || 404).json({
            error:
              existingRes.errorMessage ||
              "Selected repository was not found on your account.",
          });
          return;
        }
        defaultBranch = existingRes.data.default_branch || "main";
        repoHtmlUrl = existingRes.data.html_url || repoHtmlUrl;
      }

      const encodedBranch = encodeURIComponent(defaultBranch);
      let refRes = await githubApiFetch<{ object?: { sha?: string } }>(
        accessToken,
        `/repos/${encodedOwner}/${encodedRepo}/git/ref/heads/${encodedBranch}`
      );

      if (!refRes.ok || !refRes.data.object?.sha) {
        const initReadmeBase64 = Buffer.from(
          `# ${rawRepoName}\n\nBahiVoice Khata digital Udhaar / Khata ledger source code.\n`,
          "utf8"
        ).toString("base64");
        const initRes = await githubApiFetch(
          accessToken,
          `/repos/${encodedOwner}/${encodedRepo}/contents/README.md`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              message: "Initialize repository",
              content: initReadmeBase64,
              branch: defaultBranch,
            }),
          }
        );
        if (!initRes.ok) {
          res.status(502).json({
            error:
              initRes.errorMessage || "Could not initialize empty GitHub repository.",
          });
          return;
        }
        refRes = await githubApiFetch<{ object?: { sha?: string } }>(
          accessToken,
          `/repos/${encodedOwner}/${encodedRepo}/git/ref/heads/${encodedBranch}`
        );
      }

      const headCommitSha = refRes.data.object?.sha;
      if (!headCommitSha) {
        res.status(502).json({
          error: "Could not resolve target branch HEAD commit.",
        });
        return;
      }

      const commitRes = await githubApiFetch<{ tree?: { sha?: string } }>(
        accessToken,
        `/repos/${encodedOwner}/${encodedRepo}/git/commits/${headCommitSha}`
      );
      const baseTreeSha = commitRes.data.tree?.sha;
      if (!commitRes.ok || !baseTreeSha) {
        res.status(502).json({ error: "Could not resolve base tree on GitHub." });
        return;
      }

      const projectFiles = collectProjectFiles(PROJECT_ROOT);
      if (projectFiles.length === 0) {
        res.status(500).json({ error: "No project files found to upload." });
        return;
      }

      const treeEntries: Array<{
        path: string;
        mode: "100644";
        type: "blob";
        sha: string;
      }> = [];
      const BATCH_SIZE = 6;
      for (let i = 0; i < projectFiles.length; i += BATCH_SIZE) {
        const batch = projectFiles.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(
          batch.map(async (file) => {
            const blobRes = await githubApiFetch<{ sha?: string }>(
              accessToken,
              `/repos/${encodedOwner}/${encodedRepo}/git/blobs`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  content: file.contentBase64,
                  encoding: "base64",
                }),
              }
            );
            if (!blobRes.ok || !blobRes.data.sha) {
              throw new Error(
                blobRes.errorMessage || `Failed to upload file: ${file.path}`
              );
            }
            return {
              path: file.path,
              mode: "100644" as const,
              type: "blob" as const,
              sha: blobRes.data.sha,
            };
          })
        );
        treeEntries.push(...results);
      }

      const newTreeRes = await githubApiFetch<{ sha?: string }>(
        accessToken,
        `/repos/${encodedOwner}/${encodedRepo}/git/trees`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tree: treeEntries,
          }),
        }
      );
      if (!newTreeRes.ok || !newTreeRes.data.sha) {
        res.status(502).json({
          error: newTreeRes.errorMessage || "Could not create Git tree on GitHub.",
        });
        return;
      }

      const newCommitRes = await githubApiFetch<{ sha?: string; html_url?: string }>(
        accessToken,
        `/repos/${encodedOwner}/${encodedRepo}/git/commits`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: commitMessage,
            tree: newTreeRes.data.sha,
            parents: [headCommitSha],
          }),
        }
      );
      if (!newCommitRes.ok || !newCommitRes.data.sha) {
        res.status(502).json({
          error: newCommitRes.errorMessage || "Could not create Git commit on GitHub.",
        });
        return;
      }

      const updateRefRes = await githubApiFetch(
        accessToken,
        `/repos/${encodedOwner}/${encodedRepo}/git/refs/heads/${encodedBranch}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sha: newCommitRes.data.sha,
          }),
        }
      );
      if (!updateRefRes.ok) {
        res.status(502).json({
          error: updateRefRes.errorMessage || "Could not update branch on GitHub.",
        });
        return;
      }

      res.json({
        ok: true,
        repoUrl: repoHtmlUrl,
        commitUrl:
          newCommitRes.data.html_url || `${repoHtmlUrl}/commit/${newCommitRes.data.sha}`,
        commitSha: newCommitRes.data.sha,
        branch: defaultBranch,
        filesUploaded: treeEntries.length,
        fullName: `${owner}/${rawRepoName}`,
      });
    } catch (err: unknown) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : "Unexpected error while uploading project to GitHub.",
      });
    }
  });

  app.post("/api/github/disconnect", (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.clearCookie("gh_sid", {
      httpOnly: true,
      secure: true,
      sameSite: "none",
      partitioned: true,
    });
    res.json({ ok: true });
  });

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (res.headersSent) return;
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : "Internal server error.",
      });
    }
  );

  return app;
}
