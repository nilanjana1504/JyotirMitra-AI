import { useState, useRef, useEffect } from "react";

const API_BASE = "http://127.0.0.1:8000";
const OCR_URL = `${API_BASE}/api/ocr`;
const TRANSCRIBE_URL = `${API_BASE}/api/transcribe`;
const SCAN_ATTEMPTS = 4; // how many times "scan the paper" tries before giving up

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isReadable = (text) => (text || "").replace(/\s/g, "").length >= 8;

// Long text is read in short pieces: browsers can cut off one very long utterance.
function splitIntoChunks(text, max = 220) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?।]+[.!?।]*\s*/g) || [clean];
  const chunks = [];
  let current = "";
  const push = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };
  for (const sentence of sentences) {
    if (sentence.length > max) {
      push();
      let piece = "";
      for (const word of sentence.split(" ")) {
        if (piece && `${piece} ${word}`.length > max) {
          chunks.push(piece.trim());
          piece = "";
        }
        piece += (piece ? " " : "") + word;
      }
      if (piece.trim()) chunks.push(piece.trim());
      continue;
    }
    if (current && (current + sentence).length > max) push();
    current += sentence;
  }
  push();
  return chunks;
}

// Turns what the user said into one action. Order matters: the first match wins.
function classifyCommand(raw) {
  const command = String(raw || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const has = (pattern) => pattern.test(command);

  if (!command) return "empty";
  if (has(/\b(stop|cancel|end)\b.*\b(reading|speaking|talking|playing)\b/) || has(/\b(be quiet|quiet|silence)\b/)) return "stop-reading";
  if (has(/\b(stop|close|turn off|switch off|shut)\b.*\bcamera\b/) || has(/\bcamera\b.*\b(off|stop|close)\b/)) return "close-camera";
  if (has(/^(please )?(stop|cancel|enough|stop it|stop everything)( please)?$/)) return "stop-all";
  if (has(/\bpause\b/)) return "pause";
  if (has(/\b(resume|continue|carry on|go on|keep reading)\b/)) return "resume";
  if (
    has(/\b(upload|browse|attach)\b/) ||
    has(/\b(choose|select|pick)\b.*\b(image|picture|photo|file|document|page)\b/) ||
    has(/\bfrom (my )?(files|gallery|computer|device|phone)\b/)
  ) return "upload";
  if (
    has(/\b(scan|capture|photograph|snap)\b/) ||
    has(/\btake\b.*\b(picture|photo|image|snapshot)\b/) ||
    has(/\b(read|look at)\b.*\b(paper|page|document|letter|note|notes|book|menu|label|sheet|form|bill|newspaper|handwriting)\b/)
  ) return "scan";
  if (has(/\b(open|start|turn on|switch on)\b.*\bcamera\b/) || has(/^camera$/)) return "open-camera";
  if (has(/\b(read|repeat|play|speak)\b/) || has(/\bagain\b/)) return "read";
  if (has(/\b(extract|ocr|recognise|recognize)\b/)) return "extract";
  if (has(/\b(clear|reset|start over|new page|delete)\b/)) return "clear";
  if (has(/\b(help|commands|what can i say)\b/)) return "help";
  return "unknown";
}

function Reader() {
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [extractedText, setExtractedText] = useState("");
  const [paperDetected, setPaperDetected] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);

  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState("");

  const [isListening, setIsListening] = useState(false);
  const [voiceMessage, setVoiceMessage] = useState("Your voice reader is ready. Tap the microphone and say what you need.");
  const [lastHeard, setLastHeard] = useState("");
  const [highlightUpload, setHighlightUpload] = useState(false);
  const [dragging, setDragging] = useState(false);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);
  const uploadButtonRef = useRef(null);

  const speechTokenRef = useRef(0);
  const scanRunRef = useRef(0);
  const commandRef = useRef(() => {});

  // Microphone engine
  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const audioContextRef = useRef(null);
  const silenceIntervalRef = useRef(null);
  const heardSpeechRef = useRef(true);
  const isTranscribingRef = useRef(false);

  const SpeechRecognitionAPI =
    typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

  // Always-current values for code that runs later (voice callbacks, scan loop).
  const live = useRef({});
  live.current = { extractedText, isListening, file };

  // Preview the selected or captured image and release its URL when it changes.
  useEffect(() => {
    if (!file) {
      setPreviewUrl("");
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Clean up everything when leaving the page.
  useEffect(() => {
    return () => {
      scanRunRef.current += 1;
      speechTokenRef.current += 1;
      window.speechSynthesis?.cancel();
      stopSilenceDetection();
      const recognition = recognitionRef.current;
      if (recognition) {
        recognition.onend = null;
        recognition.onresult = null;
        recognition.onerror = null;
        try { recognition.abort(); } catch {}
      }
      try {
        const recorder = mediaRecorderRef.current;
        if (recorder && recorder.state === "recording") {
          recorder.onstop = null;
          recorder.stop();
        }
      } catch {}
      audioStreamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  // ───────────────────────── Speaking ─────────────────────────
  const cancelSpeech = () => {
    speechTokenRef.current += 1;
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
    setIsPaused(false);
  };

  // Speaks text (in short pieces) and resolves when finished or cancelled.
  const speakAsync = (text, { reading = false } = {}) =>
    new Promise((resolve) => {
      const chunks = splitIntoChunks(text);
      if (!("speechSynthesis" in window) || !chunks.length) {
        resolve();
        return;
      }
      window.speechSynthesis.cancel();
      speechTokenRef.current += 1;
      const token = speechTokenRef.current;
      let index = 0;
      let finished = false;
      let safetyTimer = null;

      const finish = () => {
        if (finished) return;
        finished = true;
        if (safetyTimer) window.clearTimeout(safetyTimer);
        if (speechTokenRef.current === token) {
          setIsSpeaking(false);
          setIsPaused(false);
        }
        resolve();
      };

      // Short messages must never block a flow if the browser forgets to fire "end".
      if (!reading) safetyTimer = window.setTimeout(finish, Math.max(4000, text.length * 110) + 3000);

      const speakNext = () => {
        if (speechTokenRef.current !== token || index >= chunks.length) {
          finish();
          return;
        }
        const utterance = new SpeechSynthesisUtterance(chunks[index]);
        index += 1;
        utterance.lang = "en-IN";
        utterance.rate = reading ? 0.95 : 0.92;
        utterance.onstart = () => {
          if (speechTokenRef.current === token) setIsSpeaking(true);
        };
        utterance.onend = speakNext;
        utterance.onerror = finish;
        window.speechSynthesis.speak(utterance);
      };
      speakNext();
    });

  // Show a message and say it out loud.
  const say = (message) => {
    setVoiceMessage(message);
    return speakAsync(message);
  };

  const readAloud = () => {
    const text = live.current.extractedText.trim();
    if (!text) {
      say("I don't have any text to read yet. Say scan the paper, or say upload an image.");
      return;
    }
    setVoiceMessage("Reading the text aloud.");
    speakAsync(text, { reading: true });
  };

  const handlePause = () => {
    if (window.speechSynthesis?.speaking && !window.speechSynthesis.paused) {
      window.speechSynthesis.pause();
      setIsPaused(true);
      setVoiceMessage("Paused. Say resume to continue.");
    } else {
      setVoiceMessage("Nothing is being read right now.");
    }
  };

  const handleResume = () => {
    if (window.speechSynthesis?.paused) {
      window.speechSynthesis.resume();
      setIsPaused(false);
      setVoiceMessage("Reading again.");
    } else if (live.current.extractedText.trim() && !window.speechSynthesis?.speaking) {
      readAloud();
    } else {
      setVoiceMessage("Nothing is paused.");
    }
  };

  const handleStop = () => {
    cancelSpeech();
    setVoiceMessage("Okay, I've stopped reading.");
  };

  // ───────────────────────── Camera ─────────────────────────
  const closeCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setIsCameraOpen(false);
  };

  // Resolves once the camera is showing real video frames.
  const openCamera = async () => {
    setCameraError("");
    if (streamRef.current && videoRef.current?.videoWidth) return { ok: true };

    if (!navigator.mediaDevices?.getUserMedia) {
      const error = "Camera access is not supported in this browser.";
      setCameraError(error);
      return { ok: false, error };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }
      setIsCameraOpen(true);

      const startedAt = Date.now();
      while (video && !video.videoWidth && Date.now() - startedAt < 5000) await wait(100);
      return video?.videoWidth ? { ok: true } : { ok: false, error: "The camera did not start. Please try again." };
    } catch (error) {
      console.error("Camera Error:", error);
      const message =
        error.name === "NotAllowedError"
          ? "Camera permission is blocked. Please allow camera access in the browser."
          : error.name === "NotFoundError"
          ? "No camera was found on this device."
          : error.message || "Unable to access the camera.";
      setCameraError(message);
      return { ok: false, error: message };
    }
  };

  const captureFrame = () =>
    new Promise((resolve) => {
      const video = videoRef.current;
      if (!video || !video.videoWidth) {
        resolve(null);
        return;
      }
      const scale = Math.min(1, 2000 / video.videoWidth);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => resolve(blob ? new File([blob], `camera-capture-${Date.now()}.jpg`, { type: "image/jpeg" }) : null),
        "image/jpeg",
        0.92
      );
    });

  const openCameraManual = async () => {
    cancelSpeech();
    const result = await openCamera();
    if (result.ok) say("The camera is open. Say scan the paper when the page is in front of it.");
    else say(result.error);
  };

  // ───────────────────────── Reading (OCR) ─────────────────────────
  const ocrImage = async (imageFile) => {
    const formData = new FormData();
    formData.append("file", imageFile);

    let response;
    try {
      response = await fetch(OCR_URL, { method: "POST", body: formData });
    } catch {
      const error = new Error("I can't reach the reading server. Please make sure the backend is running.");
      error.code = "network";
      throw error;
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error("The reading server sent back something I couldn't understand.");
    }
    if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "The reading server had a problem.");
    if (!data.success) throw new Error(data.message || "I couldn't extract text from that image.");
    return { text: (data.text || "").trim(), paperDetected: data.paper_detected ?? null };
  };

  const showResult = (imageFile, result) => {
    setFile(imageFile);
    setExtractedText(result.text);
    setPaperDetected(result.paperDetected);
    setVoiceMessage("Text found. Reading it aloud.");
    speakAsync(`I found the text. Reading it now. ${result.text}`, { reading: true });
  };

  // Used for uploaded images (and the "Extract text" button).
  const processImageFile = async (imageFile) => {
    scanRunRef.current += 1;
    setIsScanning(false);
    setScanStatus("");
    cancelSpeech();
    closeCamera();
    setHighlightUpload(false);
    setFile(imageFile);
    setExtractedText("");
    setPaperDetected(null);
    setIsLoading(true);
    say("Reading the image. Please wait a moment.");
    try {
      const result = await ocrImage(imageFile);
      if (isReadable(result.text)) {
        showResult(imageFile, result);
      } else {
        setExtractedText(result.text);
        setPaperDetected(result.paperDetected);
        say("I couldn't find readable writing in that image. Please try a clearer, well-lit picture.");
      }
    } catch (error) {
      console.error("OCR Error:", error);
      say(error.message || "Something went wrong while reading the image.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileChange = (event) => {
    const selected = event.target.files?.[0];
    event.target.value = ""; // lets the same file be chosen again later
    if (selected) processImageFile(selected);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDragging(false);
    const dropped = event.dataTransfer?.files?.[0];
    if (dropped && dropped.type.startsWith("image/")) processImageFile(dropped);
  };

  const extractFromFile = () => {
    const current = live.current.file;
    if (current) processImageFile(current);
    else say("Please upload or scan a page first.");
  };

  // ───────────────────────── "Scan the paper" ─────────────────────────
  const cancelScan = () => {
    scanRunRef.current += 1;
    setIsScanning(false);
    setScanStatus("");
  };

  // Opens the camera, then keeps taking pictures until the server finds readable writing.
  const startAutoScan = async () => {
    scanRunRef.current += 1;
    const run = scanRunRef.current;
    const cancelled = () => scanRunRef.current !== run;
    const pauseWhileListening = async () => {
      while (live.current.isListening && !cancelled()) await wait(150);
    };

    cancelSpeech();
    setIsScanning(true);
    setFile(null);
    setExtractedText("");
    setPaperDetected(null);
    setScanStatus("Opening the camera…");

    try {
      const speaking = say("Opening the camera. Hold the paper in front of it.");
      const camera = await openCamera();
      await speaking;
      if (cancelled()) return;
      if (!camera.ok) {
        setScanStatus("");
        say(camera.error);
        return;
      }

      let lastError = "";
      for (let attempt = 1; attempt <= SCAN_ATTEMPTS; attempt += 1) {
        if (cancelled()) return;
        setScanStatus(`Looking for a page… (try ${attempt} of ${SCAN_ATTEMPTS})`);

        if (attempt === 1) {
          await wait(1500);
        } else {
          await say("I couldn't read any writing. Move the paper a little closer and keep it flat.");
          await wait(1800);
        }
        await pauseWhileListening();
        if (cancelled()) return;

        const imageFile = await captureFrame();
        if (cancelled()) return;
        if (!imageFile) continue;

        setScanStatus("Reading what the camera sees…");
        try {
          const result = await ocrImage(imageFile);
          if (cancelled()) return;
          if (isReadable(result.text)) {
            closeCamera();
            setScanStatus("");
            setIsScanning(false);
            showResult(imageFile, result);
            return;
          }
        } catch (error) {
          if (cancelled()) return;
          if (error.code === "network") {
            setScanStatus("");
            say(error.message);
            return;
          }
          lastError = error.message;
        }
      }

      if (cancelled()) return;
      setScanStatus("No readable writing found.");
      say(
        `${lastError ? `${lastError} ` : ""}I couldn't find readable writing. The camera is still open. Say scan the paper to try again, or say upload an image.`
      );
    } finally {
      if (!cancelled()) setIsScanning(false);
    }
  };

  // ───────────────────────── Upload by voice ─────────────────────────
  const openFilePicker = () => {
    const input = fileInputRef.current;
    if (!input) return;
    cancelScan();
    cancelSpeech();

    // Browsers only open a file chooser right after a real tap or key press.
    const activation = navigator.userActivation;
    if (!activation || activation.isActive) {
      input.click();
      say("The file chooser is open. Choose an image of the page.");
      return;
    }
    setHighlightUpload(true);
    uploadButtonRef.current?.focus();
    say("Press Enter or the space bar to choose an image.");
    window.setTimeout(() => setHighlightUpload(false), 8000);
  };

  const clearAll = () => {
    cancelScan();
    cancelSpeech();
    closeCamera();
    setFile(null);
    setExtractedText("");
    setPaperDetected(null);
    say("Cleared. Say scan the paper or upload an image to begin.");
  };

  // ───────────────────────── Voice commands ─────────────────────────
  const handleVoiceCommand = (transcript) => {
    setLastHeard(transcript);
    const run = (promise) => {
      Promise.resolve(promise).catch((error) => {
        console.error(error);
        setVoiceMessage("Something went wrong. Please try again.");
      });
    };

    switch (classifyCommand(transcript)) {
      case "empty":
        say("I didn't catch that. Tap the microphone and try again.");
        break;
      case "stop-reading":
        handleStop();
        break;
      case "close-camera":
        cancelScan();
        cancelSpeech();
        closeCamera();
        say("Camera closed.");
        break;
      case "stop-all":
        cancelScan();
        cancelSpeech();
        closeCamera();
        say("Stopped.");
        break;
      case "pause":
        handlePause();
        break;
      case "resume":
        handleResume();
        break;
      case "upload":
        openFilePicker();
        break;
      case "scan":
        run(startAutoScan());
        break;
      case "open-camera":
        run(openCameraManual());
        break;
      case "read":
        if (live.current.extractedText.trim()) readAloud();
        else run(startAutoScan());
        break;
      case "extract":
        extractFromFile();
        break;
      case "clear":
        clearAll();
        break;
      case "help":
        say("You can say: scan the paper, upload an image, open the camera, read it again, pause, resume, stop, or clear.");
        break;
      default:
        say(`I heard ${transcript}. I don't know that one. You can say: scan the paper, upload an image, read it again, pause, or stop.`);
    }
  };
  commandRef.current = handleVoiceCommand;

  // ───────────────────────── Microphone ─────────────────────────
  const handleHeard = (transcript) => {
    setVoiceMessage(`I heard: "${transcript}"`);
    commandRef.current(transcript);
  };

  const stopSilenceDetection = () => {
    if (silenceIntervalRef.current) {
      window.clearInterval(silenceIntervalRef.current);
      silenceIntervalRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
  };

  const stopListening = () => {
    const recognition = recognitionRef.current;
    if (recognition) {
      setVoiceMessage("Finishing…");
      try { recognition.stop(); } catch {}
      return;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === "recording") recorder.stop();
  };

  // Backup engine only: stops the recording automatically once you finish speaking.
  const startSilenceDetection = (stream) => {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      const audioContext = new AudioContextClass();
      audioContextRef.current = audioContext;
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);

      const samples = new Uint8Array(analyser.fftSize);
      const startedAt = Date.now();
      let lastVoiceAt = Date.now();
      heardSpeechRef.current = false;

      silenceIntervalRef.current = window.setInterval(() => {
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (let i = 0; i < samples.length; i += 1) {
          const value = (samples[i] - 128) / 128;
          sum += value * value;
        }
        const volume = Math.sqrt(sum / samples.length);
        const now = Date.now();
        if (volume > 0.03) {
          heardSpeechRef.current = true;
          lastVoiceAt = now;
        }
        const finishedSpeaking = heardSpeechRef.current && now - lastVoiceAt > 1400;
        const heardNothing = !heardSpeechRef.current && now - startedAt > 7000;
        const tooLong = now - startedAt > 15000;
        if (finishedSpeaking || heardNothing || tooLong) {
          stopSilenceDetection();
          stopListening();
        }
      }, 150);
    } catch (error) {
      console.warn("Silence detection unavailable:", error);
      heardSpeechRef.current = true;
    }
  };

  const sendAudioForTranscription = async (audioBlob) => {
    isTranscribingRef.current = true;
    setVoiceMessage("Understanding your voice…");
    try {
      const formData = new FormData();
      const mime = audioBlob.type || "audio/webm";
      const extension = mime.includes("ogg") ? "ogg" : mime.includes("mp4") ? "mp4" : "webm";
      formData.append("file", audioBlob, `reader-voice-command.${extension}`);

      const response = await fetch(TRANSCRIBE_URL, { method: "POST", body: formData });
      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error("The voice server sent back something unreadable.");
      }
      if (!response.ok || !result.success) throw new Error(result.detail || result.message || "Voice transcription failed.");

      const transcript = String(result.transcript || "").trim();
      if (!transcript) {
        setVoiceMessage("I couldn't hear a command. Tap the microphone and try again.");
        return;
      }
      handleHeard(transcript);
    } catch (error) {
      console.error("Voice transcription error:", error);
      setVoiceMessage(
        error.message?.includes("Failed to fetch")
          ? "I can't reach the voice server. Make sure the backend is running at 127.0.0.1:8000."
          : error.message || "Voice transcription failed. Please try again."
      );
    } finally {
      isTranscribingRef.current = false;
    }
  };

  // Backup: record audio and send it to the Whisper backend.
  const startRecordingFallback = async () => {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setVoiceMessage("Voice input is not supported in this browser. Please use the latest Chrome or Edge.");
      return;
    }
    let stream;
    try {
      setVoiceMessage("Requesting microphone access…");
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      audioStreamRef.current = stream;

      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/ogg", "audio/mp4"].find(
        (type) => MediaRecorder.isTypeSupported(type)
      );
      if (!mimeType) throw new Error("This browser does not support a compatible recording format.");

      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      heardSpeechRef.current = true;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) audioChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        stopSilenceDetection();
        setIsListening(false);
        setVoiceMessage("There was a microphone recording error. Please try again.");
      };
      recorder.onstop = async () => {
        stopSilenceDetection();
        setIsListening(false);
        audioStreamRef.current?.getTracks().forEach((track) => track.stop());
        audioStreamRef.current = null;

        const audioBlob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        audioChunksRef.current = [];
        if (!heardSpeechRef.current) {
          setVoiceMessage("I didn't hear anything. Tap the microphone and try again.");
          return;
        }
        if (!audioBlob.size) {
          setVoiceMessage("No audio was recorded. Tap the microphone and try again.");
          return;
        }
        await sendAudioForTranscription(audioBlob);
      };

      recorder.start();
      setIsListening(true);
      setVoiceMessage("Listening… Speak your command. I'll stop when you pause.");
      startSilenceDetection(stream);
    } catch (error) {
      console.error("Microphone start error:", error);
      stream?.getTracks().forEach((track) => track.stop());
      audioStreamRef.current = null;
      stopSilenceDetection();
      setIsListening(false);
      setVoiceMessage(
        error.name === "NotAllowedError" || error.name === "PermissionDeniedError"
          ? "Microphone permission is blocked. Click the lock icon in the address bar and allow the microphone."
          : error.name === "NotFoundError"
          ? "No microphone was found. Connect or enable a microphone and try again."
          : error.name === "NotReadableError"
          ? "The microphone is being used by another app. Close that app and try again."
          : error.message || "Unable to start microphone recording."
      );
    }
  };

  // Main engine: the browser's built-in speech recognition.
  const startBrowserRecognition = () => {
    const recognition = new SpeechRecognitionAPI();
    recognition.lang = "en-IN";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    let finalTranscript = "";
    let latestTranscript = "";
    let useFallback = false;
    let errorMessage = "";

    recognition.onstart = () => {
      setIsListening(true);
      setVoiceMessage("Listening… Speak your command now.");
    };
    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const text = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalTranscript += text;
        else interim += text;
      }
      latestTranscript = (finalTranscript + interim).trim();
      if (latestTranscript) setVoiceMessage(`Hearing: "${latestTranscript}"`);
    };
    recognition.onerror = (event) => {
      console.warn("Speech recognition error:", event.error);
      switch (event.error) {
        case "not-allowed":
          errorMessage = "Microphone permission is blocked. Click the lock icon in the address bar and allow the microphone.";
          break;
        case "service-not-allowed":
        case "network":
          useFallback = true;
          break;
        case "no-speech":
          errorMessage = "I didn't hear anything. Tap the microphone and try again.";
          break;
        case "audio-capture":
          errorMessage = "No microphone was found. Connect or enable a microphone and try again.";
          break;
        case "aborted":
          break;
        default:
          errorMessage = "Voice recognition had a problem. Please try again.";
      }
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setIsListening(false);
      const transcript = (finalTranscript || latestTranscript).trim();
      if (transcript) {
        handleHeard(transcript);
        return;
      }
      if (useFallback) {
        setVoiceMessage("Switching to the backup voice engine…");
        startRecordingFallback();
        return;
      }
      setVoiceMessage(errorMessage || "I couldn't hear a command. Tap the microphone and try again.");
    };

    try {
      recognition.start();
    } catch (error) {
      console.error("Could not start speech recognition:", error);
      recognitionRef.current = null;
      startRecordingFallback();
    }
  };

  const startListening = async () => {
    if (isTranscribingRef.current) {
      setVoiceMessage("Please wait. I'm still processing your last command.");
      return;
    }
    cancelSpeech(); // so the microphone doesn't hear the reader's own voice
    if (SpeechRecognitionAPI) startBrowserRecognition();
    else await startRecordingFallback();
  };

  const handleMicClick = () => (isListening ? stopListening() : startListening());

  const tryPhrases = ["Scan the paper", "Upload an image", "Open the camera", "Read it again", "Pause", "Resume", "Stop"];

  return (
    <div className="sr-page">
      <style>{`
        .sr-page {
          --sr-ink: #2d1d40;
          --sr-purple: #60358b;
          --sr-teal: #187f78;
          --sr-muted: #756b80;
          position: relative;
          --sr-nav: 92px;
          height: calc(100vh - var(--sr-nav)); height: calc(100dvh - var(--sr-nav));
          display: flex; flex-direction: column; gap: 14px;
          padding: 16px clamp(14px, 2.4vw, 36px) 14px;
          color: var(--sr-ink);
          background: #f6f1ec;
          overflow: hidden;
          isolation: isolate;
        }
        .sr-hide { display: none !important; }

        /* ── Drifting colour glows behind everything ── */
        .sr-aurora { position:absolute; inset:0; z-index:-1; overflow:hidden; pointer-events:none; }
        .sr-aurora i { position:absolute; border-radius:50%; filter:blur(70px); opacity:.55; animation:sr-drift 16s ease-in-out infinite alternate; }
        .sr-aurora i:nth-child(1) { width:34rem; height:34rem; left:-8rem; top:-10rem; background:#d9c1f7; }
        .sr-aurora i:nth-child(2) { width:30rem; height:30rem; right:-7rem; top:18%; background:#b8ecde; animation-delay:-5s; }
        .sr-aurora i:nth-child(3) { width:26rem; height:26rem; left:38%; bottom:-12rem; background:#ffd9c2; animation-delay:-9s; }

        /* ── Top bar ── */
        .sr-topbar {
          flex:0 0 auto; display:flex; align-items:center; gap:16px;
          padding:12px 22px; border-radius:20px; color:#fff; overflow:hidden;
          background:linear-gradient(108deg,#28143f 0%,#4a286c 58%,#173f59 100%);
          border:1px solid rgba(255,255,255,.48);
          box-shadow:0 12px 28px rgba(61,32,88,.18);
          animation:sr-rise .7s ease both;
        }
        .sr-brand-mark { flex:0 0 auto; color:#d69aff; font-size:30px; line-height:1; animation:sr-float 3.5s ease-in-out infinite; text-shadow:0 0 18px rgba(205,143,255,.5); }
        .sr-topbar p { margin:0; font-size:clamp(16px,2vw,24px); line-height:1.2; font-weight:800; letter-spacing:-.02em; }
        .sr-topbar p span { color:#d9a7ff; }
        .sr-topbar small { display:block; margin-top:4px; color:#d7c3e8; font-size:10px; font-weight:850; letter-spacing:.18em; }
        .sr-opening-wave { display:flex; align-items:center; gap:4px; height:36px; margin-left:auto; }
        .sr-opening-wave i { display:block; width:4px; height:14px; border-radius:9px; background:linear-gradient(#e0b4ff,#6ce0d0); animation:sr-bars .85s ease-in-out infinite alternate; }
        .sr-opening-wave i:nth-child(2), .sr-opening-wave i:nth-child(6) { height:22px; animation-delay:.2s; }
        .sr-opening-wave i:nth-child(3), .sr-opening-wave i:nth-child(5) { height:30px; animation-delay:.35s; }
        .sr-opening-wave i:nth-child(4) { height:36px; animation-delay:.1s; }

        /* ── Three panels, one screen ── */
        .sr-workspace {
          flex:1 1 auto; min-height:0;
          display:grid; gap:16px; align-items:stretch;
          grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) minmax(300px,.85fr);
        }
        .sr-card {
          position:relative; min-height:0; overflow:hidden;
          display:flex; flex-direction:column;
          border:1px solid rgba(255,255,255,.9); border-radius:24px;
          background:rgba(255,255,255,.72);
          backdrop-filter:blur(14px); -webkit-backdrop-filter:blur(14px);
          box-shadow:0 10px 30px rgba(56,34,72,.08);
          padding:18px;
          animation:sr-rise .7s ease both;
        }
        .sr-card-head { flex:0 0 auto; display:flex; align-items:center; gap:12px; margin-bottom:14px; }
        .sr-icon-tile {
          width:42px; height:42px; flex:0 0 auto; display:grid; place-items:center;
          border-radius:14px; background:linear-gradient(145deg,#f0e3ff,#e3f5f0);
          color:#67408e; font-size:20px; box-shadow:inset 0 0 0 1px rgba(111,71,145,.08);
        }
        .sr-card h3 { margin:0; color:var(--sr-ink); font-size:17px; font-weight:850; }
        .sr-card-head p { margin:3px 0 0; color:var(--sr-muted); font-size:12px; }
        .sr-badges { margin-left:auto; display:flex; flex-wrap:wrap; gap:6px; justify-content:flex-end; }
        .sr-badge { padding:4px 10px; border-radius:999px; background:#f1edf3; color:#74687b; font-size:11px; font-weight:800; white-space:nowrap; }
        .sr-badge.on { background:#e4f0e9; color:#187f78; }

        .sr-stage {
          position:relative; overflow:hidden; display:grid; place-items:center;
          flex:1 1 auto; min-height:160px; border-radius:18px;
          background:linear-gradient(135deg,#21192b,#2e2140);
          border:2px solid transparent; transition:border-color .2s;
        }
        .sr-stage.dragging { border-color:#8b55b8; }
        .sr-stage-video, .sr-stage-image { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; }
        .sr-stage-image { background:#f5f0f8; }
        .sr-stage-empty { position:relative; padding:18px; max-width:340px; text-align:center; color:#fff; }
        .sr-stage-empty .big { display:grid; place-items:center; width:64px; height:64px; margin:0 auto 12px; border-radius:50%; background:rgba(255,255,255,.1); font-size:30px; animation:sr-float 3.5s ease-in-out infinite; }
        .sr-stage-empty strong { display:block; font-size:17px; }
        .sr-stage-empty span { display:block; margin-top:6px; color:rgba(255,255,255,.7); font-size:13px; line-height:1.55; }
        .sr-guide { position:absolute; width:30px; height:30px; border:3px solid rgba(255,255,255,.8); pointer-events:none; }
        .sr-guide.tl { top:14px; left:14px; border-right:0; border-bottom:0; border-radius:10px 0 0 0; }
        .sr-guide.tr { top:14px; right:14px; border-left:0; border-bottom:0; border-radius:0 10px 0 0; }
        .sr-guide.bl { bottom:14px; left:14px; border-right:0; border-top:0; border-radius:0 0 0 10px; }
        .sr-guide.br { bottom:14px; right:14px; border-left:0; border-top:0; border-radius:0 0 10px 0; }
        .sr-live-pill {
          position:absolute; top:12px; left:50%; transform:translateX(-50%);
          display:flex; align-items:center; gap:7px; padding:4px 12px; border-radius:999px;
          background:rgba(0,0,0,.5); color:#fff; font-size:11px; font-weight:850; letter-spacing:.1em; pointer-events:none;
        }
        .sr-live-pill i { width:8px; height:8px; border-radius:50%; background:#ff6b6b; animation:sr-pulse 1.4s infinite; }
        .sr-scan-overlay { position:absolute; inset:0; pointer-events:none; background:rgba(24,127,120,.1); }
        .sr-scanline {
          position:absolute; left:0; right:0; height:3px;
          background:linear-gradient(90deg,transparent,#5eead4,transparent);
          box-shadow:0 0 18px 4px rgba(94,234,212,.45);
          animation:sr-scan 1.7s ease-in-out infinite alternate;
        }
        .sr-stage-status {
          position:absolute; left:12px; right:12px; bottom:12px; padding:8px 12px;
          border-radius:12px; background:rgba(20,12,30,.74); color:#fff;
          font-size:13px; font-weight:700; text-align:center; pointer-events:none;
        }

        .sr-btn {
          display:inline-flex; align-items:center; justify-content:center; gap:8px;
          min-height:42px; padding:9px 14px; border:0; border-radius:12px;
          font-weight:800; font-size:13px; cursor:pointer;
          transition:transform .2s ease, box-shadow .2s ease, background .2s ease;
        }
        .sr-btn:hover:not(:disabled) { transform:translateY(-2px); box-shadow:0 8px 18px rgba(76,43,105,.16); }
        .sr-btn:disabled { opacity:.45; cursor:not-allowed; }
        .sr-btn-primary { color:white; background:linear-gradient(110deg,#60358b,#8b4fc0); box-shadow:0 8px 18px rgba(96,53,139,.2); }
        .sr-btn-teal { color:white; background:#187f78; }
        .sr-btn-soft { color:#513768; background:#f0e8f7; }
        .sr-btn-danger { color:white; background:#a83d50; }
        .sr-btn-row { flex:0 0 auto; display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }
        .sr-btn-row .sr-btn { flex:1 1 calc(50% - 8px); }
        .sr-btn-row.four .sr-btn { flex:1 1 calc(25% - 8px); padding:9px 8px; }
        .sr-attention { outline:4px solid #d08b28; outline-offset:3px; animation:sr-attn 1s ease-in-out infinite; }
        .sr-hidden-input { position:absolute; width:1px; height:1px; opacity:0; pointer-events:none; }
        .sr-status { flex:0 0 auto; margin-top:10px; padding:9px 12px; border-radius:12px; background:#eef8f4; color:#21665d; font-size:12px; line-height:1.5; }
        .sr-status.error { background:#fff0f1; color:#a33e50; }
        .sr-processing { flex:0 0 auto; display:flex; align-items:center; gap:10px; margin-top:10px; color:#7445a0; font-size:12px; font-weight:750; }
        .sr-spinner { width:16px; height:16px; border:2px solid #e5d7ef; border-top-color:#7544a2; border-radius:50%; animation:sr-spin .75s linear infinite; }

        /* ── Microphone panel (centre, the main focus) ── */
        .sr-voice-panel {
          --halo: clamp(84px, 19vh, 200px);
          position:relative; isolation:isolate; min-height:0; overflow:hidden;
          display:flex; flex-direction:column; align-items:center; justify-content:flex-start; text-align:center;
          padding:14px 18px; border-radius:30px; color:#fff; overflow-y:auto; scrollbar-width:none;
          background:linear-gradient(145deg,#30223e 0%,#49345e 58%,#176f70 125%);
          box-shadow:0 22px 48px rgba(48,34,62,.28);
          animation:sr-rise .7s ease both;
        }
        .sr-voice-panel:before {
          content:""; position:absolute; inset:0; z-index:-1; opacity:.28; pointer-events:none;
          background-image:radial-gradient(#fff 1px, transparent 1.7px); background-size:23px 23px;
          mask-image:linear-gradient(180deg,#000,transparent 75%); -webkit-mask-image:linear-gradient(180deg,#000,transparent 75%);
        }
        .sr-voice-panel > :first-child { margin-top:auto; }
        .sr-voice-panel > :last-child { margin-bottom:auto; }
        .sr-voice-kicker { color:#a8ecd9; font-size:11px; font-weight:900; letter-spacing:.18em; text-transform:uppercase; }
        .sr-voice-panel h2 { margin:4px 0 4px; color:#fff; font-size:clamp(20px,2.4vw,28px); line-height:1.15; font-weight:900; letter-spacing:-.04em; }
        .sr-voice-sub { margin:0; max-width:320px; color:#e6dbee; font-size:13px; line-height:1.5; }
        .sr-mic-halo {
          position:relative; flex:0 0 auto; width:var(--halo); height:var(--halo); margin:clamp(8px,2vh,20px) 0 4px;
          display:grid; place-items:center; border-radius:50%;
          background:radial-gradient(circle, rgba(255,255,255,.14) 0 42%, transparent 43%);
        }
        .sr-mic-halo:before, .sr-mic-halo:after {
          content:""; position:absolute; inset:6px; border:1px solid rgba(255,255,255,.35);
          border-radius:50%; animation:sr-ripple 3s ease-out infinite; pointer-events:none;
        }
        .sr-mic-halo:after { animation-delay:1.5s; }
        .sr-mic-button {
          position:relative; z-index:2; width:calc(var(--halo) * .72); height:calc(var(--halo) * .72);
          display:grid; place-items:center; border:3px solid rgba(255,255,255,.78); border-radius:50%;
          background:linear-gradient(145deg,#2d9b91,#126d70); color:#fff; font-size:calc(var(--halo) * .26); cursor:pointer;
          box-shadow:0 0 0 10px rgba(255,255,255,.09), 0 16px 36px rgba(11,29,42,.45);
          transition:transform .2s, filter .2s;
        }
        .sr-mic-button:hover { transform:scale(1.05); filter:brightness(1.1); }
        .sr-mic-button.listening { background:linear-gradient(145deg,#c24a62,#a83d50); animation:sr-micbeat 1.2s ease-in-out infinite; }
        .sr-mic-title { margin:4px 0 0; font-size:20px; font-weight:900; }
        .sr-voice-status {
          width:100%; flex:0 0 auto; margin-top:6px; padding:9px 14px;
          border-radius:15px; background:rgba(255,255,255,.14); border:1px solid rgba(255,255,255,.28);
          color:#fff; font-size:14px; line-height:1.5;
        }
        .sr-heard { min-height:16px; margin-top:4px; color:#d9c8e7; font-size:12px; }
        .sr-try { width:100%; flex:0 0 auto; margin-top:4px; }
        .sr-try-chip { white-space:nowrap; }
        @media (max-height:820px) { .sr-voice-sub, .sr-voice-kicker { display:none; } }
        @media (max-height:700px) {
          .sr-voice-panel { padding:10px 14px; }
          .sr-mic-halo { margin:6px 0 2px; }
          .sr-mic-title { font-size:17px; }
          .sr-voice-status { font-size:13px; padding:7px 12px; }
          .sr-heard { display:none; }
          .sr-try small { display:none; }
          .sr-try-list { gap:5px; margin-top:6px; }
          .sr-try-chip { padding:4px 9px; font-size:11px; }
        }
        .sr-try small { color:#a8ecd9; font-size:10px; font-weight:850; letter-spacing:.16em; text-transform:uppercase; }
        .sr-try-list { display:flex; flex-wrap:wrap; justify-content:center; gap:6px; margin-top:8px; }
        .sr-try-chip {
          padding:6px 11px; border:1px solid rgba(255,255,255,.32); border-radius:999px;
          background:rgba(255,255,255,.1); color:#fff; font-size:12px; font-weight:750;
          cursor:pointer; transition:background .2s, transform .2s;
        }
        .sr-try-chip:hover { background:rgba(255,255,255,.24); transform:translateY(-1px); }

        /* ── Listening desk ── */
        .sr-reading-toolbar { flex:0 0 auto; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin:0 0 10px; color:#81758d; font-size:12px; }
        .sr-reading-status { display:flex; align-items:center; gap:8px; color:#67408e; font-weight:750; }
        .sr-reading-status:before { content:""; width:8px; height:8px; border-radius:50%; background:#7bcca9; box-shadow:0 0 0 4px rgba(123,204,169,.15); }
        .sr-reading-area {
          flex:1 1 auto; min-height:90px; width:100%; resize:none; outline:none;
          padding:14px; border:1px solid #e3d9e9; border-radius:16px;
          background:#fcfaff; color:#33233f; font-size:15px; line-height:1.7; font-family:inherit;
          transition:border-color .2s, box-shadow .2s;
        }
        .sr-reading-area:focus { border-color:#9664bd; box-shadow:0 0 0 4px rgba(150,100,189,.12); }
        .sr-reading-area::placeholder { color:#a69aaf; }
        .sr-sound-bars { display:inline-flex; align-items:center; gap:4px; height:24px; }
        .sr-sound-bars i { display:block; width:4px; height:12px; border-radius:10px; background:linear-gradient(#e3b8ff,#69dccc); animation:sr-bars .9s ease-in-out infinite alternate; }
        .sr-sound-bars i:nth-child(2), .sr-sound-bars i:nth-child(6) { height:18px; animation-delay:.4s; }
        .sr-sound-bars i:nth-child(3), .sr-sound-bars i:nth-child(5) { height:22px; animation-delay:.1s; }
        .sr-sound-bars i:nth-child(4) { height:24px; }

        /* ── Footer strip ── */
        .sr-footer {
          flex:0 0 auto; display:flex; align-items:center; gap:14px; flex-wrap:wrap;
          padding:8px 18px; border-radius:16px; color:#655775;
          background:rgba(237,229,241,.7); font-size:12px; line-height:1.5;
          animation:sr-rise .9s ease both;
        }
        .sr-footer strong { color:#60358b; font-size:14px; font-weight:850; letter-spacing:-.02em; }
        .sr-footer .star { color:#9a5fd0; font-size:18px; animation:sr-float 3.5s ease-in-out infinite; }
        .sr-footer span.note { margin-left:auto; text-align:right; }

        @keyframes sr-rise { from { opacity:0; transform:translateY(18px); } to { opacity:1; transform:translateY(0); } }
        @keyframes sr-float { 0%,100% { transform:translateY(0) rotate(-2deg); } 50% { transform:translateY(-6px) rotate(2deg); } }
        @keyframes sr-drift { from { transform:translate(0,0) scale(1); } to { transform:translate(60px,40px) scale(1.15); } }
        @keyframes sr-pulse { 0%,100% { opacity:.65; } 50% { opacity:1; } }
        @keyframes sr-bars { from { transform:scaleY(.45); opacity:.65; } to { transform:scaleY(1); opacity:1; } }
        @keyframes sr-spin { to { transform:rotate(360deg); } }
        @keyframes sr-scan { from { top:0%; } to { top:100%; } }
        @keyframes sr-ripple { 0% { transform:scale(.78); opacity:.8; } 100% { transform:scale(1.25); opacity:0; } }
        @keyframes sr-micbeat {
          0%,100% { transform:scale(1); box-shadow:0 0 0 10px rgba(255,255,255,.09), 0 16px 36px rgba(11,29,42,.45); }
          50% { transform:scale(1.06); box-shadow:0 0 0 18px rgba(255,255,255,.06), 0 0 38px rgba(255,140,160,.6); }
        }
        @keyframes sr-attn { 0%,100% { box-shadow:0 0 0 0 rgba(208,139,40,.5); } 50% { box-shadow:0 0 0 12px rgba(208,139,40,0); } }

        /* Narrow or short screens: stack the panels and let the page scroll */
        @media (max-width:980px), (max-height:620px) {
          .sr-page { height:auto; min-height:calc(100vh - var(--sr-nav)); overflow:visible; }
          .sr-workspace { grid-template-columns:1fr; }
          .sr-voice-panel { order:-1; overflow:visible; }
          .sr-stage { flex:none; aspect-ratio:4 / 3; }
          .sr-reading-area { flex:none; min-height:180px; }
          .sr-voice-status { max-height:none; }
        }
        @media (max-width:560px) {
          .sr-topbar { padding:10px 14px; gap:10px; }
          .sr-opening-wave { gap:3px; }
          .sr-opening-wave i { width:3px; }
          .sr-footer span.note { margin-left:0; text-align:left; }
          .sr-btn-row.four .sr-btn { flex:1 1 calc(50% - 8px); }
        }
        @media (prefers-reduced-motion: reduce) {
          .sr-page *, .sr-page *:before, .sr-page *:after {
            animation-duration:.01ms !important; animation-iteration-count:1 !important;
            transition-duration:.01ms !important; scroll-behavior:auto !important;
          }
        }
      `}</style>

      <div className="sr-aurora" aria-hidden="true"><i /><i /><i /></div>

      {/* Compact top bar */}
      <header className="sr-topbar">
        <span className="sr-brand-mark" aria-hidden="true">✦</span>
        <div>
          <p>Just speak, <span>Prabha listens, reads, and guides your path.</span></p>
          <small>SMART READING · ACCESSIBILITY</small>
        </div>
        <div className="sr-opening-wave" aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/></div>
      </header>

      <main className="sr-workspace">
        {/* LEFT: the page being read */}
        <section className="sr-card" aria-labelledby="sr-stage-heading">
          <div className="sr-card-head">
            <div className="sr-icon-tile">📄</div>
            <div>
              <h3 id="sr-stage-heading">Your page</h3>
              <p>Camera view or chosen image</p>
            </div>
            <div className="sr-badges">
              <span className={`sr-badge ${isCameraOpen ? "on" : ""}`}>{isCameraOpen ? "● Camera on" : "Camera off"}</span>
              {paperDetected !== null && (
                <span className={`sr-badge ${paperDetected ? "on" : ""}`}>{paperDetected ? "✓ Page found" : "Edges not found"}</span>
              )}
            </div>
          </div>

          <div
            className={`sr-stage ${dragging ? "dragging" : ""}`}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`sr-stage-video ${isCameraOpen ? "" : "sr-hide"}`}
              aria-label="Live camera preview"
            />

            {!isCameraOpen && previewUrl && <img src={previewUrl} alt="The page being read" className="sr-stage-image" />}

            {!isCameraOpen && !previewUrl && (
              <div className="sr-stage-empty">
                <div className="big">📚</div>
                <strong>No page yet</strong>
                <span>Say “scan the paper” to use the camera, or say “upload an image”. You can also drop a picture here.</span>
              </div>
            )}

            {isCameraOpen && (
              <>
                <span className="sr-guide tl" /><span className="sr-guide tr" />
                <span className="sr-guide bl" /><span className="sr-guide br" />
                <span className="sr-live-pill"><i /> LIVE</span>
              </>
            )}

            {isScanning && isCameraOpen && (
              <div className="sr-scan-overlay"><div className="sr-scanline" /></div>
            )}

            {scanStatus && <div className="sr-stage-status" role="status">{scanStatus}</div>}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg"
            className="sr-hidden-input"
            onChange={handleFileChange}
            tabIndex={-1}
            aria-hidden="true"
          />

          <div className="sr-btn-row">
            <button
              ref={uploadButtonRef}
              onClick={() => fileInputRef.current?.click()}
              className={`sr-btn sr-btn-soft ${highlightUpload ? "sr-attention" : ""}`}
            >
              🖼 Choose image
            </button>
            <button onClick={() => { scanRunRef.current += 1; startAutoScan(); }} disabled={isScanning} className="sr-btn sr-btn-primary">
              ✦ Scan paper
            </button>
            {!isCameraOpen ? (
              <button onClick={openCameraManual} className="sr-btn sr-btn-teal">◉ Open camera</button>
            ) : (
              <button onClick={() => { cancelScan(); closeCamera(); }} className="sr-btn sr-btn-danger">✕ Close camera</button>
            )}
            <button onClick={extractFromFile} disabled={!file || isLoading} className="sr-btn sr-btn-soft">
              Extract text again
            </button>
          </div>

          {isLoading && <div className="sr-processing"><span className="sr-spinner" /> Scanning image and recognising text…</div>}
          {cameraError && <div className="sr-status error" role="alert">{cameraError}</div>}
        </section>

        {/* CENTRE: extracted text and playback */}
        <section className="sr-card" aria-labelledby="sr-desk-heading">
          <div className="sr-card-head">
            <div className="sr-icon-tile">🔊</div>
            <div>
              <h3 id="sr-desk-heading">Prabha – Your Voice Assistant</h3>
              <p>Review, edit and listen to the text</p>
            </div>
          </div>

          <div className="sr-reading-toolbar">
            <span className="sr-reading-status">{extractedText.trim() ? "Text ready to read" : "Waiting for extracted text"}</span>
            <span>{extractedText.length} characters</span>
          </div>

          <textarea
            value={extractedText}
            onChange={(event) => setExtractedText(event.target.value)}
            placeholder="Your recognised text will appear here. Once it is ready, you can edit it or listen to it aloud…"
            className="sr-reading-area"
            aria-label="Extracted text"
          />

          <div className="sr-btn-row four">
            <button onClick={readAloud} disabled={!extractedText.trim() || isSpeaking} className="sr-btn sr-btn-primary">🔊 Read</button>
            <button onClick={handlePause} disabled={!isSpeaking || isPaused} className="sr-btn sr-btn-soft">⏸ Pause</button>
            <button onClick={handleResume} disabled={!isPaused} className="sr-btn sr-btn-teal">▶ Resume</button>
            <button onClick={handleStop} disabled={!isSpeaking} className="sr-btn sr-btn-danger">■ Stop</button>
          </div>
          {isSpeaking && !isPaused && (
            <div className="sr-processing">
              <span className="sr-sound-bars" aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/></span>
              Speaking…
            </div>
          )}
        </section>
        {/* RIGHT: the microphone, in charge of everything */}
        <aside className="sr-voice-panel" aria-labelledby="sr-voice-heading">
          <span className="sr-voice-kicker">Voice-first reading</span>
          <h2 id="sr-voice-heading">Speak. I’ll do the rest.</h2>
          <p className="sr-voice-sub">Tap the microphone, then say what you want, for example “scan the paper”.</p>

          <div className="sr-mic-halo">
            <button
              type="button"
              onClick={handleMicClick}
              className={`sr-mic-button ${isListening ? "listening" : ""}`}
              aria-label={isListening ? "Stop listening" : "Start voice command. Say scan the paper, upload an image, or read it again."}
              aria-pressed={isListening}
            >
              <span aria-hidden="true">{isListening ? "◼" : "🎙"}</span>
            </button>
          </div>

          <div className="sr-mic-title">{isListening ? "Listening…" : "Tap to speak"}</div>

          <div className="sr-voice-status" role="status" aria-live="polite" aria-atomic="true">{voiceMessage}</div>
          <div className="sr-heard">{lastHeard ? `Last command: “${lastHeard}”` : ""}</div>

          <div className="sr-try">
            <small>Try saying</small>
            <div className="sr-try-list">
              {tryPhrases.map((phrase) => (
                <button key={phrase} type="button" className="sr-try-chip" onClick={() => commandRef.current(phrase)}>
                  “{phrase}”
                </button>
              ))}
            </div>
          </div>
        </aside>

      </main>

      {/* Slim footer */}
      <footer className="sr-footer">
        <span className="star" aria-hidden="true">✦</span>
        <strong>Let every page speak.</strong>
        <span className="note">Use a clear, well-lit image with the whole page visible for the best results.</span>
      </footer>
    </div>
  );
}

export default Reader;
