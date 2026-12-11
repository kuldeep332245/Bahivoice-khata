import { PendingWhatsAppMessage, ShopLedgerState } from "../types/ledger";

const ACTIVE_MOBILE_KEY = "bahi_active_mobile";
const SESSION_UNLOCKED_KEY = "bahi_session_unlocked";

function ledgerKey(mobile: string): string {
  return `bahi_ledger_${mobile}`;
}

function dirtyKey(mobile: string): string {
  return `bahi_dirty_${mobile}`;
}

function outboxKey(mobile: string): string {
  return `bahi_wa_outbox_${mobile}`;
}

export function getActiveMobile(): string | null {
  return localStorage.getItem(ACTIVE_MOBILE_KEY);
}

export function setActiveMobile(mobile: string | null) {
  if (!mobile) {
    localStorage.removeItem(ACTIVE_MOBILE_KEY);
    sessionStorage.removeItem(SESSION_UNLOCKED_KEY);
  } else {
    localStorage.setItem(ACTIVE_MOBILE_KEY, mobile);
  }
}

export function isSessionUnlocked(): boolean {
  return sessionStorage.getItem(SESSION_UNLOCKED_KEY) === "1";
}

export function setSessionUnlocked(unlocked: boolean) {
  if (unlocked) {
    sessionStorage.setItem(SESSION_UNLOCKED_KEY, "1");
  } else {
    sessionStorage.removeItem(SESSION_UNLOCKED_KEY);
  }
}

export function purgeExpiredBinLocally(state: ShopLedgerState): ShopLedgerState {
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const cutoff = Date.now() - thirtyDaysMs;
  return {
    ...state,
    recycleBin: (state.recycleBin || []).filter(
      (item) => new Date(item.deletedAt).getTime() > cutoff
    ),
  };
}

export function loadLocalLedger(mobile: string): ShopLedgerState | null {
  try {
    const raw = localStorage.getItem(ledgerKey(mobile));
    if (!raw) return null;
    return purgeExpiredBinLocally(JSON.parse(raw) as ShopLedgerState);
  } catch {
    return null;
  }
}

export function saveLocalLedger(state: ShopLedgerState, markDirty = true) {
  const mobile = state.shop.mobile;
  const cleaned = purgeExpiredBinLocally(state);
  localStorage.setItem(ledgerKey(mobile), JSON.stringify(cleaned));
  if (markDirty) {
    localStorage.setItem(dirtyKey(mobile), "1");
  } else {
    localStorage.removeItem(dirtyKey(mobile));
  }
}

export function hasPendingSync(mobile: string): boolean {
  return localStorage.getItem(dirtyKey(mobile)) === "1";
}

export function loadWhatsAppOutbox(mobile: string): PendingWhatsAppMessage[] {
  try {
    const raw = localStorage.getItem(outboxKey(mobile));
    if (!raw) return [];
    return JSON.parse(raw) as PendingWhatsAppMessage[];
  } catch {
    return [];
  }
}

export function saveWhatsAppOutbox(mobile: string, list: PendingWhatsAppMessage[]) {
  localStorage.setItem(outboxKey(mobile), JSON.stringify(list.slice(0, 50)));
}

export async function syncLedgerToCloud(
  state: ShopLedgerState
): Promise<{
  synced: boolean;
  data?: ShopLedgerState;
  subscriptionRequired?: boolean;
  error?: string;
}> {
  try {
    const cleanedTransactions = state.transactions.map(({ pendingSync: _p, ...rest }) => rest);
    const payload: ShopLedgerState = {
      ...state,
      transactions: cleanedTransactions,
    };

    const res = await fetch(`/api/sync/${encodeURIComponent(state.shop.mobile)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.status === 402) {
      const errJson = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
      };
      return {
        synced: false,
        subscriptionRequired: errJson.code === "SUBSCRIPTION_REQUIRED",
        error: errJson.error,
      };
    }
    if (!res.ok) return { synced: false };
    const json = (await res.json()) as { ok: boolean; data: ShopLedgerState };
    if (json.ok && json.data) {
      saveLocalLedger(json.data, false);
      return { synced: true, data: json.data };
    }
    return { synced: false };
  } catch {
    return { synced: false };
  }
}

export async function fetchCloudLedger(mobile: string): Promise<ShopLedgerState | null> {
  try {
    const res = await fetch(`/api/sync/${encodeURIComponent(mobile)}`);
    if (!res.ok) return null;
    const json = (await res.json()) as { ok: boolean; data: ShopLedgerState };
    if (json.ok && json.data) {
      saveLocalLedger(json.data, false);
      return json.data;
    }
    return null;
  } catch {
    return null;
  }
}
