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

export function buildSmsUrl(mobile: string, message: string): string {
  const clean = normalizeMobile(mobile);
  const plain = message.replace(/\*/g, "").trim();
  return `sms:+91${clean}?body=${encodeURIComponent(plain)}`;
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

export function normalizeDigitsFromIndic(text: string): string {
  const indic = "०१२३४५६७८९";
  return text.replace(/[०-९]/g, (ch) => String(indic.indexOf(ch)));
}

export function normalizeNameTokens(value: string): string[] {
  return String(value || "")
    .toLowerCase()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()'"?।|]/g, " ")
    .replace(/\b(mr|shri|sri|smt|s\/o|son of|pita|father|ji)\b/gi, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export function phoneticCompact(value: string): string {
  const tokens = normalizeNameTokens(value);
  return tokens
    .join("")
    .replace(/sh/g, "s")
    .replace(/ph/g, "f")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/w/g, "v")
    .replace(/(.)\1+/g, "$1");
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export function singleNameMatches(spoken: string, target: string): boolean {
  const sLow = spoken.trim().toLowerCase();
  const tLow = target.trim().toLowerCase();
  if (!sLow || !tLow) return false;
  if (sLow === tLow) return true;

  const a = phoneticCompact(spoken);
  const b = phoneticCompact(target);
  if (!a || !b) return false;
  if (a === b) return true;
  // Allow tiny 1-char STT slip only when strings are >= 4 chars and share starting letter
  if (a[0] === b[0] && Math.min(a.length, b.length) >= 4) {
    const maxDist = Math.min(a.length, b.length) >= 8 ? 2 : 1;
    if (editDistance(a, b) <= maxDist) return true;
  }
  // Token-by-token check (handles minor typo on one token like "kian kumar" -> "kisan kumar")
  const tA = normalizeNameTokens(spoken).map((t) => phoneticCompact(t));
  const tB = normalizeNameTokens(target).map((t) => phoneticCompact(t));
  if (tA.length !== tB.length || tA.length === 0) return false;
  return tA.every((tokA, idx) => {
    const tokB = tB[idx];
    if (tokA === tokB) return true;
    return (
      tokA[0] === tokB[0] &&
      Math.min(tokA.length, tokB.length) >= 4 &&
      editDistance(tokA, tokB) <= 1
    );
  });
}

export function findDuplicateCustomer(
  customers: Customer[],
  name: string,
  fatherName: string,
  mobile?: string,
  excludeCustomerId?: string
): Customer | null {
  const targetName = phoneticCompact(name);
  const targetFather = phoneticCompact(fatherName);
  const cleanMobile = mobile ? normalizeMobile(mobile) : "";
  if (!targetName) return null;

  for (const c of customers) {
    if (excludeCustomerId && c.id === excludeCustomerId) continue;
    const cName = phoneticCompact(c.name);
    const cFather = phoneticCompact(c.fatherName);
    const cMobile = normalizeMobile(c.mobile);

    const sameName = cName === targetName;
    const sameFather = Boolean(targetFather && cFather && cFather === targetFather);

    if (sameName && sameFather) {
      return c;
    }
    if (sameName && cleanMobile.length === 10 && cMobile === cleanMobile) {
      return c;
    }
  }
  return null;
}

export function extractSpokenCustomerId(
  rawText: string,
  customers: Customer[]
): { customer: Customer; strippedText: string } | null {
  const normalized = normalizeDigitsFromIndic(rawText);
  const byNumericSuffix = new Map<string, Customer>();
  const byFullId = new Map<string, Customer>();

  for (const c of customers) {
    const fullKey = (c.uniqueId || "").trim().toUpperCase();
    if (!fullKey) continue;
    byFullId.set(fullKey, c);
    const numMatch = fullKey.match(/(\d+)$/);
    if (numMatch) {
      byNumericSuffix.set(numMatch[1], c);
    }
  }

  // 1. Explicit CUST-1003 or CUST 1003
  const custPrefixed = normalized.match(/\bcust[\s\-_#]*(\d{3,6})\b/i);
  if (custPrefixed) {
    const c = byFullId.get(`CUST-${custPrefixed[1]}`) || byNumericSuffix.get(custPrefixed[1]);
    if (c) {
      return {
        customer: c,
        strippedText: normalized.replace(custPrefixed[0], " ").replace(/\s+/g, " ").trim(),
      };
    }
  }

  // 2. Explicit keyword before ID: "id 1003", "customer 1003", "khata 1003", "#1003"
  const keywordId = normalized.match(
    /(?:\b(?:id|customer|khata|account|no|number)\b[\s:#\-]*|#)(\d{3,6})\b/i
  );
  if (keywordId) {
    const c = byNumericSuffix.get(keywordId[1]);
    if (c) {
      return {
        customer: c,
        strippedText: normalized.replace(keywordId[0], " ").replace(/\s+/g, " ").trim(),
      };
    }
  }

  // 3. Bare ID followed by postposition + another amount: "1003 ke 400 jama" or "1003 mein 400 udhar"
  const bareLeadId = normalized.match(
    /^\s*(\d{3,6})\s+(?:ke|ki|ka|ko|ne|me|mein|par|pr|के|की|का|को|में)\b/i
  );
  if (bareLeadId) {
    const c = byNumericSuffix.get(bareLeadId[1]);
    if (c) {
      return {
        customer: c,
        strippedText: normalized.replace(bareLeadId[1], " ").replace(/\s+/g, " ").trim(),
      };
    }
  }

  // 4. Bare ID anywhere when there are >= 2 distinct numbers and one matches an existing customer ID
  const allNums = Array.from(normalized.matchAll(/\b(\d{3,6})\b/g));
  if (allNums.length >= 2) {
    for (const m of allNums) {
      const c = byNumericSuffix.get(m[1]);
      if (c) {
        return {
          customer: c,
          strippedText:
            normalized.slice(0, m.index) +
            " " +
            normalized.slice((m.index || 0) + m[0].length),
        };
      }
    }
  }

  return null;
}

export function matchCustomersByNameAndFather(
  customers: Customer[],
  spokenName: string,
  spokenFather: string
): {
  matchedIds: string[];
  matchStatus: VoiceParseResult["matchStatus"];
  matchedBy: NonNullable<VoiceParseResult["matchedBy"]>;
} {
  const cleanName = spokenName.trim();
  const cleanFather = spokenFather.trim();
  const hasSpokenFather = cleanFather.length > 0 && cleanFather !== "—";

  if (!cleanName) {
    return { matchedIds: [], matchStatus: "NEW_CUSTOMER", matchedBy: "NONE" };
  }

  if (hasSpokenFather) {
    // STRICT RULE: Both customerName AND fatherName MUST match
    const bothMatched = customers.filter(
      (c) =>
        singleNameMatches(cleanName, c.name) &&
        singleNameMatches(cleanFather, c.fatherName)
    );
    if (bothMatched.length === 1) {
      return {
        matchedIds: [bothMatched[0].id],
        matchStatus: "EXACT",
        matchedBy: "NAME_FATHER",
      };
    }
    if (bothMatched.length > 1) {
      return {
        matchedIds: bothMatched.map((c) => c.id),
        matchStatus: "AMBIGUOUS",
        matchedBy: "NAME_FATHER",
      };
    }
    // Never match wrong father!
    return { matchedIds: [], matchStatus: "NEW_CUSTOMER", matchedBy: "NONE" };
  }

  // Father name was NOT spoken -> match by name only for confirmation/disambiguation (never blind auto-save)
  const nameMatched = customers.filter((c) => singleNameMatches(cleanName, c.name));
  if (nameMatched.length === 1) {
    return {
      matchedIds: [nameMatched[0].id],
      matchStatus: "EXACT",
      matchedBy: "NAME_ONLY",
    };
  }
  if (nameMatched.length > 1) {
    return {
      matchedIds: nameMatched.map((c) => c.id),
      matchStatus: "AMBIGUOUS",
      matchedBy: "NAME_ONLY",
    };
  }
  return { matchedIds: [], matchStatus: "NEW_CUSTOMER", matchedBy: "NONE" };
}

// Local offline/fast deterministic parser with strict ID & Name+Father enforcement
export function parseVoiceCommandLocally(
  rawText: string,
  customers: Customer[]
): VoiceParseResult {
  const transcript = normalizeDigitsFromIndic(rawText.trim());
  const lower = transcript.toLowerCase();

  const isJama =
    /\b(jama|paid|payment|diya|diye|received|vasool|bhar|जमा|दिए|प्राप्त)\b/i.test(
      lower
    );
  const type = isJama ? "JAMA" : "UDHAAR";

  // 1. Check Customer ID first (e.g. "1003 ke 400 jama", "CUST-1003 400 udhar")
  const idMatch = extractSpokenCustomerId(transcript, customers);
  if (idMatch) {
    const restText = idMatch.strippedText;
    const amtMatch = restText.match(/(\d+(?:\.\d+)?)/);
    const amount = amtMatch ? Number(amtMatch[1]) : 0;
    return {
      transcript,
      customerName: idMatch.customer.name,
      fatherName: idMatch.customer.fatherName,
      customerUniqueId: idMatch.customer.uniqueId,
      amount,
      type,
      narration: "",
      matchedCustomerIds: [idMatch.customer.id],
      matchStatus: "EXACT",
      matchedBy: "ID",
      confidence: amount > 0 ? "HIGH" : "MEDIUM",
      parsedOffline: true,
    };
  }

  const numMatch = transcript.match(/(\d+(?:\.\d+)?)/);
  const amount = numMatch ? Number(numMatch[1]) : 0;

  // Strip keywords & numbers to isolate spoken name + optional father name
  const cleanedNamePart = transcript
    .replace(/\d+(?:\.\d+)?/g, " ")
    .replace(
      /\b(ke|ki|ka|ko|ne|se|me|mein|par|rupaye|rupee|rupees|rs|inr|udhar|udhaar|jama|baki|baaki|diya|diye|paid|payment|pita|s\/o|son of|likho|likh|के|की|का|को|में|रुपये|उधार|जमा|बाकी|पिता|लिखो)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();

  const tokens = cleanedNamePart.split(" ").filter(Boolean);

  // Try matching all valid (nameSlice, fatherSlice) splits strictly against existing customers
  let bestStrictMatch: {
    customer: Customer;
    customerName: string;
    fatherName: string;
  }[] = [];

  if (tokens.length >= 2) {
    for (let splitIdx = 1; splitIdx < tokens.length; splitIdx++) {
      const candName = tokens.slice(0, splitIdx).join(" ");
      const candFather = tokens.slice(splitIdx).join(" ");
      const hits = customers.filter(
        (c) =>
          singleNameMatches(candName, c.name) &&
          singleNameMatches(candFather, c.fatherName)
      );
      if (hits.length > 0) {
        bestStrictMatch = hits.map((customer) => ({
          customer,
          customerName: customer.name,
          fatherName: customer.fatherName,
        }));
        break;
      }
    }
  }

  if (bestStrictMatch.length === 1) {
    const hit = bestStrictMatch[0];
    return {
      transcript,
      customerName: hit.customerName,
      fatherName: hit.fatherName,
      customerUniqueId: hit.customer.uniqueId,
      amount,
      type,
      narration: "",
      matchedCustomerIds: [hit.customer.id],
      matchStatus: "EXACT",
      matchedBy: "NAME_FATHER",
      confidence: amount > 0 ? "HIGH" : "MEDIUM",
      parsedOffline: true,
    };
  }

  if (bestStrictMatch.length > 1) {
    return {
      transcript,
      customerName: bestStrictMatch[0].customerName,
      fatherName: bestStrictMatch[0].fatherName,
      amount,
      type,
      narration: "",
      matchedCustomerIds: bestStrictMatch.map((h) => h.customer.id),
      matchStatus: "AMBIGUOUS",
      matchedBy: "NAME_FATHER",
      confidence: "MEDIUM",
      parsedOffline: true,
    };
  }

  // Check if entire token string matches a customer's full name ONLY (no father name spoken)
  const nameOnlyHits = tokens.length
    ? customers.filter((c) => singleNameMatches(tokens.join(" "), c.name))
    : [];

  if (nameOnlyHits.length > 0) {
    return {
      transcript,
      customerName: nameOnlyHits[0].name,
      fatherName: "",
      amount,
      type,
      narration: "",
      matchedCustomerIds: nameOnlyHits.map((c) => c.id),
      matchStatus: nameOnlyHits.length === 1 ? "EXACT" : "AMBIGUOUS",
      matchedBy: "NAME_ONLY",
      confidence: "MEDIUM",
      parsedOffline: true,
    };
  }

  // Not matched (e.g., wrong father name like "Kisan Kumar Ram Lala" when DB has "Kisan Kumar Chunilal")
  let customerName = "";
  let fatherName = "";
  if (tokens.length >= 3) {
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
    matchedCustomerIds: [],
    matchStatus: "NEW_CUSTOMER",
    matchedBy: "NONE",
    confidence: "LOW",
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
