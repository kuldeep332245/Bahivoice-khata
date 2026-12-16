import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Database,
  Download,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Store,
  Trash2,
  UploadCloud,
  Users,
} from "lucide-react";
import { motion } from "motion/react";
import {
  ANTICIPATION_HOVER,
  ARC_MODAL_VARIANTS,
  POSE_STAGE_VARIANTS,
  SQUASH_TAP,
} from "../utils/motionPresets";

interface AdminStats {
  totalShops: number;
  totalCustomers: number;
  totalEntries: number;
  activePlans: number;
  pendingUtrCount: number;
}

interface AdminShopRow {
  id: string;
  shopName: string;
  shopkeeperName: string;
  mobile: string;
  shopAddress: string;
  customersCount: number;
  transactionsCount: number;
  totalEntriesCreated: number;
  subscription: {
    planId?: "2m" | "4m" | "6m" | "12m";
    planName: string;
    amountInr: number;
    status: "FREE" | "ACTIVE" | "PENDING_VERIFICATION" | "EXPIRED";
    activatedAt?: string;
    expiresAt?: string;
    pendingUtr?: string;
    pendingTxRef?: string;
    pendingPlanId?: "2m" | "4m" | "6m" | "12m";
  };
  lastSyncedAt: string;
}

interface AdminMessagingStatus {
  configured: boolean;
  provider: string | null;
  whatsappConfigured: boolean;
  whatsappProvider: string | null;
  smsConfigured: boolean;
  smsProvider: string | null;
}

interface GitHubUser {
  login: string;
  avatarUrl: string;
  name?: string;
}

interface GitHubRepo {
  name: string;
  fullName: string;
  private: boolean;
  htmlUrl: string;
  defaultBranch: string;
}

interface UploadResult {
  repoUrl: string;
  commitUrl: string;
  commitSha: string;
  branch: string;
  filesUploaded: number;
  fullName: string;
}

interface AdminPanelScreenProps {
  onBackToApp: () => void;
}

function isSafeGitHubUrl(url: string | undefined): boolean {
  return typeof url === "string" && /^https:\/\/github\.com\//i.test(url);
}

