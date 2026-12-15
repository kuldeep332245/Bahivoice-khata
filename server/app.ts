import "dotenv/config";
import crypto from "crypto";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import zlib from "zlib";
import QRCode from "qrcode";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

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
  };
}

interface StoreShape {
  shops: Record<string, ShopDataRecord>;
  otps: Record<
    string,
    { code: string; expiresAt: number; provider?: string; wakitOtpId?: string }
  >;
  pendingPayments?: Record<string, PendingPaymentRecord>;
  ownerAdminHash?: string;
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

  function ensureStore(): StoreShape {
    if (IS_VERCEL && memoryStoreCache) {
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
        fs.writeFileSync(STORE_FILE, JSON.stringify(initial, null, 2), "utf8");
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
        fs.writeFileSync(STORE_FILE, JSON.stringify(fallback, null, 2), "utf8");
      } catch {
        // Ignore read-only errors in ephemeral environments; memoryStoreCache retains state
      }
      return fallback;
    }
  }

  function saveStore(store: StoreShape) {
    memoryStoreCache = store;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), "utf8");
    } catch {
      // Ignore write failures in stateless serverless environments
    }
  }

  function normalizeMobile(mobile: string): string {
    const digits = String(mobile || "").replace(/\D/g, "");
    return digits.length > 10 ? digits.slice(-10) : digits;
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
    const candidates = ["owner-qr.png", "owner-qr.jpg", "owner-qr.jpeg", "owner-qr.webp"];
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
    limit: "15mb",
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

  // Auth: Request OTP (Wakit WhatsApp OTP, Fast2SMS, or Twilio + stateless HMAC OTP token)
  app.post("/api/auth/request-otp", async (req, res) => {
    try {
      const mobile = normalizeMobile(req.body?.mobile);
    const mode = req.body?.mode === "register" ? "register" : "login";
    const hasLocalBackup = Boolean(req.body?.hasLocalBackup);

    if (mobile.length !== 10) {
      res.status(400).json({ error: "Please enter a valid 10-digit mobile number." });
      return;
    }

    const store = ensureStore();
    const exists = Boolean(store.shops[mobile]);

    if (mode === "login" && !exists && !(IS_VERCEL && hasLocalBackup)) {
      res.status(404).json({
        error: "No shop found for this mobile number. Please register your shop first.",
      });
      return;
    }

    if (mode === "register" && exists) {
      res.status(409).json({
        error: "A shop is already registered with this mobile number. Please login instead.",
      });
      return;
    }

    const expiresAt = Date.now() + 5 * 60 * 1000;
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

  // Auth: Verify OTP & Login or Register (supports Wakit WhatsApp OTP, local store, and stateless HMAC challenge)
  app.post("/api/auth/verify-otp", async (req, res) => {
    try {
      const mobile = normalizeMobile(req.body?.mobile);
    const otp = String(req.body?.otp || "").trim();
    const mode = req.body?.mode === "register" ? "register" : "login";

    if (mobile.length !== 10 || otp.length !== 6) {
      res.status(400).json({ error: "Please enter a valid mobile number and 6-digit OTP." });
      return;
    }

    const store = ensureStore();
    const recordOtp = store.otps[mobile];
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
      res.status(401).json({ error: verifyErrorMsg });
      return;
    }

    delete store.otps[mobile];
    res.clearCookie("otp_challenge");

    if (mode === "register") {
      const shopkeeperName = String(req.body?.shopkeeperName || "").trim();
      const shopName = String(req.body?.shopName || "").trim();
      const shopAddress = String(req.body?.shopAddress || "").trim();
      const rawLogo =
        typeof req.body?.shopLogoDataUrl === "string" ? req.body.shopLogoDataUrl.trim() : "";
      const shopLogoDataUrl =
        rawLogo.startsWith("data:image/") && rawLogo.length <= 600_000
          ? rawLogo
          : undefined;

      if (!shopkeeperName || !shopName || !shopAddress) {
        res.status(400).json({ error: "All shop registration fields are required." });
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
        },
      };

      store.shops[mobile] = newShop;
      saveStore(store);
      res.json({ ok: true, isNewUser: true, data: newShop });
      return;
    }

    let existing = store.shops[mobile];
    if (!existing && IS_VERCEL && req.body?.localBackup?.shop?.mobile === mobile) {
      existing = req.body.localBackup as ShopDataRecord;
    }

    if (!existing) {
      res.status(404).json({ error: "Shop account not found. Please register your shop first." });
      return;
    }

      const cleaned = refreshShopSubscription(purgeExpiredRecycleBin(existing));
      store.shops[mobile] = cleaned;
      saveStore(store);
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

  // Cloud Backup / Sync GET
  app.get("/api/sync/:mobile", (req, res) => {
    const mobile = normalizeMobile(req.params.mobile);
    const store = ensureStore();
    const shopData = store.shops[mobile];
    if (!shopData) {
      res.status(404).json({ error: "Shop backup not found." });
      return;
    }
    const cleaned = refreshShopSubscription(purgeExpiredRecycleBin(shopData));
    store.shops[mobile] = cleaned;
    saveStore(store);
    res.json({ ok: true, data: cleaned });
  });

  // Cloud Backup / Sync POST (with server-authoritative 100 free entry quota enforcement)
  app.post("/api/sync/:mobile", (req, res) => {
    const mobile = normalizeMobile(req.params.mobile);
    const payload = req.body as ShopDataRecord | undefined;
    if (!mobile || !payload || !payload.shop) {
      res.status(400).json({ error: "Invalid shop backup payload." });
      return;
    }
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
    const cleaned = refreshShopSubscription(
      purgeExpiredRecycleBin({
        ...payload,
        shop: {
          ...payload.shop,
          mobile,
          totalEntriesCreated: nextTotalEntries,
          subscription: serverSub,
          lastSyncedAt: nowIso,
        },
      })
    );
    store.shops[mobile] = cleaned;
    saveStore(store);
    res.json({ ok: true, lastSyncedAt: nowIso, data: cleaned });
  });

  // Update Shop Profile
  app.post("/api/shop/update-profile", (req, res) => {
    const oldMobile = normalizeMobile(req.body?.oldMobile);
    const newMobile = normalizeMobile(req.body?.mobile || oldMobile);
    const shopkeeperName = String(req.body?.shopkeeperName || "").trim();
    const shopName = String(req.body?.shopName || "").trim();
    const shopAddress = String(req.body?.shopAddress || "").trim();

    if (!oldMobile || newMobile.length !== 10 || !shopkeeperName || !shopName || !shopAddress) {
      res.status(400).json({
        error: "All shop profile fields and a valid 10-digit mobile are required.",
      });
      return;
    }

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
    }
    store.shops[newMobile] = updatedRecord;
    saveStore(store);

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

  async function runGeminiWithRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
    let lastErr: unknown;
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        if (!isTransientGeminiError(err) || i === attempts - 1) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 450 * (i + 1)));
      }
    }
    throw lastErr;
  }

  // Smart Voice Entry Parser via Gemini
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

      let transcriptText = String(incomingTranscript || "").trim();
      const cleanMimeType =
        String(mimeType || "audio/wav").split(";")[0].trim() || "audio/wav";

      if (!transcriptText && !audioBase64) {
        res.status(400).json({ error: "No speech or audio command was received." });
        return;
      }

      const ai = getGenAiClient();

      let usedAudioFallbackDirectly = false;
      if (!transcriptText && audioBase64) {
        try {
          const transcribeRes = await runGeminiWithRetry(() =>
            ai.models.generateContent({
              model: "gemini-3.5-transcribe",
              contents: {
                parts: [
                  {
                    inlineData: {
                      mimeType: cleanMimeType,
                      data: audioBase64,
                    },
                  },
                  {
                    text: `Listen carefully to this audio from an Indian shopkeeper (preferred language: ${language}). Transcribe ONLY the exact spoken words verbatim (Hindi, Hinglish, English, or regional Indian language). If there is only silence, static, or no clear spoken human words, output exact token: __SILENCE__`,
                  },
                ],
              },
            })
          );

          const rawText = (transcribeRes.text || "").trim();
          if (
            !rawText ||
            rawText === "__SILENCE__" ||
            /^\[?(silence|no speech|inaudible)\]?$/i.test(rawText)
          ) {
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
          transcriptText = rawText;
        } catch (transcribeErr) {
          console.warn(
            "gemini-3.5-transcribe unavailable, falling back to multimodal parse:",
            formatGeminiError(transcribeErr)
          );
          usedAudioFallbackDirectly = true;
        }
      }

      const customerDirectory = customers.map((c) => ({
        id: c.id,
        uniqueId: c.uniqueId,
        name: c.name,
        fatherName: c.fatherName,
        currentBalance: c.balance,
      }));

      const instructionPrompt = `You are an ultra-accurate Indian shopkeeper ledger (Udhaar / Khata) voice parser.
Shopkeeper language preference: ${language}.
${
  transcriptText
    ? `Spoken command text: "${transcriptText}"`
    : "Listen carefully to the attached audio recording of the Indian shopkeeper's voice command and transcribe it verbatim into the 'transcript' field. CRITICAL: Never guess or invent names/numbers if the audio is silent, static, or unclear — if no clear speech is heard, set transcript='', customerName='', fatherName='', and amount=0."
}

Existing customers in this shop:
${JSON.stringify(customerDirectory, null, 2)}

Rules:
1. Extract the customer name and father's name (if mentioned, e.g., "Ramesh Kumar Chunilal ke 200 rupaye udhar" -> customerName: "Ramesh Kumar", fatherName: "Chunilal"; or "pita Nandlal", "S/o Mohanlal"). If Devanagari or regional script is used, match existing Latin/Devanagari customer names accurately.
2. Determine entry type:
   - "UDHAAR" if credit given / customer owes money (words like: udhar, udhaar, baki, baaki, likh lo, likho, khate mein daalo, credit, lene hain, le gaya, उधार, बाकी).
   - "JAMA" if payment received from customer (words like: jama, diya, diye, de gaya, payment, vasool, paid, received, bhar diya, जमा, दिए, प्राप्त).
3. Extract numeric amount in INR (handle Hindi/English spoken numbers like "do sau" = 200, "paanch sau" = 500, "ek hazar" = 1000, "dhai sau" = 250, "dedh sau" = 150).
4. Extract brief narration/items if mentioned (e.g., "aata chawal", "dawai", "cash").
5. Match against Existing customers:
   - If both Customer Name and Father's Name match a customer, put ONLY that customer's id in matchedCustomerIds and set matchStatus="EXACT".
   - If Customer Name matches multiple customers (e.g., two Ramesh Kumars) and Father's Name was NOT spoken or doesn't narrow to one, include ALL matching customer IDs in matchedCustomerIds and set matchStatus="AMBIGUOUS".
   - If Customer Name matches one customer closely (fuzzy phonetic match like "Ramesh" -> "Ramesh Kumar"), include that ID and set matchStatus="EXACT" (unless multiple match).
   - If no existing customer matches, set matchedCustomerIds=[] and matchStatus="NEW_CUSTOMER".`;

      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [];

      if (usedAudioFallbackDirectly && audioBase64) {
        parts.push({
          inlineData: {
            mimeType: cleanMimeType,
            data: audioBase64,
          },
        });
      }
      parts.push({ text: instructionPrompt });

      const schemaConfig = {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            transcript: { type: Type.STRING },
            customerName: { type: Type.STRING },
            fatherName: { type: Type.STRING },
            amount: { type: Type.NUMBER },
            type: { type: Type.STRING },
            narration: { type: Type.STRING },
            matchedCustomerIds: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            matchStatus: { type: Type.STRING },
            confidence: { type: Type.STRING },
          },
          required: [
            "transcript",
            "customerName",
            "fatherName",
            "amount",
            "type",
            "narration",
            "matchedCustomerIds",
            "matchStatus",
            "confidence",
          ],
        },
      };

      let parseResponse;
      try {
        parseResponse = await runGeminiWithRetry(() =>
          ai.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: { parts },
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              ...schemaConfig,
            },
          })
        );
      } catch (primaryErr) {
        if (isTransientGeminiError(primaryErr)) {
          parseResponse = await runGeminiWithRetry(() =>
            ai.models.generateContent({
              model: "gemini-3.1-flash-lite",
              contents: { parts },
              config: schemaConfig,
            })
          );
        } else {
          throw primaryErr;
        }
      }

      const rawJson = (parseResponse.text || "{}").trim();
      const parsed = JSON.parse(rawJson);

      res.json({
        ok: true,
        parsed: {
          ...parsed,
          transcript: parsed.transcript || transcriptText || "",
          type: parsed.type === "JAMA" ? "JAMA" : "UDHAAR",
          amount: Math.max(0, Number(parsed.amount) || 0),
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
    provider: "meta_cloud" | "twilio_whatsapp" | "webhook" | null;
  } {
    if (
      process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim() &&
      process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
    ) {
      return { configured: true, provider: "meta_cloud" };
    }
    if (
      process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_WHATSAPP_FROM?.trim()
    ) {
      return { configured: true, provider: "twilio_whatsapp" };
    }
    const hook = (customWebhookUrl || process.env.WHATSAPP_WEBHOOK_URL || "").trim();
    if (/^https?:\/\//i.test(hook)) {
      return { configured: true, provider: "webhook" };
    }
    return { configured: false, provider: null };
  }

  app.get("/api/whatsapp/status", (_req, res) => {
    const status = getWhatsAppGatewayStatus();
    res.json({ ok: true, ...status });
  });

  // Automatic WhatsApp Dispatch
  app.post("/api/whatsapp/send", async (req, res) => {
    const { mobile, message, webhookUrl, senderNumber } = req.body as {
      mobile?: string;
      message?: string;
      webhookUrl?: string;
      senderNumber?: string;
    };

    const cleanMobile = normalizeMobile(mobile || "");
    const cleanMessage = String(message || "").trim();

    if (cleanMobile.length !== 10 || !cleanMessage) {
      res.status(400).json({ error: "Valid 10-digit customer mobile and message are required." });
      return;
    }

    const waUrl = `https://wa.me/91${cleanMobile}?text=${encodeURIComponent(cleanMessage)}`;
    let failureReason: string | undefined;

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
              text: { preview_url: false, body: cleanMessage },
            }),
            signal: AbortSignal.timeout(8000),
          }
        );
        if (metaRes.ok) {
          res.json({ ok: true, mode: "api", autoSent: true, provider: "meta_cloud", waUrl });
          return;
        }
        const errBody = (await metaRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        failureReason = errBody.error?.message || `Meta WhatsApp API error (${metaRes.status})`;
      } catch (err: unknown) {
        failureReason = err instanceof Error ? err.message : "Meta WhatsApp API network error";
      }
    }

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
          Body: cleanMessage,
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
          res.json({ ok: true, mode: "api", autoSent: true, provider: "twilio_whatsapp", waUrl });
          return;
        }
        const twErr = (await twRes.json().catch(() => ({}))) as { message?: string };
        failureReason = twErr.message || `Twilio WhatsApp error (${twRes.status})`;
      } catch (err: unknown) {
        failureReason = err instanceof Error ? err.message : "Twilio WhatsApp network error";
      }
    }

    const effectiveWebhook = (webhookUrl || process.env.WHATSAPP_WEBHOOK_URL || "").trim();
    if (/^https?:\/\//i.test(effectiveWebhook)) {
      try {
        const hookRes = await fetch(effectiveWebhook, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: cleanMobile,
            phoneWithCountryCode: `91${cleanMobile}`,
            from: normalizeMobile(senderNumber || ""),
            message: cleanMessage,
            sentAt: new Date().toISOString(),
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (hookRes.ok) {
          res.json({
            ok: true,
            mode: "webhook",
            autoSent: true,
            provider: "webhook",
            status: hookRes.status,
            waUrl,
          });
          return;
        }
        failureReason = `Webhook returned status ${hookRes.status}`;
      } catch (err: unknown) {
        failureReason = err instanceof Error ? err.message : "Webhook delivery failed";
        console.warn("Webhook delivery failed, falling back to WhatsApp link:", err);
      }
    }

    res.json({
      ok: true,
      mode: "link",
      autoSent: false,
      warning: failureReason,
      waUrl,
    });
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

  app.get("/api/subscription/status/:mobile", (req, res) => {
    const mobile = normalizeMobile(req.params.mobile);
    const store = ensureStore();
    const existing = store.shops[mobile];
    if (!existing) {
      res.status(404).json({ error: "Shop account not found." });
      return;
    }
    const refreshed = refreshShopSubscription(existing);
    store.shops[mobile] = refreshed;
    saveStore(store);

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
    saveStore(store);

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

  app.post("/api/subscription/submit-utr", (req, res) => {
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
    saveStore(store);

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

  app.get("/api/admin/auth-status", (req, res) => {
    const store = ensureStore();
    const configuredViaEnv = Boolean(process.env.OWNER_ADMIN_PASSCODE?.trim());
    const claimed = Boolean(store.ownerAdminHash);
    const authenticated = Boolean(getAdminSessionFromRequest(req));
    res.json({ ok: true, configuredViaEnv, claimed, authenticated });
  });

  app.post("/api/admin/claim", (req, res) => {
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
    saveStore(store);

    const adminToken = createAdminToken();
    res.json({ ok: true, adminToken });
  });

  app.post("/api/admin/login", (req, res) => {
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

  app.get("/api/admin/overview", (req, res) => {
    if (!requireAdmin(req, res)) return;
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

    res.json({ ok: true, stats, shops });
  });

  app.post("/api/admin/verify-shop-plan", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const mobile = normalizeMobile(req.body?.mobile);
    if (mobile.length !== 10) {
      res.status(400).json({ error: "Valid 10-digit shop mobile number is required." });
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
      paymentId: utr || `ADMIN_${Date.now()}`,
      verifiedBy: "owner",
    });
    store.shops[mobile] = updated;
    saveStore(store);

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
