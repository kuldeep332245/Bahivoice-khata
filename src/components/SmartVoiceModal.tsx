import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Edit3,
  FileAudio,
  MapPin,
  Mic,
  RotateCcw,
  Send,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  Customer,
  EntryType,
  LanguageCode,
  Transaction,
  VoiceParseResult,
} from "../types/ledger";
import { startWavVoiceRecorder, WavRecorderHandle } from "../utils/audioRecorder";
import { LANGUAGE_OPTIONS, t } from "../utils/i18n";
import {
  extractSpokenCustomerId,
  findDuplicateCustomer,
  formatDateTimeReadable,
  formatINR,
  generateNextCustomerUniqueId,
  getCustomerBalance,
  matchCustomersByNameAndFather,
  normalizeMobile,
  parseVoiceCommandLocally,
} from "../utils/ledgerHelpers";
import {
  ANTICIPATION_HOVER,
  ARC_MODAL_VARIANTS,
  POSE_STAGE_VARIANTS,
  SQUASH_TAP,
  STAGED_BACKDROP,
} from "../utils/motionPresets";

interface SmartVoiceModalProps {
  language: LanguageCode;
  customers: Customer[];
  transactions: Transaction[];
  isOnline: boolean;
  onConfirmTransaction: (params: {
    customer: Customer;
    isNewCustomer?: boolean;
    type: EntryType;
    amount: number;
    narration: string;
    source: "VOICE";
  }) => void;
  onClose: () => void;
}

type VoiceStage =
  | "capture"
  | "processing"
  | "disambiguate"
  | "new_customer"
  | "confirm";

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const SAMPLE_VOICE_COMMANDS = [
  "Ramesh Kumar Chunilal ke 200 rupaye udhar",
  "1003 ke 400 rupaye jama",
  "Ramesh Kumar ke 150 rupaye udhar",
  "Vikram Joshi Harish ke 350 rupaye udhar",
];