export const AdminPanelScreen: React.FC<AdminPanelScreenProps> = ({
  onBackToApp,
}) => {
  // Auth state — kept strictly in React memory (never persisted to localStorage)
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [configuredViaEnv, setConfiguredViaEnv] = useState(false);
  const [claimed, setClaimed] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [confirmPasscodeInput, setConfirmPasscodeInput] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Admin overview data
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [shops, setShops] = useState<AdminShopRow[]>([]);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [shopSearch, setShopSearch] = useState("");
  const [activatingMobile, setActivatingMobile] = useState<string | null>(null);
  const [selectedPlanByMobile, setSelectedPlanByMobile] = useState<
    Record<string, "2m" | "4m" | "6m" | "12m">
  >({});
  const [adminNotice, setAdminNotice] = useState<string | null>(null);

  // GitHub Token / OAuth & Upload state (Admin-only, kept in React memory)
  const [loadingGhConfig, setLoadingGhConfig] = useState(false);
  const [tokenConfigured, setTokenConfigured] = useState(false);
  const [oauthConfigured, setOauthConfigured] = useState(false);
  const [authSource, setAuthSource] = useState<"token" | "oauth" | null>(null);
  const [serverCallbackUrl, setServerCallbackUrl] = useState<string | null>(null);
  const [fileCount, setFileCount] = useState<number>(0);
  const [ghSessionToken, setGhSessionToken] = useState<string | null>(null);
  const [ghUser, setGhUser] = useState<GitHubUser | null>(null);
  const [repos, setRepos] = useState<GitHubRepo[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [ghMode, setGhMode] = useState<"create" | "existing">("create");
  const [newRepoName, setNewRepoName] = useState("bahivoice-khata");
  const [existingRepoName, setExistingRepoName] = useState("");
  const [isPrivate, setIsPrivate] = useState(true);
  const [commitMessage, setCommitMessage] = useState(
    "Upload BahiVoice Khata website source code"
  );
  const [ghConnecting, setGhConnecting] = useState(false);
  const [ghUploading, setGhUploading] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState<UploadResult | null>(null);
  const [copiedCallback, setCopiedCallback] = useState(false);

  const [downloadingZip, setDownloadingZip] = useState(false);

  // Owner Global WhatsApp & Text SMS Gateway state
  const [messagingStatus, setMessagingStatus] = useState<AdminMessagingStatus | null>(null);
  const [storageStatus, setStorageStatus] = useState<{
    mode: "cloud_kv" | "local_disk" | "vercel_ephemeral";
    persistent: boolean;
    label: string;
  } | null>(null);
  const [confirmDeleteShop, setConfirmDeleteShop] = useState<{
    mobile: string;
    shopName: string;
  } | null>(null);
  const [deletingShopMobile, setDeletingShopMobile] = useState<string | null>(null);
  const [globalWebhookInput, setGlobalWebhookInput] = useState("");
  const [savingGlobalWebhook, setSavingGlobalWebhook] = useState(false);
  const [testMobileInput, setTestMobileInput] = useState("");
  const [sendingTestMsg, setSendingTestMsg] = useState(false);
  const [messagingFeedback, setMessagingFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const clientCallbackUrl =
    serverCallbackUrl || `${window.location.origin}/auth/github/callback`;

  const adminHeaders = useCallback(
    (extra?: Record<string, string>, tokenOverride?: string): Record<string, string> => {
      const headers: Record<string, string> = {
        "X-Requested-With": "BahiVoice",
        ...(extra || {}),
      };
      const tok = tokenOverride || adminToken;
      if (tok) {
        headers.Authorization = `Bearer ${tok}`;
      }
      if (ghSessionToken) {
        headers["X-GitHub-Session"] = ghSessionToken;
      }
      return headers;
    },
    [adminToken, ghSessionToken]
  );

  const checkAuthStatus = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const res = await fetch("/api/admin/auth-status");
      if (res.ok) {
        const data = (await res.json()) as {
          configuredViaEnv?: boolean;
          claimed?: boolean;
        };
        setConfiguredViaEnv(Boolean(data.configuredViaEnv));
        setClaimed(Boolean(data.claimed));
      }
    } catch {
      setAuthError("Server se connection nahi ho paya.");
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  const loadRepos = useCallback(
    async (ghTokenOverride?: string) => {
      if (!adminToken) return;
      setLoadingRepos(true);
      try {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${adminToken}`,
          "X-Requested-With": "BahiVoice",
        };
        const effGh = ghTokenOverride || ghSessionToken;
        if (effGh) {
          headers["X-GitHub-Session"] = effGh;
        }
        const res = await fetch("/api/github/repos", {
          headers,
          credentials: "include",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { repos?: GitHubRepo[] };
        if (Array.isArray(data.repos)) {
          setRepos(data.repos);
          if (data.repos.length > 0) {
            setExistingRepoName((prev) => prev || data.repos![0].name);
          }
        }
      } catch {
        // ignore
      } finally {
        setLoadingRepos(false);
      }
    },
    [adminToken, ghSessionToken]
  );

  const loadAdminDashboard = useCallback(async () => {
    if (!adminToken) return;
    setLoadingOverview(true);
    setLoadingGhConfig(true);
    try {
      const [ovRes, cfgRes, sessRes] = await Promise.all([
        fetch("/api/admin/overview", { headers: adminHeaders() }),
        fetch("/api/github/config", { headers: adminHeaders() }),
        fetch("/api/github/session", {
          headers: adminHeaders(),
          credentials: "include",
        }),
      ]);

      if (ovRes.status === 401) {
        setAdminToken(null);
        return;
      }

      if (ovRes.ok) {
        const ov = (await ovRes.json()) as {
          stats: AdminStats;
          shops: AdminShopRow[];
          messagingStatus?: AdminMessagingStatus;
          globalWhatsappWebhookUrl?: string;
          storageStatus?: {
            mode: "cloud_kv" | "local_disk" | "vercel_ephemeral";
            persistent: boolean;
            label: string;
          };
        };
        setStats(ov.stats);
        setShops(ov.shops || []);
        if (ov.messagingStatus) {
          setMessagingStatus(ov.messagingStatus);
        }
        if (ov.storageStatus) {
          setStorageStatus(ov.storageStatus);
        }
        if (typeof ov.globalWhatsappWebhookUrl === "string") {
          setGlobalWebhookInput(ov.globalWhatsappWebhookUrl);
        }
      }

      if (cfgRes.ok) {
        const cfg = (await cfgRes.json()) as {
          tokenConfigured?: boolean;
          oauthConfigured?: boolean;
          defaultRepoName?: string;
          callbackUrl?: string | null;
          fileCount?: number;
        };
        setTokenConfigured(Boolean(cfg.tokenConfigured));
        setOauthConfigured(Boolean(cfg.oauthConfigured));
        if (cfg.defaultRepoName) {
          setNewRepoName((prev) =>
            prev === "bahivoice-khata" ? cfg.defaultRepoName! : prev
          );
        }
        setServerCallbackUrl(cfg.callbackUrl || null);
        setFileCount(cfg.fileCount || 0);
      }

      if (sessRes.ok) {
        const sess = (await sessRes.json()) as {
          connected?: boolean;
          authSource?: "token" | "oauth" | null;
          user?: GitHubUser | null;
          tokenError?: string;
        };
        if (sess.tokenError) {
          setGhError(sess.tokenError);
        }
        if (sess.connected && sess.user) {
          setAuthSource(sess.authSource || null);
          setGhUser(sess.user);
          loadRepos();
        } else {
          setAuthSource(null);
          setGhUser(null);
        }
      }
    } catch {
      setAdminNotice("Admin dashboard data load karne mein error aaya.");
    } finally {
      setLoadingOverview(false);
      setLoadingGhConfig(false);
    }
  }, [adminHeaders, adminToken, loadRepos]);

  useEffect(() => {
    if (adminToken) {
      loadAdminDashboard();
    }
  }, [adminToken, loadAdminDashboard]);

  // Listen for OAuth popup callback message
  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      const origin = event.origin || "";
      if (!origin.endsWith(".run.app") && !origin.includes("localhost")) {
        return;
      }
      const payload = event.data as
        | {
            type?: string;
            sessionToken?: string;
            user?: GitHubUser;
            error?: string;
          }
        | undefined;
      if (!payload || typeof payload.type !== "string") return;

      if (payload.type === "GITHUB_OAUTH_SUCCESS" && payload.user) {
        setGhConnecting(false);
        setGhError(null);
        if (payload.sessionToken) {
          setGhSessionToken(payload.sessionToken);
        }
        setAuthSource("oauth");
        setGhUser(payload.user);
        loadRepos(payload.sessionToken);
      } else if (payload.type === "GITHUB_OAUTH_ERROR") {
        setGhConnecting(false);
        setGhError(payload.error || "GitHub authorization fail ho gayi.");
      }
    }

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [loadRepos]);

  async function handleClaimAdmin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    if (passcodeInput.trim().length < 6) {
      setAuthError("Kam se kam 6 characters ka strong admin password banayein.");
      return;
    }
    if (passcodeInput !== confirmPasscodeInput) {
      setAuthError("Dono password match nahi ho rahe.");
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await fetch("/api/admin/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode: passcodeInput.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        adminToken?: string;
        error?: string;
      };
      if (!res.ok || !data.adminToken) {
        setAuthError(data.error || "Admin setup fail ho gaya.");
        return;
      }
      setClaimed(true);
      setPasscodeInput("");
      setConfirmPasscodeInput("");
      setAdminToken(data.adminToken);
    } catch {
      setAuthError("Network error while claiming admin access.");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    if (!passcodeInput) {
      setAuthError("Apna Owner Admin passcode daalein.");
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode: passcodeInput }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        adminToken?: string;
        error?: string;
      };
      if (!res.ok || !data.adminToken) {
        setAuthError(data.error || "Galat Admin passcode.");
        return;
      }
      setPasscodeInput("");
      setAdminToken(data.adminToken);
    } catch {
      setAuthError("Login karte waqt network error aaya.");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleAdminLogout() {
    try {
      await fetch("/api/admin/logout", {
        method: "POST",
        headers: adminHeaders(),
      });
    } catch {
      // ignore
    }
    setAdminToken(null);
    setGhSessionToken(null);
    setGhUser(null);
    setRepos([]);
    setUploadResult(null);
  }

  async function handleConnectGitHub() {
    setGhError(null);
    setGhConnecting(true);
    try {
      const res = await fetch("/api/github/auth-url", {
        headers: adminHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        setGhConnecting(false);
        setGhError(
          data.error ||
            "GitHub OAuth URL nahi mil paya. Settings > Secrets mein keys check karein."
        );
        return;
      }
      const popup = window.open(
        data.url,
        "github_oauth_popup",
        "width=620,height=720"
      );
      if (!popup) {
        setGhConnecting(false);
        setGhError("Popup block ho gaya hai. Browser mein popup allow karke retry karein.");
      }
    } catch {
      setGhConnecting(false);
      setGhError("GitHub connect karte waqt network error aaya.");
    }
  }

  async function handleDisconnectGitHub() {
    try {
      await fetch("/api/github/disconnect", {
        method: "POST",
        headers: adminHeaders(),
        credentials: "include",
      });
    } catch {
      // ignore
    }
    setGhSessionToken(null);
    setGhUser(null);
    setRepos([]);
    setUploadResult(null);
  }

  async function handleOneClickUpload() {
    setGhError(null);
    setUploadResult(null);
    const targetRepo = (
      ghMode === "create" ? newRepoName : existingRepoName
    ).trim();

    if (!/^[A-Za-z0-9._-]{1,100}$/.test(targetRepo)) {
      setGhError(
        "Repository name mein sirf letters, numbers, dot (.), underscore (_), ya hyphen (-) use karein."
      );
      return;
    }

    setGhUploading(true);
    try {
      const res = await fetch("/api/github/upload", {
        method: "POST",
        headers: adminHeaders({ "Content-Type": "application/json" }),
        credentials: "include",
        body: JSON.stringify({
          mode: ghMode,
          repoName: targetRepo,
          isPrivate,
          commitMessage,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as UploadResult & {
        error?: string;
      };
      if (!res.ok) {
        setGhError(data.error || "GitHub upload fail ho gaya.");
        return;
      }
      setUploadResult(data);
      loadRepos();
    } catch {
      setGhError("GitHub par code upload karte waqt network error aaya.");
    } finally {
      setGhUploading(false);
    }
  }

  async function handleActivateShopPlan(
    mobile: string,
    shopName: string,
    planId: "2m" | "4m" | "6m" | "12m"
  ) {
    setAdminNotice(null);
    setActivatingMobile(mobile);
    try {
      const res = await fetch("/api/admin/verify-shop-plan", {
        method: "POST",
        headers: adminHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ mobile, planId }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setAdminNotice(data.error || "Plan activate nahi ho paya.");
        return;
      }
      const planLabels: Record<"2m" | "4m" | "6m" | "12m", string> = {
        "2m": "2 Months (₹100)",
        "4m": "4 Months (₹200)",
        "6m": "6 Months (₹250)",
        "12m": "1 Year (₹500)",
      };
      setAdminNotice(`${shopName} (+91 ${mobile}) ka ${planLabels[planId]} plan activate ho gaya!`);
      await loadAdminDashboard();
    } catch {
      setAdminNotice("Plan activate karte waqt network error aaya.");
    } finally {
      setActivatingMobile(null);
    }
  }

  async function handleDeleteFakeShop(mobile: string, shopName: string) {
    setAdminNotice(null);
    setDeletingShopMobile(mobile);
    try {
      const res = await fetch("/api/admin/delete-shop", {
        method: "POST",
        headers: adminHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ mobile }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setAdminNotice(data.error || "Dukan remove nahi ho payi.");
        return;
      }
      setConfirmDeleteShop(null);
      setAdminNotice(`${shopName} (+91 ${mobile}) ko list se hata diya gaya.`);
      await loadAdminDashboard();
    } catch {
      setAdminNotice("Network error — dukan delete nahi ho payi.");
    } finally {
      setDeletingShopMobile(null);
    }
  }

  function handleCopyCallback() {
    navigator.clipboard?.writeText(clientCallbackUrl).then(() => {
      setCopiedCallback(true);
      setTimeout(() => setCopiedCallback(false), 2000);
    });
  }

  async function handleDownloadZip() {
    setGhError(null);
    setDownloadingZip(true);
    try {
      const res = await fetch("/api/admin/download-code.zip", {
        headers: adminHeaders(),
      });
      if (!res.ok) {
        setGhError("Website ZIP download nahi ho paya.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "bahivoice-khata-code.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setGhError("ZIP download karte waqt network error aaya.");
    } finally {
      setDownloadingZip(false);
    }
  }

  async function handleSaveGlobalWebhook(clearUrl = false) {
    setMessagingFeedback(null);
    setSavingGlobalWebhook(true);
    const nextUrl = clearUrl ? "" : globalWebhookInput.trim();
    try {
      const res = await fetch("/api/admin/messaging-config", {
        method: "POST",
        headers: adminHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ globalWhatsappWebhookUrl: nextUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        globalWhatsappWebhookUrl?: string;
        messagingStatus?: AdminMessagingStatus;
      };
      if (!res.ok) {
        setMessagingFeedback({
          ok: false,
          text: data.error || "Global WhatsApp gateway save nahi ho paya.",
        });
        return;
      }
      setGlobalWebhookInput(data.globalWhatsappWebhookUrl || "");
      if (data.messagingStatus) {
        setMessagingStatus(data.messagingStatus);
      }
      setMessagingFeedback({
        ok: true,
        text: clearUrl
          ? "Owner WhatsApp Bridge URL hata diya gaya."
          : "Global WhatsApp Bridge save ho gaya! Ab sabhi dukandaron ke liye auto-send chalega.",
      });
    } catch {
      setMessagingFeedback({
        ok: false,
        text: "Server se connect karte waqt network error aaya.",
      });
    } finally {
      setSavingGlobalWebhook(false);
    }
  }

  async function handleSendAdminTestMessage() {
    const clean = testMobileInput.replace(/\D/g, "").slice(-10);
    if (clean.length !== 10) {
      setMessagingFeedback({
        ok: false,
        text: "Test bhejne ke liye sahi 10-digit mobile number dalein.",
      });
      return;
    }
    setMessagingFeedback(null);
    setSendingTestMsg(true);
    try {
      const res = await fetch("/api/admin/messaging-test", {
        method: "POST",
        headers: adminHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ mobile: clean }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        autoSent?: boolean;
        channel?: "whatsapp" | "sms";
        provider?: string;
        warning?: string;
        messagingStatus?: AdminMessagingStatus;
      };
      if (data.messagingStatus) {
        setMessagingStatus(data.messagingStatus);
      }
      if (!res.ok) {
        setMessagingFeedback({
          ok: false,
          text: data.error || "Test message nahi bheja ja saka.",
        });
        return;
      }
      if (data.autoSent) {
        setMessagingFeedback({
          ok: true,
          text: `Test message +91 ${clean} par ${
            data.channel === "sms" ? "Text SMS" : "WhatsApp"
          } (${data.provider || "gateway"}) se send ho gaya!`,
        });
      } else {
        setMessagingFeedback({
          ok: false,
          text:
            data.warning ||
            "Abhi koi active WhatsApp Webhook ya Fast2SMS/Twilio gateway connected nahi hai.",
        });
      }
    } catch {
      setMessagingFeedback({
        ok: false,
        text: "Test message bhejte waqt network error aaya.",
      });
    } finally {
      setSendingTestMsg(false);
    }
  }

  const filteredShops = useMemo(() => {
    const q = shopSearch.trim().toLowerCase();
    if (!q) return shops;
    return shops.filter(
      (s) =>
        s.shopName.toLowerCase().includes(q) ||
        s.shopkeeperName.toLowerCase().includes(q) ||
        s.mobile.includes(q) ||
        (s.subscription.pendingUtr || "").toLowerCase().includes(q)
    );
  }, [shops, shopSearch]);

  const needsFirstRunClaim = !configuredViaEnv && !claimed;

  // 1. Admin Auth Gate (First-Run Claim OR Passcode Login)
  if (!adminToken) {
    return (
      <div className="relative z-10 min-h-screen flex flex-col justify-center px-4 py-8">
        <div className="w-full max-w-md mx-auto">
          <motion.div
            variants={ARC_MODAL_VARIANTS}
            initial="hidden"
            animate="visible"
            className="bg-[#FCFBF7]/96 border border-[#B9C9BC] rounded-2xl overflow-hidden shadow-xl shadow-[#173B2D]/15"
          >
            <div className="bg-[#173B2D] px-6 py-5 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h1 className="text-lg font-bold tracking-tight">
                    Owner Admin Panel
                  </h1>
                  <p className="text-xs text-emerald-100/90">
                    Sirf Admin ke liye · GitHub Push &amp; Plan Control
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onBackToApp}
                className="min-h-[38px] px-3 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold text-white flex items-center gap-1 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>App</span>
              </button>
            </div>

            <div className="p-6">
              {checkingAuth ? (
                <div className="py-10 flex flex-col items-center justify-center gap-2 text-[#173B2D]">
                  <Loader2 className="w-6 h-6 animate-spin" />
                  <p className="text-xs font-semibold">Checking admin security...</p>
                </div>
              ) : (
                <>
                  {authError && (
                    <div className="mb-4 rounded-xl bg-red-50 border border-red-300 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                      {authError}
                    </div>
                  )}

                  {needsFirstRunClaim ? (
                    <form onSubmit={handleClaimAdmin} className="space-y-4">
                      <div className="rounded-xl bg-[#E3EDE6] border border-[#B9C9BC] p-3.5 text-xs text-[#173B2D] space-y-1">
                        <p className="font-bold">First-Time Owner Setup</p>
                        <p className="leading-relaxed text-[#2C4A3E]">
                          Apna private Admin Password set karein (kam se kam 6 characters). Iske baad sirf isi password se aapka Admin Panel &amp; GitHub Upload khulega.
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#1E2E27] mb-1.5">
                          Create Owner Admin Password
                        </label>
                        <div className="relative">
                          <KeyRound className="w-4 h-4 text-[#4A554E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={passcodeInput}
                            onChange={(e) => setPasscodeInput(e.target.value)}
                            placeholder="Minimum 6 characters"
                            className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#B9C9BC] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#173B2D]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#1E2E27] mb-1.5">
                          Confirm Admin Password
                        </label>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-[#4A554E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={confirmPasscodeInput}
                            onChange={(e) => setConfirmPasscodeInput(e.target.value)}
                            placeholder="Re-enter password"
                            className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#B9C9BC] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#173B2D]"
                          />
                        </div>
                      </div>

                      <motion.button
                        type="submit"
                        disabled={authSubmitting}
                        whileHover={ANTICIPATION_HOVER}
                        whileTap={SQUASH_TAP}
                        className="w-full h-12 rounded-xl bg-[#D94E1F] hover:bg-[#B83E14] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md disabled:opacity-60 cursor-pointer"
                      >
                        {authSubmitting ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-4 h-4" />
                        )}
                        <span>
                          {authSubmitting
                            ? "Setting up..."
                            : "Save Password & Open Admin Panel"}
                        </span>
                      </motion.button>
                    </form>
                  ) : (
                    <form onSubmit={handleAdminLogin} className="space-y-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#1E2E27] mb-1.5">
                          Owner Admin Password
                        </label>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-[#4A554E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="password"
                            required
                            value={passcodeInput}
                            onChange={(e) => setPasscodeInput(e.target.value)}
                            placeholder="Enter your owner password"
                            className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#B9C9BC] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#173B2D]"
                          />
                        </div>
                      </div>

                      <motion.button
                        type="submit"
                        disabled={authSubmitting}
                        whileHover={ANTICIPATION_HOVER}
                        whileTap={SQUASH_TAP}
                        className="w-full h-12 rounded-xl bg-[#D94E1F] hover:bg-[#B83E14] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md disabled:opacity-60 cursor-pointer"
                      >
                        {authSubmitting ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <KeyRound className="w-4 h-4" />
                        )}
                        <span>{authSubmitting ? "Verifying..." : "Unlock Admin Panel"}</span>
                      </motion.button>
                    </form>
                  )}
                </>
              )}
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  // 2. Authenticated Owner Admin Dashboard
  return (
    <motion.div
      variants={POSE_STAGE_VARIANTS}
      initial="hidden"
      animate="visible"
      className="relative z-10 min-h-screen pb-14"
    >
      {/* Rich Forest Emerald Sticky Header */}
      <header className="sticky top-0 z-30 bg-[#173B2D] border-b border-[#0E281E] text-white shadow-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <motion.button
              type="button"
              whileTap={SQUASH_TAP}
              onClick={onBackToApp}
              className="min-h-[40px] px-2.5 rounded-xl bg-white/12 hover:bg-white/22 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Back to App</span>
            </motion.button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-white truncate flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>BahiVoice Owner Admin</span>
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <motion.button
              type="button"
              whileTap={SQUASH_TAP}
              onClick={loadAdminDashboard}
              disabled={loadingOverview}
              className="min-h-[38px] px-3 rounded-xl bg-white/12 hover:bg-white/22 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingOverview ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">Refresh</span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={SQUASH_TAP}
              onClick={handleAdminLogout}
              className="min-h-[38px] px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Lock</span>
            </motion.button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {adminNotice && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-xs font-semibold text-emerald-900 flex items-center gap-2 shadow-sm">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{adminNotice}</span>
          </div>
        )}

        {/* Top KPI Overview */}
        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white/[0.98] border border-[#B9C9BC] border-l-4 border-l-[#173B2D] rounded-2xl p-4 shadow-md shadow-[#173B2D]/8">
              <p className="text-[11px] font-semibold text-[#4A554E] flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5 text-[#173B2D]" />
                <span>Total Shops</span>
              </p>
              <p className="text-2xl font-bold font-mono text-[#173B2D] mt-1">
                {stats.totalShops}
              </p>
            </div>
            <div className="bg-white/[0.98] border border-[#B9C9BC] border-l-4 border-l-emerald-600 rounded-2xl p-4 shadow-md shadow-[#173B2D]/8">
              <p className="text-[11px] font-semibold text-[#4A554E] flex items-center gap-1.5">
                <Crown className="w-3.5 h-3.5 text-emerald-600" />
                <span>Active Paid Plans</span>
              </p>
              <p className="text-2xl font-bold font-mono text-emerald-700 mt-1">
                {stats.activePlans}
              </p>
            </div>
            <div className="bg-white/[0.98] border border-[#B9C9BC] border-l-4 border-l-[#D94E1F] rounded-2xl p-4 shadow-md shadow-[#173B2D]/8">
              <p className="text-[11px] font-semibold text-[#4A554E] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#D94E1F]" />
                <span>Pending UTR</span>
              </p>
              <p className="text-2xl font-bold font-mono text-[#D94E1F] mt-1">
                {stats.pendingUtrCount}
              </p>
            </div>
            <div className="bg-white/[0.98] border border-[#B9C9BC] border-l-4 border-l-slate-700 rounded-2xl p-4 shadow-md shadow-[#173B2D]/8">
              <p className="text-[11px] font-semibold text-[#4A554E] flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-700" />
                <span>Total Entries</span>
              </p>
              <p className="text-2xl font-bold font-mono text-slate-900 mt-1">
                {stats.totalEntries}
              </p>
            </div>
          </div>
        )}

        {storageStatus && (
          <div
            className={`rounded-2xl px-4 py-3 border text-xs flex items-start gap-2.5 shadow-sm ${
              storageStatus.persistent
                ? "bg-emerald-50/90 border-emerald-300 text-emerald-900"
                : "bg-amber-50 border-amber-300 text-amber-950"
            }`}
          >
            <Database className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="font-bold">{storageStatus.label}</p>
              {!storageStatus.persistent && (
                <p className="text-[11px] mt-0.5 leading-relaxed">
                  Vercel par har phone/device ke beech data hamesha save rakhne ke liye Vercel Project → Storage → Upstash Redis (KV) connect karein aur{" "}
                  <code className="font-mono font-bold">UPSTASH_REDIS_REST_URL</code> +{" "}
                  <code className="font-mono font-bold">UPSTASH_REDIS_REST_TOKEN</code> env vars add karein.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Global Auto WhatsApp & Text SMS Setup (Owner Once -> Works for ALL Shops) */}
        <section className="bg-white/[0.98] border border-[#B9C9BC] rounded-2xl overflow-hidden shadow-md shadow-[#173B2D]/8">
          <div className="px-5 py-3.5 bg-[#173B2D] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                <MessageSquare className="w-4 h-4 text-emerald-200" />
              </div>
              <div>
                <h2 className="text-sm font-bold">
                  Global Auto WhatsApp &amp; Text SMS (Sabhi Dukandaron Ke Liye)
                </h2>
                <p className="text-[11px] text-emerald-100/85">
                  Sirf aap (Owner) ek baar connect karein — kisi dukandar ko login nahi karna padega
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                  messagingStatus?.whatsappConfigured
                    ? "bg-emerald-500/25 text-emerald-100 border border-emerald-300/40"
                    : "bg-amber-500/20 text-amber-100 border border-amber-300/35"
                }`}
              >
                WhatsApp:{" "}
                {messagingStatus?.whatsappConfigured
                  ? `Active (${messagingStatus.whatsappProvider})`
                  : "Not Connected"}
              </span>
              <span
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                  messagingStatus?.smsConfigured
                    ? "bg-emerald-500/25 text-emerald-100 border border-emerald-300/40"
                    : "bg-white/10 text-emerald-100/80 border border-white/20"
                }`}
              >
                Text SMS:{" "}
                {messagingStatus?.smsConfigured
                  ? `Active (${messagingStatus.smsProvider})`
                  : "Env Key Needed"}
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-3.5">
            <p className="text-xs text-[#4A554E] leading-relaxed">
              Yahan apna ek central <span className="font-bold text-[#173B2D]">WhatsApp Bridge Webhook URL</span> (Ultramsg / Green-API / WATI) save karein, ya Vercel Env Vars mein{" "}
              <code className="font-mono font-bold text-[#1E2E27]">WHATSAPP_WEBHOOK_URL</code> /{" "}
              <code className="font-mono font-bold text-[#1E2E27]">FAST2SMS_API_KEY</code> daalein. Har dukandar ki entry par customer ko automatic receipt (dukaan ke naam + registered number ke saath) seedha jayega.
            </p>

            {messagingFeedback && (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold border ${
                  messagingFeedback.ok
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-amber-50 border-amber-300 text-amber-900"
                }`}
              >
                {messagingFeedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-7 space-y-1">
                <label className="block text-xs font-semibold text-[#1E2E27]">
                  Owner Global WhatsApp Bridge Webhook URL (Optional if Env Var Set)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={globalWebhookInput}
                    onChange={(e) => setGlobalWebhookInput(e.target.value)}
                    placeholder="https://api.ultramsg.com/instanceXXXX/messages/chat?token=..."
                    className="flex-1 h-10 px-3 rounded-xl border border-[#B9C9BC] bg-white text-xs text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#173B2D]"
                  />
                  <motion.button
                    type="button"
                    whileTap={SQUASH_TAP}
                    disabled={savingGlobalWebhook}
                    onClick={() => handleSaveGlobalWebhook(false)}
                    className="h-10 px-4 rounded-xl bg-[#173B2D] hover:bg-[#0F2A20] text-white text-xs font-bold shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {savingGlobalWebhook ? "Saving..." : "Save"}
                  </motion.button>
                  {globalWebhookInput.trim() && (
                    <button
                      type="button"
                      disabled={savingGlobalWebhook}
                      onClick={() => handleSaveGlobalWebhook(true)}
                      className="h-10 px-3 rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-red-50 text-xs font-semibold text-[#4A554E] hover:text-red-700 shrink-0 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="lg:col-span-5 space-y-1">
                <label className="block text-xs font-semibold text-[#1E2E27]">
                  Live Test Message Bhejkar Check Karein
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="tel"
                    maxLength={10}
                    value={testMobileInput}
                    onChange={(e) =>
                      setTestMobileInput(e.target.value.replace(/\D/g, "").slice(0, 10))
                    }
                    placeholder="10-digit mobile"
                    className="flex-1 h-10 px-3 rounded-xl border border-[#B9C9BC] bg-white text-xs font-mono text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#173B2D]"
                  />
                  <motion.button
                    type="button"
                    whileTap={SQUASH_TAP}
                    disabled={sendingTestMsg}
                    onClick={handleSendAdminTestMessage}
                    className="h-10 px-3.5 rounded-xl bg-[#D94E1F] hover:bg-[#B83E14] text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {sendingTestMsg ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>Test Send</span>
                  </motion.button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Section 1: Admin-Only 1-Click GitHub Website Upload */}
          <section className="lg:col-span-5 bg-white/[0.98] border border-[#B9C9BC] rounded-2xl overflow-hidden shadow-lg shadow-[#173B2D]/10">
            <div className="bg-[#173B2D] px-5 py-4 text-white flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                <FolderGit2 className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold">
                  1-Click GitHub Code Upload
                </h2>
                <p className="text-[11px] text-emerald-100/90">
                  {fileCount > 0
                    ? `${fileCount} website files ready (private data excluded)`
                    : "Admin-only full source push"}
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4">
              {ghError && (
                <div className="rounded-xl bg-red-50 border border-red-300 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  {ghError}
                </div>
              )}

              {loadingGhConfig ? (
                <div className="py-8 flex flex-col items-center gap-2 text-[#173B2D]">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <p className="text-xs font-medium">Checking GitHub status...</p>
                </div>
              ) : !ghUser ? (
                <div className="space-y-3">
                  <div className="rounded-xl bg-[#E3EDE6] border border-[#B9C9BC] p-3.5 space-y-2">
                    <p className="text-xs font-bold text-[#173B2D]">
                      GitHub Token se Connect Karein (Sabse Aasan)
                    </p>
                    <ol className="text-xs text-[#1E2E27] space-y-2 list-decimal list-inside">
                      <li>
                        Yahan click karke Classic Token banayein (
                        <code className="font-mono font-bold">repo</code> tick rahega):{" "}
                        <a
                          href="https://github.com/settings/tokens/new?description=BahiVoice-Khata&scopes=repo,read:user"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-bold text-[#D94E1F] underline inline-flex items-center gap-1"
                        >
                          Generate GitHub Token
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </li>
                      <li>
                        Token copy karke AI Studio ke{" "}
                        <span className="font-bold">Settings → Secrets</span> mein{" "}
                        <code className="font-mono font-bold">GITHUB_TOKEN</code> naam se save karein.
                      </li>
                      <li>
                        Niche{" "}
                        <span className="font-bold">Check &amp; Connect</span>{" "}
                        par click karein — turant 1-Click Upload chalu ho jayega!
                      </li>
                    </ol>
                  </div>

                  {tokenConfigured && (
                    <div className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-[11px] font-semibold text-amber-900">
                      GITHUB_TOKEN secret detect hua hai — verify karne ke liye niche button dabayein.
                    </div>
                  )}

                  <motion.button
                    type="button"
                    whileTap={SQUASH_TAP}
                    onClick={() => {
                      setGhError(null);
                      loadAdminDashboard();
                    }}
                    className="w-full h-11 rounded-xl bg-[#173B2D] hover:bg-[#0F2A20] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Token Add Kar Diya — Connect Karein</span>
                  </motion.button>

                  {oauthConfigured ? (
                    <motion.button
                      type="button"
                      disabled={ghConnecting}
                      whileHover={ANTICIPATION_HOVER}
                      whileTap={SQUASH_TAP}
                      onClick={handleConnectGitHub}
                      className="w-full h-10 rounded-xl border border-[#B9C9BC] bg-white hover:bg-[#F4F7F4] text-[#173B2D] text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                    >
                      {ghConnecting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <GitBranch className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {ghConnecting ? "Opening GitHub..." : "Ya GitHub OAuth se Connect Karein"}
                      </span>
                    </motion.button>
                  ) : (
                    <details className="rounded-xl border border-[#DCE2D9] bg-[#F8FAF7] px-3 py-2 text-[11px] text-[#4A554E]">
                      <summary className="font-semibold text-[#173B2D] cursor-pointer">
                        Optional: OAuth App se connect karna hai?
                      </summary>
                      <div className="mt-2 space-y-1.5">
                        <p>
                          <a
                            href="https://github.com/settings/developers"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-bold text-[#D94E1F] underline"
                          >
                            github.com/settings/developers
                          </a>{" "}
                          par <code className="font-mono">GITHUB_CLIENT_ID</code> &amp;{" "}
                          <code className="font-mono">GITHUB_CLIENT_SECRET</code> banayein.
                        </p>
                        <div className="flex items-center gap-1.5 bg-white border border-[#B9C9BC] rounded-lg px-2 py-1">
                          <code className="text-[10px] font-mono text-[#1E2E27] truncate flex-1">
                            {clientCallbackUrl}
                          </code>
                          <button
                            type="button"
                            onClick={handleCopyCallback}
                            className="px-2 py-0.5 rounded bg-[#E3EDE6] text-[#173B2D] text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            {copiedCallback ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </details>
                  )}
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="rounded-xl bg-[#E3EDE6] border border-[#B9C9BC] px-3 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {ghUser.avatarUrl ? (
                        <img
                          src={ghUser.avatarUrl}
                          alt={ghUser.login}
                          className="w-8 h-8 rounded-full border border-[#173B2D]/30 object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-[#173B2D] text-white flex items-center justify-center text-xs font-bold shrink-0">
                          {ghUser.login.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#1E2E27] truncate">
                          {ghUser.name || ghUser.login}
                        </p>
                        <p className="text-[11px] font-mono text-[#173B2D] truncate">
                          @{ghUser.login}
                        </p>
                      </div>
                    </div>
                    {authSource === "token" ? (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-100 border border-emerald-300 text-[10px] font-bold text-emerald-800 shrink-0">
                        Token Active
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleDisconnectGitHub}
                        className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-red-50 border border-[#B9C9BC] text-[11px] font-bold text-red-700 cursor-pointer"
                      >
                        Disconnect
                      </button>
                    )}
                  </div>

                  {uploadResult && (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-300 p-3.5 space-y-2">
                      <p className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>
                          Uploaded {uploadResult.filesUploaded} files to{" "}
                          {uploadResult.fullName}
                        </span>
                      </p>
                      <div className="flex items-center gap-2">
                        {isSafeGitHubUrl(uploadResult.repoUrl) && (
                          <a
                            href={uploadResult.repoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex-1 h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                          >
                            <span>Open Repo</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        {isSafeGitHubUrl(uploadResult.commitUrl) && (
                          <a
                            href={uploadResult.commitUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-9 px-3 rounded-lg bg-white border border-emerald-300 text-emerald-800 text-xs font-bold flex items-center gap-1"
                          >
                            <span>Commit</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#E3EDE6] border border-[#B9C9BC] rounded-xl">
                    <button
                      type="button"
                      onClick={() => setGhMode("create")}
                      className={`min-h-[36px] rounded-lg text-xs font-bold cursor-pointer ${
                        ghMode === "create"
                          ? "bg-[#173B2D] text-white shadow-xs"
                          : "text-[#2C4A3E]"
                      }`}
                    >
                      New / Auto Repo
                    </button>
                    <button
                      type="button"
                      onClick={() => setGhMode("existing")}
                      className={`min-h-[36px] rounded-lg text-xs font-bold cursor-pointer ${
                        ghMode === "existing"
                          ? "bg-[#173B2D] text-white shadow-xs"
                          : "text-[#2C4A3E]"
                      }`}
                    >
                      Existing Repo
                    </button>
                  </div>

                  {ghMode === "create" ? (
                    <div className="space-y-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-[#1E2E27] mb-1">
                          Repository Name
                        </label>
                        <input
                          type="text"
                          value={newRepoName}
                          onChange={(e) => setNewRepoName(e.target.value)}
                          className="w-full h-10 px-3 rounded-xl border border-[#B9C9BC] bg-white font-mono text-xs text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#173B2D]"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setIsPrivate(true)}
                          className={`h-10 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                            isPrivate
                              ? "bg-[#173B2D] border-[#173B2D] text-white"
                              : "bg-white border-[#B9C9BC] text-[#4A554E]"
                          }`}
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>Private</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsPrivate(false)}
                          className={`h-10 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                            !isPrivate
                              ? "bg-[#173B2D] border-[#173B2D] text-white"
                              : "bg-white border-[#B9C9BC] text-[#4A554E]"
                          }`}
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>Public</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-[#1E2E27]">
                          Select Repository
                        </label>
                        <button
                          type="button"
                          onClick={() => loadRepos()}
                          disabled={loadingRepos}
                          className="text-[11px] font-bold text-[#D94E1F] hover:underline cursor-pointer"
                        >
                          {loadingRepos ? "Loading..." : "Refresh"}
                        </button>
                      </div>
                      {repos.length > 0 ? (
                        <select
                          value={existingRepoName}
                          onChange={(e) => setExistingRepoName(e.target.value)}
                          className="w-full h-10 px-3 rounded-xl border border-[#B9C9BC] bg-white text-xs text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#173B2D]"
                        >
                          {repos.map((r) => (
                            <option key={r.fullName} value={r.name}>
                              {r.name} ({r.private ? "Private" : "Public"})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={existingRepoName}
                          onChange={(e) => setExistingRepoName(e.target.value)}
                          placeholder="Enter repository name"
                          className="w-full h-10 px-3 rounded-xl border border-[#B9C9BC] bg-white font-mono text-xs text-[#1E2E27]"
                        />
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-[#1E2E27] mb-1">
                      Commit Message
                    </label>
                    <input
                      type="text"
                      value={commitMessage}
                      onChange={(e) => setCommitMessage(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-[#B9C9BC] bg-white text-xs text-[#1E2E27]"
                    />
                  </div>

                  <motion.button
                    type="button"
                    disabled={ghUploading}
                    whileHover={!ghUploading ? ANTICIPATION_HOVER : undefined}
                    whileTap={!ghUploading ? SQUASH_TAP : undefined}
                    onClick={handleOneClickUpload}
                    className="w-full h-12 rounded-xl bg-[#D94E1F] hover:bg-[#B83E14] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md disabled:opacity-60 cursor-pointer"
                  >
                    {ghUploading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Uploading {fileCount} files...</span>
                      </>
                    ) : (
                      <>
                        <UploadCloud className="w-5 h-5" />
                        <span>1-Click Upload Code to GitHub</span>
                      </>
                    )}
                  </motion.button>
                </div>
              )}

              <div className="pt-3 border-t border-[#DCE2D9]">
                <motion.button
                  type="button"
                  disabled={downloadingZip}
                  whileTap={SQUASH_TAP}
                  onClick={handleDownloadZip}
                  className="w-full h-10 rounded-xl border border-[#B9C9BC] bg-[#EEF3EE] hover:bg-[#DFEAE1] text-[#173B2D] text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {downloadingZip ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>
                    {downloadingZip
                      ? "Preparing ZIP..."
                      : "Download Full Website Code (.zip)"}
                  </span>
                </motion.button>
              </div>
            </div>
          </section>

          {/* Section 2: Registered Shops & Plan Verifications */}
          <section className="lg:col-span-7 bg-white/[0.98] border border-[#B9C9BC] rounded-2xl overflow-hidden shadow-lg shadow-[#173B2D]/10">
            <div className="px-5 py-4 border-b border-[#DCE2D9] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F4F7F4]">
              <div>
                <h2 className="text-sm font-bold text-[#173B2D]">
                  Registered Shops &amp; Subscription Packs ({shops.length})
                </h2>
                <p className="text-[11px] text-[#4A554E]">
                  Pending UTR payments aur ₹100 / ₹200 / ₹250 / ₹500 packs yahan se verify karein
                </p>
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-[#4A554E] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={shopSearch}
                  onChange={(e) => setShopSearch(e.target.value)}
                  placeholder="Search shop, mobile, UTR..."
                  className="w-full h-9 pl-8 pr-3 rounded-xl border border-[#B9C9BC] bg-white text-xs text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#173B2D]"
                />
              </div>
            </div>

            <details className="border-b border-[#DCE2D9] bg-[#F8FAF7] px-5 py-3 text-xs text-[#1E2E27]">
              <summary className="font-bold text-[#173B2D] cursor-pointer flex items-center justify-between gap-2">
                <span>
                  Auto Payment Verification Kaise Kaam Karta Hai? (Bank: Kuldeep Singh · A/c 365810001978)
                </span>
                <span className="text-[10px] font-semibold text-[#D94E1F] shrink-0">
                  Guide Dekhein ▾
                </span>
              </summary>
              <div className="mt-2.5 space-y-2 text-[11px] text-[#4A554E] leading-relaxed">
                <div className="rounded-xl bg-white border border-[#DCE2D9] p-2.5 space-y-1">
                  <p className="font-bold text-[#173B2D]">
                    Settlement / Bank Transfer Details (Live in Payment Modal):
                  </p>
                  <p>
                    Account Holder: <span className="font-bold text-[#1E2E27]">Kuldeep Singh</span> ·
                    A/c: <span className="font-mono font-bold text-[#1E2E27]">365810001978</span> ·
                    IFSC: <span className="font-mono font-bold text-[#1E2E27]">BARB0SWAROO</span> (Bank of Baroda)
                  </p>
                </div>
                <p>
                  <span className="font-bold text-[#173B2D]">1. 100% Automatic (Razorpay):</span>{" "}
                  Razorpay mein apna Bank A/c (<code className="font-mono">365810001978</code>) jodein aur{" "}
                  <code className="font-mono font-bold">RAZORPAY_KEY_ID</code> +{" "}
                  <code className="font-mono font-bold">RAZORPAY_KEY_SECRET</code> Vercel Env Vars mein daalein. Har UPI/Card payment par plan aur PDF receipt turant auto-activate honge.
                </p>
                <p>
                  <span className="font-bold text-[#173B2D]">2. Personal QR / Bank Transfer Auto-Check:</span>{" "}
                  Direct QR ya Bank transfer par MacroDroid app se bank credit SMS ko{" "}
                  <code className="font-mono">/api/subscription/upi-webhook</code> par forward kar sakte hain, ya yahan neeche list se 1-Click <span className="font-bold">Activate</span> kar sakte hain.
                </p>
              </div>
            </details>

            {filteredShops.length === 0 ? (
              <div className="py-12 px-5 text-center text-xs text-[#4A554E]">
                No matching registered shops found.
              </div>
            ) : (
              <div className="divide-y divide-[#E6EBE2] max-h-[540px] overflow-y-auto">
                {filteredShops.map((s) => {
                  const isActive =
                    s.subscription.status === "ACTIVE" &&
                    s.subscription.expiresAt &&
                    new Date(s.subscription.expiresAt).getTime() > Date.now();
                  const isPending =
                    s.subscription.status === "PENDING_VERIFICATION";
                  const chosenPlanId =
                    selectedPlanByMobile[s.mobile] ||
                    s.subscription.pendingPlanId ||
                    s.subscription.planId ||
                    "2m";

                  return (
                    <div
                      key={s.mobile}
                      className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isPending ? "bg-amber-50/70" : ""
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-[#1E2E27]">
                            {s.shopName}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              isActive
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                : isPending
                                ? "bg-amber-100 text-amber-900 border border-amber-300"
                                : "bg-slate-100 text-slate-700 border border-slate-300"
                            }`}
                          >
                            {isActive
                              ? `ACTIVE · ₹${s.subscription.amountInr}`
                              : isPending
                              ? `UTR PENDING · ₹${s.subscription.amountInr}`
                              : `${s.totalEntriesCreated}/100 FREE`}
                          </span>
                        </div>
                        <p className="text-xs text-[#4A554E]">
                          {s.shopkeeperName} ·{" "}
                          <span className="font-mono font-semibold">
                            +91 {s.mobile}
                          </span>{" "}
                          · {s.customersCount} Customers · {s.transactionsCount} Entries
                        </p>
                        {s.subscription.pendingUtr && (
                          <p className="text-[11px] font-mono font-bold text-[#D94E1F]">
                            Submitted UTR: {s.subscription.pendingUtr} ({s.subscription.planName})
                          </p>
                        )}
                        {isActive && s.subscription.expiresAt && (
                          <p className="text-[11px] text-emerald-700 font-medium">
                            {s.subscription.planName} · Valid till{" "}
                            {new Date(s.subscription.expiresAt).toLocaleDateString(
                              "en-IN"
                            )}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap shrink-0">
                        <select
                          value={chosenPlanId}
                          onChange={(e) =>
                            setSelectedPlanByMobile((prev) => ({
                              ...prev,
                              [s.mobile]: e.target.value as "2m" | "4m" | "6m" | "12m",
                            }))
                          }
                          aria-label="Select plan pack"
                          className="h-10 px-2.5 rounded-xl border border-[#B9C9BC] bg-white text-xs font-semibold text-[#1E2E27]"
                        >
                          <option value="2m">2 Mo · ₹100</option>
                          <option value="4m">4 Mo · ₹200</option>
                          <option value="6m">6 Mo · ₹250</option>
                          <option value="12m">1 Yr · ₹500</option>
                        </select>
                        <motion.button
                          type="button"
                          whileTap={SQUASH_TAP}
                          disabled={activatingMobile === s.mobile}
                          onClick={() =>
                            handleActivateShopPlan(s.mobile, s.shopName, chosenPlanId)
                          }
                          className={`h-10 px-3.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60 ${
                            isPending
                              ? "bg-[#D94E1F] hover:bg-[#B83E14] text-white shadow-sm"
                              : "bg-[#173B2D] hover:bg-[#0F2A20] text-white"
                          }`}
                        >
                          {activatingMobile === s.mobile ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Crown className="w-3.5 h-3.5" />
                          )}
                          <span>{isActive ? "Extend" : "Activate"}</span>
                        </motion.button>
                        {s.mobile !== "9876543210" &&
                          (confirmDeleteShop?.mobile === s.mobile ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingShopMobile === s.mobile}
                                onClick={() => handleDeleteFakeShop(s.mobile, s.shopName)}
                                className="h-10 px-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                              >
                                {deletingShopMobile === s.mobile ? "Deleting..." : "Confirm"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteShop(null)}
                                className="h-10 px-2.5 rounded-xl border border-[#DCE2D9] bg-white text-[#4A554E] text-[11px] font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              title="Remove fake/test shop"
                              aria-label={`Delete ${s.shopName}`}
                              onClick={() =>
                                setConfirmDeleteShop({ mobile: s.mobile, shopName: s.shopName })
                              }
                              className="h-10 w-10 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 flex items-center justify-center cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </motion.div>
  );
};
