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

const IDB_NAME = "bahivoice_ledger_db";
const IDB_STORE = "ledgers";

function openLedgerIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}

async function saveLedgerIdb(mobile: string, data: ShopLedgerState) {
  try {
    const db = await openLedgerIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(data, ledgerKey(mobile));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore IndexedDB errors in restricted environments
  }
}

export async function loadLocalLedgerAsync(mobile: string): Promise<ShopLedgerState | null> {
  const fromLocal = loadLocalLedger(mobile);
  if (fromLocal) return fromLocal;
  try {
    const db = await openLedgerIdb();
    const record = await new Promise<ShopLedgerState | undefined>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(ledgerKey(mobile));
      req.onsuccess = () => resolve(req.result as ShopLedgerState | undefined);
      req.onerror = () => reject(req.error);
    });
    return record ? purgeExpiredBinLocally(record) : null;
  } catch {
    return null;
  }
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
  void saveLedgerIdb(mobile, cleaned);
  try {
    localStorage.setItem(ledgerKey(mobile), JSON.stringify(cleaned));
  } catch {
    // If ledger grows past 5MB localStorage limit (e.g. 20k+ customers), IndexedDB holds full data safely
  }
  try {
    if (markDirty) {
      localStorage.setItem(dirtyKey(mobile), "1");
    } else {
      localStorage.removeItem(dirtyKey(mobile));
    }
  } catch {
    // ignore
  }
}

export function hasPendingSync(mobile: string): boolean {
  try {
    return localStorage.getItem(dirtyKey(mobile)) === "1";
  } catch {
    return false;
  }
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
  try {
    localStorage.setItem(outboxKey(mobile), JSON.stringify(list.slice(0, 50)));
  } catch {
    // ignore storage quota errors
  }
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

export function mergeLedgerStates(
  local: ShopLedgerState,
  cloud: ShopLedgerState
): ShopLedgerState {
  const purgedSet = new Set<string>([
    ...(cloud.purgedTxIds || []),
    ...(local.purgedTxIds || []),
  ]);

  const txMap = new Map<string, ShopLedgerState["transactions"][number]>();
  for (const tx of cloud.transactions || []) {
    if (!purgedSet.has(tx.id)) {
      txMap.set(tx.id, tx);
    }
  }
  for (const tx of local.transactions || []) {
    if (purgedSet.has(tx.id)) continue;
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

  const binMap = new Map<string, ShopLedgerState["recycleBin"][number]>();
  for (const item of [...(cloud.recycleBin || []), ...(local.recycleBin || [])]) {
    if (!purgedSet.has(item.transaction.id)) {
      binMap.set(item.id, item);
    }
  }
  const deletedTxIds = new Set(Array.from(binMap.values()).map((b) => b.transaction.id));
  const mergedTxs = Array.from(txMap.values())
    .filter((tx) => !deletedTxIds.has(tx.id))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const custMap = new Map<string, ShopLedgerState["customers"][number]>();
  for (const c of cloud.customers || []) {
    custMap.set(c.id, c);
  }
  for (const c of local.customers || []) {
    if (!custMap.has(c.id) || hasPendingSync(local.shop.mobile)) {
      custMap.set(c.id, c);
    }
  }

  const mergedTotalEntries = Math.max(
    cloud.shop.totalEntriesCreated ?? 0,
    local.shop.totalEntriesCreated ?? 0,
    mergedTxs.length + binMap.size
  );

  // Preserve the original shop id & createdAt (earliest createdAt wins when valid)
  const cloudCreatedMs = cloud.shop.createdAt ? new Date(cloud.shop.createdAt).getTime() : NaN;
  const localCreatedMs = local.shop.createdAt ? new Date(local.shop.createdAt).getTime() : NaN;
  const useLocalIdentity =
    Number.isFinite(localCreatedMs) &&
    (!Number.isFinite(cloudCreatedMs) || localCreatedMs < cloudCreatedMs);

  return purgeExpiredBinLocally({
    ...cloud,
    shop: {
      ...cloud.shop,
      id: useLocalIdentity ? local.shop.id || cloud.shop.id : cloud.shop.id || local.shop.id,
      createdAt: useLocalIdentity
        ? local.shop.createdAt
        : cloud.shop.createdAt || local.shop.createdAt,
      totalEntriesCreated: mergedTotalEntries,
      subscription: cloud.shop.subscription || local.shop.subscription,
    },
    customers: Array.from(custMap.values()),
    transactions: mergedTxs,
    recycleBin: Array.from(binMap.values()),
    purgedTxIds: Array.from(purgedSet).slice(-300),
  });
}

export async function fetchCloudLedger(mobile: string): Promise<ShopLedgerState | null> {
  try {
    const res = await fetch(`/api/sync/${encodeURIComponent(mobile)}`);
    if (!res.ok) return null;
    const json = (await res.json()) as { ok: boolean; data: ShopLedgerState };
    if (json.ok && json.data) {
      if (hasPendingSync(mobile)) {
        return json.data;
      }
      const local = loadLocalLedger(mobile);
      const merged = local ? mergeLedgerStates(local, json.data) : json.data;
      saveLocalLedger(merged, false);
      return merged;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchCloudLedgerIfChanged(
  current: ShopLedgerState
): Promise<ShopLedgerState | null> {
  const mobile = current.shop.mobile;
  if (!mobile || hasPendingSync(mobile)) return null;
  try {
    const qs = new URLSearchParams({
      since: current.shop.lastSyncedAt || "",
      tx: String(current.transactions.length),
      cust: String(current.customers.length),
      bin: String(current.recycleBin.length),
      sub: current.shop.subscription?.status || "FREE",
    });
    const res = await fetch(
      `/api/sync/${encodeURIComponent(mobile)}?${qs.toString()}`
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      ok: boolean;
      unchanged?: boolean;
      data?: ShopLedgerState;
    };
    if (!json.ok || json.unchanged || !json.data) {
      return null;
    }
    if (hasPendingSync(mobile)) return null;
    const merged = mergeLedgerStates(current, json.data);
    saveLocalLedger(merged, false);
    return merged;
  } catch {
    return null;
  }
}
