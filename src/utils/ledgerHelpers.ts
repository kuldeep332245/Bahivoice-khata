import {
  Customer,
  DateFilterMode,
  Transaction,
  VoiceParseResult,
  WhatsAppTemplates,
} from "../types/ledger";

export function formatINR(amount: number): string {
  const abs = Math.abs(Math.round((amount + Number.EPSILON) * 100) / 100);
  return `₹${abs.toLocaleString("en-IN")}`;
}

export function normalizeMobile(mobile: string): string {
  const digits = (mobile || "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function getCustomerBalance(customerId: string, transactions: Transaction[]): number {
  return transactions.reduce((acc, tx) => {
    if (tx.customerId !== customerId) return acc;
    return tx.type === "UDHAAR" ? acc + tx.amount : acc - tx.amount;
  }, 0);
}

export function generateNextCustomerUniqueId(customers: Customer[]): string {
  let maxNum = 1000;
  for (const c of customers) {
    const match = c.uniqueId.match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `CUST-${maxNum + 1}`;
}

export function toLocalDateKey(isoString: string): string {
  const d = new Date(isoString);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getTodayDateKey(): string {
  return toLocalDateKey(new Date().toISOString());
}

export function getYesterdayDateKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return toLocalDateKey(d.toISOString());
}

export function filterTransactionsByDate(
  transactions: Transaction[],
  mode: DateFilterMode,
  customDate: string
): Transaction[] {
  const sorted = [...transactions].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  if (mode === "all") return sorted;

  const targetKey =
    mode === "today"
      ? getTodayDateKey()
      : mode === "yesterday"
      ? getYesterdayDateKey()
      : customDate || getTodayDateKey();

  return sorted.filter((tx) => toLocalDateKey(tx.createdAt) === targetKey);
}

export function formatTimeShort(isoString: string): string {
  const d = new Date(isoString);
  return d.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export function formatFeedTimestamp(isoString: string): string {
  const d = new Date(isoString);
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export function formatDateTimeReadable(isoString: string): string {
  const d = new Date(isoString);
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export function buildWhatsAppMessage(params: {
  template: string;
  shopName: string;
  customer: Customer;
  amount: number;
  oldBalance: number;
  newBalance: number;
}): string {
  const { template, shopName, customer, amount, oldBalance, newBalance } = params;
  return template
    .replace(/\{ShopName\}/g, shopName)
    .replace(/\{CustomerName\}/g, customer.name)
    .replace(/\{FatherName\}/g, customer.fatherName)
    .replace(/\{CustomerID\}/g, customer.uniqueId)
    .replace(/\{Amount\}/g, Math.abs(amount).toLocaleString("en-IN"))
    .replace(/\{OldBalance\}/g, Math.max(0, oldBalance).toLocaleString("en-IN"))
    .replace(/\{NewBalance\}/g, Math.max(0, newBalance).toLocaleString("en-IN"));
}

export function buildWhatsAppUrl(mobile: string, message: string): string {
  const clean = normalizeMobile(mobile);
  return `https://wa.me/91${clean}?text=${encodeURIComponent(message)}`;
}

export function buildFullHistoryText(params: {
  shopName: string;
  shopAddress: string;
  customer: Customer;
  transactions: Transaction[];
  netBalance: number;
}): string {
  const { shopName, shopAddress, customer, transactions, netBalance } = params;
  const sorted = [...transactions].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
  const lines = [
    `*${shopName}*`,
    shopAddress,
    `--------------------------------`,
    `Customer: *${customer.name}* (S/o ${customer.fatherName})`,
    `Customer ID: ${customer.uniqueId}`,
    `Mobile: ${customer.mobile}`,
    `--------------------------------`,
    `*Ledger History:*`,
  ];

  let running = 0;
  for (const tx of sorted) {
    running = tx.type === "UDHAAR" ? running + tx.amount : running - tx.amount;
    const dateStr = new Date(tx.createdAt).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
    const sign = tx.type === "UDHAAR" ? "+Udhaar" : "-Jama";
    const note = tx.narration ? ` (${tx.narration})` : "";
    lines.push(`${dateStr}: ${sign} ₹${tx.amount}${note} -> Bal ₹${running}`);
  }

  lines.push(`--------------------------------`);
  lines.push(
    netBalance > 0
      ? `*Total Pending Due: ₹${netBalance.toLocaleString("en-IN")}*`
      : netBalance < 0
      ? `*Advance Balance: ₹${Math.abs(netBalance).toLocaleString("en-IN")}*`
      : `*Account Settled (₹0)*`
  );
  return lines.join("\n");
}

export function hashPin(pin: string): string {
  let h = 2166136261;
  for (let i = 0; i < pin.length; i++) {
    h ^= pin.charCodeAt(i);
    h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
  }
  return `pin_${(h >>> 0).toString(16)}`;
}

export async function compressImageFile(file: File, maxDim = 900): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

// Local offline fallback parser when internet drops so voice/text commands still work
export function parseVoiceCommandLocally(
  rawText: string,
  customers: Customer[]
): VoiceParseResult {
  const transcript = rawText.trim();
  const lower = transcript.toLowerCase();

  const isJama =
    /\b(jama|paid|payment|diya|diye|received|vasool|bhar|जमा|दिए|प्राप्त)\b/i.test(
      lower
    );
  const type = isJama ? "JAMA" : "UDHAAR";

  const numMatch = transcript.match(/(\d+(?:\.\d+)?)/);
  const amount = numMatch ? Number(numMatch[1]) : 0;

  // Strip keywords & numbers to extract candidate name tokens
  const cleanedNamePart = transcript
    .replace(/\d+(?:\.\d+)?/g, " ")
    .replace(
      /\b(ke|ki|ka|ko|ne|se|rupaye|rupee|rupees|rs|inr|udhar|udhaar|jama|baki|baaki|diya|diye|paid|payment|pita|s\/o|son of|likho|likh|mein|के|की|का|रुपये|उधार|जमा|बाकी|पिता)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();

  const tokens = cleanedNamePart.split(" ").filter(Boolean);

  // Match against customers
  const scored = customers
    .map((c) => {
      const fullLower = `${c.name} ${c.fatherName}`.toLowerCase();
      const nameLower = c.name.toLowerCase();
      const fatherLower = c.fatherName.toLowerCase();
      let score = 0;

      if (lower.includes(nameLower)) score += 3;
      if (lower.includes(fatherLower)) score += 4;
      for (const tok of tokens) {
        if (tok.length >= 2 && nameLower.includes(tok.toLowerCase())) score += 1;
        if (tok.length >= 2 && fatherLower.includes(tok.toLowerCase())) score += 2;
        if (tok.length >= 2 && fullLower.includes(tok.toLowerCase())) score += 0.5;
      }
      return { customer: c, score };
    })
    .filter((s) => s.score >= 2)
    .sort((a, b) => b.score - a.score);

  let matchedCustomerIds: string[] = [];
  let matchStatus: VoiceParseResult["matchStatus"] = "NEW_CUSTOMER";

  if (scored.length === 1) {
    matchedCustomerIds = [scored[0].customer.id];
    matchStatus = "EXACT";
  } else if (scored.length > 1) {
    const topScore = scored[0].score;
    const secondScore = scored[1].score;
    if (topScore - secondScore >= 2) {
      matchedCustomerIds = [scored[0].customer.id];
      matchStatus = "EXACT";
    } else {
      matchedCustomerIds = scored
        .filter((s) => topScore - s.score < 2)
        .map((s) => s.customer.id);
      matchStatus = "AMBIGUOUS";
    }
  }

  let customerName = "";
  let fatherName = "";
  if (matchedCustomerIds.length === 1) {
    const found = customers.find((c) => c.id === matchedCustomerIds[0]);
    if (found) {
      customerName = found.name;
      fatherName = found.fatherName;
    }
  } else if (tokens.length >= 3) {
    customerName = tokens.slice(0, 2).join(" ");
    fatherName = tokens.slice(2).join(" ");
  } else if (tokens.length === 2) {
    customerName = tokens[0];
    fatherName = tokens[1];
  } else {
    customerName = tokens.join(" ");
  }

  return {
    transcript,
    customerName,
    fatherName,
    amount,
    type,
    narration: "",
    matchedCustomerIds,
    matchStatus,
    confidence: amount > 0 && customerName ? "MEDIUM" : "LOW",
    parsedOffline: true,
  };
}

export const DEFAULT_WHATSAPP_TEMPLATES: WhatsAppTemplates = {
  udhaar:
    "🙏 *{ShopName}*\nNamaste {CustomerName} (S/o {FatherName} · ID: {CustomerID}),\n\nAapke khate mein *₹{Amount} Udhaar* likha gaya hai.\nPehle Baki The: ₹{OldBalance}\n*Ab Total Baki Hai: ₹{NewBalance}*\n\nDhanyavaad! 🙏",
  jama:
    "🙏 *{ShopName}*\nNamaste {CustomerName} (S/o {FatherName} · ID: {CustomerID}),\n\nAapke *₹{Amount} Jama* prapt hue.\nPehle Baki The: ₹{OldBalance}\n*Ab Total Baki Hai: ₹{NewBalance}*\n\nAapka bahut-bahut dhanyavaad! 🙏",
  reminder:
    "🙏 *{ShopName}*\nNamaste {CustomerName} (S/o {FatherName} · ID: {CustomerID}),\n\nAapka ₹{NewBalance} ka udhaar baki hai. Kripya suvidha anusar bhugtan karne ki kripa karein.\n\nDhanyavaad! 🙏",
};