export const SmartVoiceModal: React.FC<SmartVoiceModalProps> = ({
  language,
  customers,
  transactions,
  isOnline,
  onConfirmTransaction,
  onClose,
}) => {
  const [stage, setStage] = useState<VoiceStage>("capture");
  const [isListening, setIsListening] = useState(false);
  const [speechHeard, setSpeechHeard] = useState(false);
  const [micPermissionError, setMicPermissionError] = useState<string | null>(null);
  const [commandText, setCommandText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [parsed, setParsed] = useState<VoiceParseResult | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [isNewCustomerFlow, setIsNewCustomerFlow] = useState(false);

  // Editable confirmation fields
  const [editType, setEditType] = useState<EntryType>("UDHAAR");
  const [editAmount, setEditAmount] = useState<string>("");
  const [editNarration, setEditNarration] = useState<string>("");
  const [isEditing, setIsEditing] = useState(false);
  const [countdown, setCountdown] = useState<number>(5);
  const [countdownPaused, setCountdownPaused] = useState(false);

  // New customer quick creation fields
  const [newName, setNewName] = useState("");
  const [newFather, setNewFather] = useState("");
  const [newMobile, setNewMobile] = useState("");
  const [newAddress, setNewAddress] = useState("");
  const [duplicateExisting, setDuplicateExisting] = useState<Customer | null>(null);

  const wavRecorderRef = useRef<WavRecorderHandle | null>(null);
  const speechRecRef = useRef<SpeechRecognitionInstance | null>(null);
  const cancelledRef = useRef<boolean>(false);
  const stoppingRef = useRef<boolean>(false);
  const hasSpokenRef = useRef<boolean>(false);
  const speechTextRef = useRef<string>("");
  const noSpeechTimerRef = useRef<number | null>(null);
  const postSpeechTimerRef = useRef<number | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);

  const speechLocale =
    LANGUAGE_OPTIONS.find((l) => l.code === language)?.speechLocale || "hi-IN";

  useEffect(() => {
    startVoiceCapture();
    return () => {
      cancelledRef.current = true;
      cleanupCapture();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 5-second auto-confirm countdown on confirm stage
  useEffect(() => {
    if (stage !== "confirm" || countdownPaused || isEditing) return;
    if (countdown <= 0) {
      finalizeEntry();
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdown((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, countdown, countdownPaused, isEditing]);

  function cleanupCapture() {
    if (noSpeechTimerRef.current) {
      window.clearTimeout(noSpeechTimerRef.current);
      noSpeechTimerRef.current = null;
    }
    if (postSpeechTimerRef.current) {
      window.clearTimeout(postSpeechTimerRef.current);
      postSpeechTimerRef.current = null;
    }
    try {
      wavRecorderRef.current?.cancel();
    } catch {
      // ignore
    }
    wavRecorderRef.current = null;
    try {
      speechRecRef.current?.stop();
    } catch {
      // ignore
    }
    speechRecRef.current = null;
  }

  function handleNoSpeechAutoClose() {
    if (cancelledRef.current || stoppingRef.current) return;
    cancelledRef.current = true;
    cleanupCapture();
    setIsListening(false);
    setSpeechHeard(false);
    onClose();
  }

  function startSpeechRecognitionFallback(): boolean {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return false;

    try {
      const rec = new SpeechRec();
      rec.lang = speechLocale;
      rec.interimResults = true;
      rec.continuous = false;
      let errored = false;

      // Strict 3-second no-speech auto-off for SpeechRecognition
      noSpeechTimerRef.current = window.setTimeout(() => {
        if (!hasSpokenRef.current && !cancelledRef.current) {
          handleNoSpeechAutoClose();
        }
      }, 3000);

      rec.onresult = (event) => {
        let full = "";
        for (let i = 0; i < event.results.length; i++) {
          full += event.results[i][0].transcript + " ";
        }
        const trimmed = full.trim();
        if (trimmed) {
          hasSpokenRef.current = true;
          setSpeechHeard(true);
          if (noSpeechTimerRef.current) {
            window.clearTimeout(noSpeechTimerRef.current);
            noSpeechTimerRef.current = null;
          }
          if (postSpeechTimerRef.current) {
            window.clearTimeout(postSpeechTimerRef.current);
          }
          postSpeechTimerRef.current = window.setTimeout(() => {
            if (!cancelledRef.current && !stoppingRef.current) {
              stopAndAnalyze();
            }
          }, 900);
        }
        speechTextRef.current = trimmed;
        setCommandText(trimmed);
      };

      rec.onerror = (ev) => {
        errored = true;
        speechRecRef.current = null;
        if (noSpeechTimerRef.current) {
          window.clearTimeout(noSpeechTimerRef.current);
          noSpeechTimerRef.current = null;
        }
        if (cancelledRef.current) return;
        setIsListening(false);
        if (ev.error === "no-speech") {
          handleNoSpeechAutoClose();
        } else if (
          !hasSpokenRef.current &&
          (ev.error === "network" ||
            ev.error === "service-not-allowed" ||
            ev.error === "language-not-supported" ||
            ev.error === "audio-capture")
        ) {
          startWavCaptureOnly();
        } else if (ev.error !== "aborted") {
          setMicPermissionError(
            "Microphone blocked ya unavailable hai. Browser mic allow karein ya neeche type karke entry karein."
          );
        }
      };

      rec.onend = () => {
        speechRecRef.current = null;
        if (cancelledRef.current || errored || stoppingRef.current) return;
        setIsListening(false);
        const spoken = speechTextRef.current.trim();
        if (spoken) {
          analyzeCommand(spoken);
        } else {
          handleNoSpeechAutoClose();
        }
      };

      speechRecRef.current = rec;
      rec.start();
      setIsListening(true);
      return true;
    } catch {
      return false;
    }
  }

  async function startWavCaptureOnly(): Promise<boolean> {
    if (isOnline && typeof navigator.mediaDevices?.getUserMedia === "function") {
      try {
        const handle = await startWavVoiceRecorder({
          noSpeechTimeoutMs: 3000,
          trailingSilenceMs: 750,
          maxDurationMs: 12000,
          onSpeechDetected: () => {
            hasSpokenRef.current = true;
            setSpeechHeard(true);
          },
          onNoSpeechTimeout: () => {
            wavRecorderRef.current = null;
            handleNoSpeechAutoClose();
          },
          onAutoSilenceStop: () => {
            stopAndAnalyze();
          },
        });
        if (cancelledRef.current) {
          handle.cancel();
          return false;
        }
        wavRecorderRef.current = handle;
        setIsListening(true);
        setMicPermissionError(null);
        return true;
      } catch {
        // ignore
      }
    }
    setIsListening(false);
    setMicPermissionError(
      !isOnline
        ? "Offline mode mein mic speech unavailable hai. Neeche command type karein."
        : "Microphone access blocked hai. Browser settings mein mic allow karein, ya neeche type/audio upload karein."
    );
    return false;
  }

  async function startVoiceCapture() {
    cleanupCapture();
    setError(null);
    setMicPermissionError(null);
    cancelledRef.current = false;
    stoppingRef.current = false;
    hasSpokenRef.current = false;
    setSpeechHeard(false);
    speechTextRef.current = "";

    const inIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

    // Top-level browser (e.g. Vercel / Android Chrome): prefer instant browser SpeechRecognition when available
    if (!inIframe && startSpeechRecognitionFallback()) {
      return;
    }

    // Fast 8kHz WAV capture + single-call Gemini audio parsing
    if (await startWavCaptureOnly()) {
      return;
    }

    if (inIframe && startSpeechRecognitionFallback()) {
      return;
    }
  }

  function handleMicButtonTap() {
    if (!isListening) {
      startVoiceCapture();
      return;
    }
    if (!hasSpokenRef.current && !speechTextRef.current.trim()) {
      // User tapped active mic before speaking -> cleanly turn mic OFF
      cancelledRef.current = true;
      cleanupCapture();
      setIsListening(false);
      setSpeechHeard(false);
      return;
    }
    stopAndAnalyze();
  }

  function stopMicSilentlyForTyping() {
    if (!isListening) return;
    cancelledRef.current = true;
    cleanupCapture();
    setIsListening(false);
    setSpeechHeard(false);
  }

  async function stopAndAnalyze() {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    setIsListening(false);

    if (noSpeechTimerRef.current) {
      window.clearTimeout(noSpeechTimerRef.current);
      noSpeechTimerRef.current = null;
    }
    if (postSpeechTimerRef.current) {
      window.clearTimeout(postSpeechTimerRef.current);
      postSpeechTimerRef.current = null;
    }

    if (speechRecRef.current) {
      const rec = speechRecRef.current;
      speechRecRef.current = null;
      try {
        rec.stop();
      } catch {
        // ignore
      }
      if (!speechTextRef.current.trim() && !commandText.trim()) {
        await new Promise((r) => window.setTimeout(r, 300));
      }
      const spoken = speechTextRef.current.trim() || commandText.trim();
      if (spoken) {
        await analyzeCommand(spoken);
      } else {
        stoppingRef.current = false;
        setError("Kuch sunai nahi diya — mic par tap karke dobara bolein ya neeche likhein.");
      }
      return;
    }

    if (wavRecorderRef.current) {
      const handle = wavRecorderRef.current;
      wavRecorderRef.current = null;
      try {
        const { blob, durationSec, peakLevel, speechDetected } = await handle.stop();
        if (durationSec < 0.25 || blob.size < 1200 || (!speechDetected && peakLevel < 0.0015)) {
          stoppingRef.current = false;
          setError("Awaz record nahi hui — mic par tap karke saaf bolein ya neeche type karein.");
          return;
        }
        await analyzeAudioBlob(blob, "audio/wav");
      } catch {
        stoppingRef.current = false;
        setError("Voice capture nahi ho paya. Dobara koshish karein ya neeche likhein.");
      }
    } else {
      stoppingRef.current = false;
    }
  }

  async function handleAudioFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await analyzeAudioBlob(file, file.type || "audio/mp3");
  }

  async function analyzeAudioBlob(blob: Blob, rawMimeType: string) {
    setError(null);
    setStage("processing");
    try {
      const base64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Could not read audio file."));
        reader.onload = () => {
          const result = String(reader.result || "");
          resolve(result.split(",")[1] || "");
        };
        reader.readAsDataURL(blob);
      });

      if (!isOnline) {
        setStage("capture");
        stoppingRef.current = false;
        setError(
          "You are offline. Type your command below to save offline."
        );
        return;
      }

      const buildVoiceCandidatePayload = (hintText?: string) => {
        if (customers.length <= 120) {
          return customers.map((c) => ({
            id: c.id,
            uniqueId: c.uniqueId,
            name: c.name,
            fatherName: c.fatherName,
            balance: 0,
          }));
        }
        const hintTokens = (hintText || "")
          .toLowerCase()
          .split(/\s+/)
          .filter((w) => w.length >= 2);
        const picked: typeof customers = [];
        const seen = new Set<string>();
        if (hintTokens.length > 0) {
          for (const c of customers) {
            const hay = `${c.uniqueId} ${c.name} ${c.fatherName}`.toLowerCase();
            if (hintTokens.some((tok) => hay.includes(tok))) {
              picked.push(c);
              seen.add(c.id);
              if (picked.length >= 100) break;
            }
          }
        }
        for (let i = customers.length - 1; i >= 0 && picked.length < 120; i--) {
          if (!seen.has(customers[i].id)) {
            picked.push(customers[i]);
            seen.add(customers[i].id);
          }
        }
        return picked.map((c) => ({
          id: c.id,
          uniqueId: c.uniqueId,
          name: c.name,
          fatherName: c.fatherName,
          balance: 0,
        }));
      };

      const cleanMime = rawMimeType.split(";")[0].trim() || "audio/wav";
      const res = await fetch("/api/voice/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(22000),
        body: JSON.stringify({
          audioBase64: base64,
          mimeType: cleanMime,
          language,
          customers: buildVoiceCandidatePayload(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Could not understand voice audio.");
      }
      handleParsedResult(json.parsed as VoiceParseResult);
    } catch (err: unknown) {
      setStage("capture");
      stoppingRef.current = false;
      const isTimeout = err instanceof Error && err.name === "TimeoutError";
      setError(
        isTimeout
          ? "Voice processing timeout ho gaya — kripya dobara chhota command bolein ya neeche type karein."
          : err instanceof Error
          ? err.message
          : "Could not process voice recording. Please try speaking again or type below."
      );
    }
  }

  async function analyzeCommand(textToParse: string) {
    const clean = textToParse.trim();
    if (!clean) {
      setError("Please speak or type a ledger command.");
      return;
    }

    cancelledRef.current = true;
    cleanupCapture();
    setIsListening(false);
    setError(null);
    setStage("processing");

    try {
      const localParsed = parseVoiceCommandLocally(clean, customers);
      if (
        !isOnline ||
        (localParsed.matchStatus === "EXACT" &&
          localParsed.matchedCustomerIds.length === 1 &&
          localParsed.amount > 0)
      ) {
        handleParsedResult(localParsed);
        return;
      }

      const hintTokens = clean
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 2);
      const compactCandidates =
        customers.length <= 120
          ? customers
          : [
              ...customers
                .filter((c) => {
                  const hay = `${c.uniqueId} ${c.name} ${c.fatherName}`.toLowerCase();
                  return hintTokens.some((tok) => hay.includes(tok));
                })
                .slice(0, 100),
              ...customers.slice(-40),
            ].slice(0, 120);

      const res = await fetch("/api/voice/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          transcript: clean,
          language,
          customers: compactCandidates.map((c) => ({
            id: c.id,
            uniqueId: c.uniqueId,
            name: c.name,
            fatherName: c.fatherName,
            balance: 0,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Voice parser error.");
      }
      handleParsedResult(json.parsed as VoiceParseResult);
    } catch {
      const fallback = parseVoiceCommandLocally(clean, customers);
      handleParsedResult(fallback);
    }
  }

  function handleParsedResult(rawResult: VoiceParseResult) {
    // Reconcile against FULL customer list (supports 20,000+ customers seamlessly)
    let result = rawResult;
    if (result.matchedCustomerIds.length === 0) {
      const fullIdHit = result.transcript
        ? extractSpokenCustomerId(result.transcript, customers)
        : null;
      if (fullIdHit) {
        result = {
          ...result,
          customerName: fullIdHit.customer.name,
          fatherName: fullIdHit.customer.fatherName,
          customerUniqueId: fullIdHit.customer.uniqueId,
          matchedCustomerIds: [fullIdHit.customer.id],
          matchStatus: "EXACT",
          matchedBy: "ID",
          confidence: result.amount > 0 ? "HIGH" : "MEDIUM",
        };
      } else if (result.customerName.trim()) {
        const fullMatch = matchCustomersByNameAndFather(
          customers,
          result.customerName,
          result.fatherName
        );
        if (fullMatch.matchedIds.length > 0) {
          result = {
            ...result,
            matchedCustomerIds: fullMatch.matchedIds,
            matchStatus: fullMatch.matchStatus,
            matchedBy: fullMatch.matchedBy,
            confidence:
              fullMatch.matchedBy === "NAME_FATHER" && result.amount > 0
                ? "HIGH"
                : "MEDIUM",
          };
        }
      }
    }

    if (
      (!result.transcript.trim() && !result.customerName.trim() && result.amount <= 0) ||
      (result.amount <= 0 && result.matchedCustomerIds.length === 0)
    ) {
      setStage("capture");
      stoppingRef.current = false;
      setError("Saaf entry sunai nahi di — mic ke paas bolein ya neeche type karein.");
      return;
    }

    setParsed(result);
    setEditType(result.type);
    setEditAmount(result.amount > 0 ? String(result.amount) : "");
    setEditNarration(result.narration || "");
    setIsEditing(result.amount <= 0);
    setCountdown(5);
    setCountdownPaused(result.amount <= 0);

    const matched = result.matchedCustomerIds
      .map((id) => customers.find((c) => c.id === id))
      .filter((c): c is Customer => Boolean(c));

    if (matched.length === 1 && matched[0].blocked) {
      setStage("capture");
      stoppingRef.current = false;
      setError(
        `${matched[0].name} (${matched[0].uniqueId}) block hai. Entry karne ke liye All Customers se Unblock karein.`
      );
      return;
    }

    if (matched.length === 1 && result.amount > 0) {
      const strictVerified =
        result.matchedBy === "ID" ||
        result.matchedBy === "NAME_FATHER" ||
        (result.matchedBy === undefined && result.confidence === "HIGH");

      if (strictVerified) {
        onConfirmTransaction({
          customer: matched[0],
          isNewCustomer: false,
          type: result.type,
          amount: result.amount,
          narration: result.narration?.trim() || "Voice entry",
          source: "VOICE",
        });
        return;
      }

      // Father name was not spoken -> pause on confirm card so user verifies Father Name
      setSelectedCustomer(matched[0]);
      setIsNewCustomerFlow(false);
      setCountdownPaused(true);
      setStage("confirm");
      return;
    }

    if (matched.length === 1) {
      setSelectedCustomer(matched[0]);
      setIsNewCustomerFlow(false);
      setCountdownPaused(result.matchedBy === "NAME_ONLY");
      setStage("confirm");
    } else if (matched.length > 1) {
      setStage("disambiguate");
    } else {
      setNewName(result.customerName || "");
      setNewFather(result.fatherName || "");
      setNewMobile("");
      setNewAddress("");
      setDuplicateExisting(null);
      setStage("new_customer");
    }
  }

  function handleCreateQuickCustomer(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDuplicateExisting(null);
    const cleanName = newName.trim();
    const cleanFather = newFather.trim();
    const digits = newMobile.replace(/\D/g, "");
    const cleanMobile = digits ? normalizeMobile(digits) : "";
    const cleanAddress = newAddress.trim().slice(0, 180);

    if (!cleanName) {
      setError("Customer Name is required.");
      return;
    }
    if (!cleanFather) {
      setError("Father's Name dalna zaroori hai taaki duplicate ya galat entry na ho.");
      return;
    }
    if (cleanMobile && cleanMobile.length !== 10) {
      setError("Please enter a valid 10-digit mobile number or leave it blank.");
      return;
    }

    const dup = findDuplicateCustomer(customers, cleanName, cleanFather, cleanMobile);
    if (dup) {
      setDuplicateExisting(dup);
      setError(
        `Yeh customer pehle se add hai: ${dup.name} (S/o ${dup.fatherName} · ${dup.uniqueId}). Duplicate customer add nahi ho sakta.`
      );
      return;
    }

    const newCustomer: Customer = {
      id: `cust-${Date.now()}`,
      uniqueId: generateNextCustomerUniqueId(customers),
      name: cleanName,
      fatherName: cleanFather,
      mobile: cleanMobile,
      ...(cleanAddress ? { address: cleanAddress } : {}),
      createdAt: new Date().toISOString(),
    };

    const amt = Number(editAmount);
    if (amt > 0) {
      onConfirmTransaction({
        customer: newCustomer,
        isNewCustomer: true,
        type: editType,
        amount: amt,
        narration: editNarration.trim() || "Voice entry",
        source: "VOICE",
      });
      return;
    }

    setSelectedCustomer(newCustomer);
    setIsNewCustomerFlow(true);
    setCountdown(5);
    setCountdownPaused(false);
    setStage("confirm");
  }

  function finalizeEntry() {
    if (!selectedCustomer) return;
    const amt = Number(editAmount);
    if (!amt || amt <= 0) {
      setCountdownPaused(true);
      setIsEditing(true);
      setError("Please enter a valid amount greater than ₹0.");
      return;
    }

    onConfirmTransaction({
      customer: selectedCustomer,
      isNewCustomer: isNewCustomerFlow,
      type: editType,
      amount: amt,
      narration: editNarration.trim() || "Voice entry",
      source: "VOICE",
    });
  }

  const candidateCustomers =
    parsed?.matchedCustomerIds
      .map((id) => customers.find((c) => c.id === id))
      .filter((c): c is Customer => Boolean(c)) || [];

  const oldBalance = selectedCustomer
    ? getCustomerBalance(selectedCustomer.id, transactions)
    : 0;
  const numericAmount = Number(editAmount) || 0;
  const projectedBalance =
    editType === "UDHAAR"
      ? oldBalance + numericAmount
      : oldBalance - numericAmount;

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
        className="w-full max-w-md bg-[#FCFBF7] rounded-t-3xl sm:rounded-2xl border border-[#DCE2D9] p-6 shadow-2xl max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <motion.div
              animate={isListening ? { rotate: [0, -6, 6, 0] } : { rotate: 0 }}
              transition={{ repeat: isListening ? Infinity : 0, duration: 1.4 }}
              className="w-9 h-9 rounded-xl bg-[#E8EFE9] border border-[#C6D4C8] text-[#2C4A3E] flex items-center justify-center"
            >
              <Mic className="w-5 h-5" />
            </motion.div>
            <div>
              <h2 className="text-base font-bold text-[#1E2E27]">
                {t(language, "voiceEntry")}
              </h2>
              <p className="text-xs text-[#68736C]">
                Hindi, Hinglish, English &amp; Regional
              </p>
            </div>
          </div>
          <motion.button
            type="button"
            whileTap={SQUASH_TAP}
            onClick={() => {
              cancelledRef.current = true;
              cleanupCapture();
              onClose();
            }}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#F4F3EC] text-[#4A554E] hover:bg-[#E8EFE9] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </motion.button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700 animate-anticipation-pop">
            {error}
          </div>
        )}

        {micPermissionError && !error && (
          <div className="mb-4 rounded-xl bg-[#FAF0EA] border border-[#E9C8B6] px-3.5 py-2.5 text-xs font-medium text-[#9A3D17] animate-anticipation-pop">
            {micPermissionError}
          </div>
        )}

        <AnimatePresence mode="wait">
        {stage === "capture" && (
          <motion.div
            key="voice-capture"
            variants={POSE_STAGE_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="space-y-4"
          >
            <div className="rounded-2xl bg-[#EAECE4] border border-[#DCE2D9] p-6 text-center">
              <div className="relative inline-flex items-center justify-center my-1">
                <button
                  type="button"
                  onClick={handleMicButtonTap}
                  aria-label={isListening ? "Finish speaking" : "Start listening"}
                  className={`relative z-10 w-20 h-20 rounded-full flex items-center justify-center shadow-lg cursor-pointer transition-colors ${
                    isListening
                      ? "bg-[#C25224] text-white ring-8 ring-[#C25224]/25"
                      : "bg-[#FCFBF7] text-[#2C4A3E] border-2 border-[#C6D4C8] hover:bg-[#E8EFE9]"
                  }`}
                >
                  <Mic className="w-8 h-8" />
                </button>
              </div>

              <p className="mt-4 text-sm font-bold text-[#1E2E27]">
                {isListening
                  ? speechHeard
                    ? "Awaz sun rahe hain... bolte rahein"
                    : t(language, "listening")
                  : "Tap Mic to Speak"}
              </p>
              <p className="mt-1 text-xs text-[#4A554E]">
                {isListening && !speechHeard
                  ? "3 second tak na bolne par mic apne aap band ho jayega"
                  : t(language, "speakCommandHint")}
              </p>

              {isListening && (
                <motion.button
                  type="button"
                  whileTap={SQUASH_TAP}
                  onClick={handleMicButtonTap}
                  className="mt-3 px-4 py-2 rounded-xl bg-[#FCFBF7] hover:bg-[#E8EFE9] border border-[#DCE2D9] text-[#1E2E27] text-xs font-semibold cursor-pointer"
                >
                  {speechHeard ? "Done Speaking" : "Turn Off Mic"}
                </motion.button>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                stopMicSilentlyForTyping();
                analyzeCommand(commandText);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={commandText}
                onFocus={stopMicSilentlyForTyping}
                onChange={(e) => {
                  stopMicSilentlyForTyping();
                  setCommandText(e.target.value);
                }}
                placeholder="Type or speak: Ramesh Kumar Chunilal ke 200 udhar"
                className="flex-1 h-12 px-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
              <motion.button
                type="submit"
                whileTap={SQUASH_TAP}
                aria-label="Parse voice command"
                className="h-12 px-4 rounded-xl bg-[#C25224] hover:bg-[#A6421B] text-white font-semibold text-sm flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </motion.button>
            </form>

            <div>
              <input
                ref={audioFileInputRef}
                type="file"
                accept="audio/*"
                onChange={handleAudioFileUpload}
                className="hidden"
              />
              <motion.button
                type="button"
                whileTap={SQUASH_TAP}
                onClick={() => {
                  stopMicSilentlyForTyping();
                  audioFileInputRef.current?.click();
                }}
                className="w-full h-11 rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-[#1E2E27] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileAudio className="w-4 h-4 text-[#2C4A3E]" />
                <span>Upload Audio Voice Note</span>
              </motion.button>
            </div>

            <div>
              <p className="text-xs font-semibold text-[#68736C] mb-2">
                Quick Voice Examples (Tap to test):
              </p>
              <div className="space-y-1.5">
                {SAMPLE_VOICE_COMMANDS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => {
                      setCommandText(sample);
                      analyzeCommand(sample);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-xs font-medium text-[#1E2E27] transition-colors cursor-pointer"
                  >
                    &ldquo;{sample}&rdquo;
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {stage === "processing" && (
          <motion.div
            key="voice-processing"
            variants={POSE_STAGE_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="py-10 text-center space-y-3"
          >
            <div className="w-12 h-12 rounded-full border-4 border-[#E8EFE9] border-t-[#C25224] animate-spin mx-auto" />
            <p className="text-sm font-semibold text-[#1E2E27]">
              Understanding voice entry...
            </p>
            {commandText && (
              <p className="text-xs text-[#68736C]">&ldquo;{commandText}&rdquo;</p>
            )}
          </motion.div>
        )}

        {stage === "disambiguate" && parsed && (
          <motion.div
            key="voice-disambiguate"
            variants={POSE_STAGE_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="space-y-4"
          >
            <div className="rounded-xl bg-[#E8EFE9] border border-[#C6D4C8] px-3.5 py-2.5 text-xs text-[#2C4A3E]">
              <div className="font-semibold flex items-center gap-1.5">
                <Users className="w-4 h-4" />
                <span>{t(language, "selectMatchingCustomer")}</span>
              </div>
              <p className="mt-0.5">
                Heard: &ldquo;{parsed.transcript}&rdquo; ({formatINR(parsed.amount)}{" "}
                {parsed.type})
              </p>
            </div>

            <div className="space-y-2">
              {candidateCustomers.map((c) => {
                const bal = getCustomerBalance(c.id, transactions);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedCustomer(c);
                      setIsNewCustomerFlow(false);
                      setCountdown(5);
                      setCountdownPaused(false);
                      setStage("confirm");
                    }}
                    className="w-full p-3.5 rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-left flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#1E2E27]">{c.name}</p>
                      <p className="text-xs text-[#4A554E] mt-0.5">
                        {t(language, "fatherPrefix")} {c.fatherName} ·{" "}
                        <span className="font-mono">{c.uniqueId}</span>
                      </p>
                    </div>
                    <div className="text-right">
                      <p
                        className={`text-sm font-mono font-bold tabular-nums ${
                          bal > 0
                            ? "text-red-600"
                            : bal < 0
                            ? "text-green-600"
                            : "text-[#4A554E]"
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
                            : "text-[#68736C]"
                        }`}
                      >
                        {bal > 0
                          ? t(language, "due")
                          : bal < 0
                          ? t(language, "advance")
                          : t(language, "settled")}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setNewName(parsed.customerName || "");
                setNewFather(parsed.fatherName || "");
                setNewAddress("");
                setStage("new_customer");
              }}
              className="w-full min-h-[44px] rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-xs font-semibold text-[#1E2E27] cursor-pointer"
            >
              None of these — Create New Customer
            </button>
          </motion.div>
        )}

        {stage === "new_customer" && parsed && (
          <motion.form
            key="voice-new-customer"
            variants={POSE_STAGE_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            onSubmit={handleCreateQuickCustomer}
            className="space-y-4"
          >
            <div className="rounded-xl bg-[#E8EFE9] border border-[#C6D4C8] px-3.5 py-2.5 text-xs text-[#1E2E27]">
              <div className="font-semibold flex items-center gap-1.5 text-[#2C4A3E]">
                <UserPlus className="w-4 h-4" />
                <span>{t(language, "newCustomerDetected")}</span>
              </div>
              <p className="mt-0.5 text-[#4A554E]">
                Heard: &ldquo;{parsed.transcript}&rdquo; ({formatINR(parsed.amount)}{" "}
                {parsed.type})
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4A554E] mb-1">
                {t(language, "customerName")}
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4A554E] mb-1">
                {t(language, "fatherName")}
              </label>
              <input
                type="text"
                value={newFather}
                onChange={(e) => setNewFather(e.target.value)}
                placeholder="Father's name (recommended)"
                className="w-full h-11 px-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4A554E] mb-1">
                {t(language, "mobileNumber")} (Optional for WhatsApp)
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3.5 text-sm font-semibold text-[#68736C]">
                  +91
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={newMobile.replace(/\D/g, "").slice(0, 10)}
                  onChange={(e) => setNewMobile(e.target.value)}
                  placeholder="10-digit WhatsApp number"
                  className="w-full h-11 pl-12 pr-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm font-mono tabular-nums text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4A554E] mb-1">
                Address (Optional · Pata / Gaon)
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-[#68736C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  maxLength={180}
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  placeholder="e.g. Ward 5, Sadar Bazaar / Gaon"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#DCE2D9] bg-white text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
                />
              </div>
            </div>

            {duplicateExisting && (
              <button
                type="button"
                onClick={() => {
                  const amt = Number(editAmount);
                  if (amt > 0) {
                    onConfirmTransaction({
                      customer: duplicateExisting,
                      isNewCustomer: false,
                      type: editType,
                      amount: amt,
                      narration: editNarration.trim() || "Voice entry",
                      source: "VOICE",
                    });
                  } else {
                    setSelectedCustomer(duplicateExisting);
                    setIsNewCustomerFlow(false);
                    setError(null);
                    setDuplicateExisting(null);
                    setStage("confirm");
                  }
                }}
                className="w-full h-11 rounded-xl bg-[#2C4A3E] hover:bg-[#1E352C] text-white text-xs font-semibold cursor-pointer"
              >
                Use Existing: {duplicateExisting.name} (S/o {duplicateExisting.fatherName} · {duplicateExisting.uniqueId})
              </button>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  stoppingRef.current = false;
                  setDuplicateExisting(null);
                  setStage("capture");
                }}
                className="h-12 px-4 rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-sm font-semibold text-[#1E2E27] cursor-pointer"
              >
                Back
              </button>
              <button
                type="submit"
                className="flex-1 h-12 rounded-xl bg-[#C25224] hover:bg-[#A6421B] text-white text-sm font-semibold cursor-pointer"
              >
                {t(language, "createAndContinue")}
              </button>
            </div>
          </motion.form>
        )}

        {stage === "confirm" && selectedCustomer && (
          <motion.div
            key="voice-confirm"
            variants={POSE_STAGE_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="space-y-4"
          >
            {parsed?.transcript && (
              <p className="text-xs text-[#4A554E]">
                Heard: &ldquo;{parsed.transcript}&rdquo;
              </p>
            )}

            <div className="rounded-2xl border border-[#DCE2D9] bg-[#F4F3EC] p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[#1E2E27]">
                    {selectedCustomer.name}
                  </h3>
                  <p className="text-xs text-[#4A554E] mt-0.5">
                    {t(language, "fatherPrefix")} {selectedCustomer.fatherName} ·{" "}
                    <span className="font-mono">{selectedCustomer.uniqueId}</span>
                  </p>
                  <p className="text-[11px] text-[#68736C] mt-0.5">
                    {formatDateTimeReadable(new Date().toISOString())}
                  </p>
                </div>
                <div className="text-right">
                  <span
                    className={`text-xs font-bold uppercase tracking-wide ${
                      editType === "UDHAAR" ? "text-red-600" : "text-green-600"
                    }`}
                  >
                    {editType === "UDHAAR"
                      ? t(language, "udhaar")
                      : t(language, "jama")}
                  </span>
                  <div
                    className={`text-2xl font-bold font-mono tabular-nums ${
                      editType === "UDHAAR" ? "text-red-600" : "text-green-600"
                    }`}
                  >
                    {formatINR(numericAmount)}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-[#E6EBE2] flex items-center justify-between text-xs">
                <span className="text-[#4A554E]">
                  Prev: <strong className="font-mono">{formatINR(oldBalance)}</strong>
                </span>
                <span className="text-[#1E2E27] font-semibold">
                  New Balance:{" "}
                  <strong
                    className={`font-mono ${
                      projectedBalance > 0
                        ? "text-red-600"
                        : projectedBalance < 0
                        ? "text-green-600"
                        : "text-emerald-600"
                    }`}
                  >
                    {formatINR(projectedBalance)}{" "}
                    {projectedBalance > 0
                      ? t(language, "due")
                      : projectedBalance < 0
                      ? t(language, "advance")
                      : t(language, "settled")}
                  </strong>
                </span>
              </div>
            </div>

            {isEditing && (
              <div className="space-y-3 p-3.5 rounded-xl border border-[#DCE2D9] bg-white">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditType("UDHAAR")}
                    className={`h-11 rounded-xl font-semibold text-sm border cursor-pointer ${
                      editType === "UDHAAR"
                        ? "bg-red-600 border-red-600 text-white"
                        : "bg-[#F4F3EC] border-[#DCE2D9] text-[#1E2E27]"
                    }`}
                  >
                    {t(language, "udhaar")} (+)
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditType("JAMA")}
                    className={`h-11 rounded-xl font-semibold text-sm border cursor-pointer ${
                      editType === "JAMA"
                        ? "bg-emerald-600 border-emerald-600 text-white"
                        : "bg-[#F4F3EC] border-[#DCE2D9] text-[#1E2E27]"
                    }`}
                  >
                    {t(language, "jama")} (-)
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#4A554E] mb-1">
                    {t(language, "amount")}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#DCE2D9] font-mono font-bold text-base text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#4A554E] mb-1">
                    {t(language, "narration")}
                  </label>
                  <input
                    type="text"
                    value={editNarration}
                    onChange={(e) => setEditNarration(e.target.value)}
                    placeholder="Optional items or notes"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#DCE2D9] text-sm text-[#1E2E27] focus:outline-none focus:ring-2 focus:ring-[#2C4A3E]"
                  />
                </div>
              </div>
            )}

            {!isEditing && !countdownPaused && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium text-[#4A554E]">
                  <span>
                    {t(language, "autoConfirmIn")} {countdown}s (WhatsApp receipt
                    will follow)
                  </span>
                  <button
                    type="button"
                    onClick={() => setCountdownPaused(true)}
                    className="text-[#C25224] font-semibold underline cursor-pointer"
                  >
                    Pause
                  </button>
                </div>
                <div className="h-1.5 w-full bg-[#EAECE4] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#C25224] transition-all duration-1000 ease-linear"
                    style={{ width: `${(countdown / 5) * 100}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  cancelledRef.current = true;
                  cleanupCapture();
                  onClose();
                }}
                className="h-12 px-3.5 rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-[#1E2E27] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{t(language, "undo")}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCountdownPaused(true);
                  setIsEditing((v) => !v);
                }}
                className="h-12 px-3.5 rounded-xl border border-[#DCE2D9] bg-[#F4F3EC] hover:bg-[#E8EFE9] text-[#1E2E27] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-4 h-4" />
                <span>{t(language, "edit")}</span>
              </button>

              <motion.button
                type="button"
                whileHover={ANTICIPATION_HOVER}
                whileTap={SQUASH_TAP}
                onClick={finalizeEntry}
                className="flex-1 h-12 rounded-xl bg-[#C25224] hover:bg-[#A6421B] text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{t(language, "confirmEntry")}</span>
              </motion.button>
            </div>
          </motion.div>
        )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
};
