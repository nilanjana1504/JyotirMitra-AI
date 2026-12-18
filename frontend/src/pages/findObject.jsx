import React, { useEffect, useRef, useState } from "react";

const API_URL = "http://127.0.0.1:8000";
const CAMERA_FEED_MIRRORED = true;

function getPosition(x) {
  if (CAMERA_FEED_MIRRORED) {
    if (x < 0.33) return "on your right";
    if (x > 0.66) return "on your left";
  } else {
    if (x < 0.33) return "on your left";
    if (x > 0.66) return "on your right";
  }
  return "in the centre";
}

function normalizeName(name) {
  return String(name || "").toLowerCase().trim();
}

function MicIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="42"
      height="42"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" stroke="none" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8.5 21h7" />
    </svg>
  );
}

function FindObject() {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [detections, setDetections] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [lastCommand, setLastCommand] = useState("");
  const [liveTranscript, setLiveTranscript] = useState("");

  const [conversationHistory, setConversationHistory] = useState([]);
  const conversationHistoryRef = useRef([]);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const detectionLoopRef = useRef(false);
  const cameraStartingRef = useRef(false);

  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);

  const detectionsRef = useRef([]);
  const isSpeakingRef = useRef(false);
  const isListeningRef = useRef(false);
  const isTranscribingRef = useRef(false);
  const isThinkingRef = useRef(false);

  const previousSceneRef = useRef(new Set());
  const candidateSceneRef = useRef({});
  const missingSceneRef = useRef({});
  const lastAnnouncedRef = useRef(0);

  const micCleanupRef = useRef(null);
  const discardRecordingRef = useRef(false);
  const orbRef = useRef(null);
  const fileInputRef = useRef(null);
  const uploadButtonRef = useRef(null);
  const pendingPickerRef = useRef(false);
  const chatScrollRef = useRef(null);

  useEffect(() => {
    detectionsRef.current = detections;
  }, [detections]);

  // Keep the newest message in view.
  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [conversationHistory]);

  // Tell the user when they close the file window without choosing a photo.
  useEffect(() => {
    const input = fileInputRef.current;
    if (!input) return undefined;

    const handleCancel = () => {
      speakMessage("No image selected.");
    };

    input.addEventListener("cancel", handleCancel);
    return () => input.removeEventListener("cancel", handleCancel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // CLEANUP

  useEffect(() => {
    return () => {
      detectionLoopRef.current = false;

      if (mediaRecorderRef.current?.state === "recording") {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      }

      micCleanupRef.current?.();

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }

      window.speechSynthesis.cancel();
    };
  }, []);

  // TEXT TO SPEECH

  const speakMessage = (message) => {
    if (!message) return;

    isSpeakingRef.current = true;
    setIsSpeaking(true);

    const recorder = mediaRecorderRef.current;

    if (recorder?.state === "recording") {
      recorder.onstop = null;
      recorder.stop();
    }

    micCleanupRef.current?.();

    isListeningRef.current = false;
    setIsListening(false);

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(message);

    utterance.lang = "en-IN";
    utterance.rate = 0.9;
    utterance.pitch = 1;
    utterance.volume = 1;

    utterance.onend = () => {
      isSpeakingRef.current = false;
      setIsSpeaking(false);
    };

    utterance.onerror = () => {
      isSpeakingRef.current = false;
      setIsSpeaking(false);
    };

    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    window.speechSynthesis.cancel();
    isSpeakingRef.current = false;
    setIsSpeaking(false);
  };

  // OBJECT DESCRIPTION

  const describeDetections = (items) => {
    if (!items || items.length === 0) {
      return "I cannot detect any objects right now.";
    }

    const grouped = {};

    items.forEach((item) => {
      const name = normalizeName(item.object);

      if (!name) return;

      if (!grouped[name]) grouped[name] = [];
      grouped[name].push(item);
    });

    const descriptions = Object.entries(grouped).map(([name, objects]) => {
      const count = objects.length;
      const label = count === 1 ? name : `${name}s`;

      const positions = objects.map((obj) =>
        getPosition(Number(obj.x_center ?? 0.5))
      );

      return `${count} ${label} ${[...new Set(positions)].join(" and ")}`;
    });

    return `I can see ${descriptions.join(", ")}.`;
  };

  // CONTEXTUAL SCENE ANNOUNCEMENTS

  const announceSceneChanges = (currentDetections) => {
    if (
      isSpeakingRef.current ||
      isListeningRef.current ||
      isTranscribingRef.current ||
      isThinkingRef.current
    ) {
      return;
    }

    const currentScene = new Set(
      currentDetections.map((item) => {
        const name = normalizeName(item.object);
        const position = getPosition(Number(item.x_center ?? 0.5));
        return `${name}|${position}`;
      })
    );

    const previousScene = previousSceneRef.current;

    currentScene.forEach((key) => {
      if (previousScene.has(key)) {
        candidateSceneRef.current[key] = 0;
      } else {
        candidateSceneRef.current[key] =
          (candidateSceneRef.current[key] || 0) + 1;
      }
    });

    previousScene.forEach((key) => {
      if (!currentScene.has(key)) {
        missingSceneRef.current[key] =
          (missingSceneRef.current[key] || 0) + 1;
      } else {
        missingSceneRef.current[key] = 0;
      }
    });

    const newObjects = Object.entries(candidateSceneRef.current)
      .filter(([key, count]) => count >= 2 && currentScene.has(key))
      .map(([key]) => key);

    const disappearedObjects = Object.entries(missingSceneRef.current)
      .filter(([key, count]) => count >= 3 && !currentScene.has(key))
      .map(([key]) => key);

    const now = Date.now();

    if (
      (newObjects.length > 0 || disappearedObjects.length > 0) &&
      now - lastAnnouncedRef.current > 15000
    ) {
      let message = "";

      if (newObjects.length > 0) {
        const names = newObjects.map((key) => {
          const [name, position] = key.split("|");
          return `${name} ${position}`;
        });

        message += `New objects detected: ${names.join(", ")}. `;
      }

      if (disappearedObjects.length > 0) {
        const names = disappearedObjects.map((key) => key.split("|")[0]);
        message += `${names.join(", ")} are no longer visible.`;
      }

      lastAnnouncedRef.current = now;
      speakMessage(message);
    }

    previousSceneRef.current = currentScene;
  };

  // YOLO DETECTION API

  const detectImage = async (imageFile) => {
    if (!imageFile) return null;

    setIsLoading(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", imageFile);

      const response = await fetch(`${API_URL}/api/detect`, {
        method: "POST",
        body: formData,
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.detail || "Object detection failed.");
      }

      const items = result.detections || [];

      setDetections(items);
      detectionsRef.current = items;

      return items;
    } catch (err) {
      setError(err.message || "Unable to detect objects.");
      return null;
    } finally {
      setIsLoading(false);
    }
  };

  // IMAGE UPLOAD

  // OPEN THE FILE PICKER (browsers only allow this right after a tap or key press)

  const openFilePicker = () => {
    pendingPickerRef.current = false;
    fileInputRef.current?.click();
  };

  const openFilePickerByVoice = () => {
    const activation = navigator.userActivation;

    if (!activation || activation.isActive) {
      openFilePicker();
      speakMessage("Opening your files. Please choose an image.");
      return;
    }

    // The browser would silently block the file window here, so ask for one
    // tap instead: the next tap on the microphone opens it.
    pendingPickerRef.current = true;
    uploadButtonRef.current?.focus();

    speakMessage(
      "Your browser needs a tap to open the file window. Tap the microphone, or press the Choose image button."
    );
  };

  const handleFileChange = async (event) => {
    const input = event.target;
    const selectedFile = input.files?.[0];

    // Allow choosing the same file again later.
    input.value = "";

    if (!selectedFile) return;

    setFile(selectedFile);
    setPreview(URL.createObjectURL(selectedFile));
    setDetections([]);
    setError("");

    previousSceneRef.current = new Set();
    candidateSceneRef.current = {};
    missingSceneRef.current = {};

    setLiveTranscript(`Image selected: ${selectedFile.name}`);

    // Analyse the chosen image straight away and read the result out.
    const result = await detectImage(selectedFile);

    if (result) {
      speakMessage(describeDetections(result));
    }
  };

  const handleUploadDetection = async () => {
    if (!file) {
      setError("Please select an image first.");
      return;
    }

    const result = await detectImage(file);

    if (result) {
      speakMessage(describeDetections(result));
    }
  };

  // CAMERA

  const startCamera = async () => {
    if (cameraStartingRef.current || streamRef.current) return;

    cameraStartingRef.current = true;
    setError("");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;

        await new Promise((resolve, reject) => {
          const video = videoRef.current;

          if (video.readyState >= 1) {
            resolve();
            return;
          }

          video.onloadedmetadata = resolve;
          video.onerror = () => reject(new Error("Unable to load camera."));
        });

        await videoRef.current.play();
      }

      setIsCameraOn(true);
      detectionLoopRef.current = true;

      speakMessage("Camera started. Object detection is now active.");

      runDetectionLoop();
    } catch (err) {
      setError(err.message || "Unable to access camera.");
      stopCamera();
    } finally {
      cameraStartingRef.current = false;
    }
  };

  const stopCamera = () => {
    detectionLoopRef.current = false;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setIsCameraOn(false);
    setDetections([]);
    detectionsRef.current = [];

    previousSceneRef.current = new Set();
    candidateSceneRef.current = {};
    missingSceneRef.current = {};

    stopSpeaking();
  };

  // LIVE YOLO DETECTION LOOP

  const runDetectionLoop = async () => {
    while (detectionLoopRef.current) {
      const video = videoRef.current;

      if (
        !video ||
        video.readyState < 2 ||
        !video.videoWidth ||
        !video.videoHeight
      ) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        continue;
      }

      try {
        const canvas = document.createElement("canvas");

        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;

        const context = canvas.getContext("2d");

        context.drawImage(video, 0, 0, canvas.width, canvas.height);

        const blob = await new Promise((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", 0.75)
        );

        if (!blob || !detectionLoopRef.current) continue;

        const frameFile = new File([blob], "camera-frame.jpg", {
          type: "image/jpeg",
        });

        const items = await detectImage(frameFile);

        if (items && detectionLoopRef.current) {
          announceSceneChanges(items);
        }
      } catch (err) {
        console.error("Live detection error:", err);
      }

      await new Promise((resolve) => setTimeout(resolve, 700));
    }
  };

  // START VOICE RECORDING

  const startVoiceAssistant = async () => {
    if (isSpeakingRef.current || window.speechSynthesis.speaking) return;
    if (isListeningRef.current || isTranscribingRef.current) return;

    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("Audio recording is not supported in this browser.");
      return;
    }

    let audioStream;

    try {
      setError("");
      setLiveTranscript("Requesting microphone access...");

      audioStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const supportedTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus",
        "audio/ogg",
      ];

      const mimeType = supportedTypes.find((type) =>
        MediaRecorder.isTypeSupported(type)
      );

      if (!mimeType) {
        throw new Error(
          "Your browser does not support a compatible audio format."
        );
      }

      const recorder = new MediaRecorder(audioStream, { mimeType });

      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      discardRecordingRef.current = false;

      // Hands-free listening: watch the mic level and stop automatically
      // once the user has finished speaking.
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      let audioContext = null;
      let vadTimer = null;

      const cleanupMic = () => {
        if (vadTimer) {
          clearInterval(vadTimer);
          vadTimer = null;
        }

        if (audioContext) {
          audioContext.close().catch(() => {});
          audioContext = null;
        }

        audioStream.getTracks().forEach((track) => track.stop());
        orbRef.current?.style.setProperty("--vm-level", "0");

        if (micCleanupRef.current === cleanupMic) {
          micCleanupRef.current = null;
        }
      };

      micCleanupRef.current = cleanupMic;

      recorder.onstop = async () => {
        isListeningRef.current = false;
        setIsListening(false);

        cleanupMic();

        if (discardRecordingRef.current) {
          discardRecordingRef.current = false;
          setLiveTranscript(
            "I didn't hear anything. Tap the microphone and try again."
          );
          return;
        }

        const audioBlob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType,
        });

        if (!audioBlob.size) {
          setError("No audio was recorded. Please try again.");
          return;
        }

        await sendAudioForTranscription(audioBlob);
      };

      recorder.start();

      isListeningRef.current = true;
      setIsListening(true);

      setLiveTranscript(
        "Listening... Speak now. I'll stop when you pause, or tap the microphone to finish."
      );

      if (AudioCtx) {
        try {
          audioContext = new AudioCtx();
          audioContext.resume?.();

          const source = audioContext.createMediaStreamSource(audioStream);
          const analyser = audioContext.createAnalyser();

          analyser.fftSize = 512;
          source.connect(analyser);

          const samples = new Uint8Array(analyser.fftSize);
          const startedAt = Date.now();

          let hasSpoken = false;
          let lastVoiceAt = startedAt;

          vadTimer = setInterval(() => {
            analyser.getByteTimeDomainData(samples);

            let sum = 0;

            for (let i = 0; i < samples.length; i++) {
              const v = (samples[i] - 128) / 128;
              sum += v * v;
            }

            const rms = Math.sqrt(sum / samples.length);

            orbRef.current?.style.setProperty(
              "--vm-level",
              Math.min(rms * 6, 1).toFixed(2)
            );

            const now = Date.now();

            if (rms > 0.04) {
              hasSpoken = true;
              lastVoiceAt = now;
            }

            const finishedSpeaking = hasSpoken && now - lastVoiceAt > 1600;
            const tooLong = now - startedAt > 20000;
            const heardNothing = !hasSpoken && now - startedAt > 8000;

            if (finishedSpeaking || tooLong || heardNothing) {
              if (heardNothing) discardRecordingRef.current = true;

              if (recorder.state === "recording") {
                recorder.stop();
              }
            }
          }, 100);
        } catch (vadError) {
          // Manual stop (tap the microphone again) still works.
          console.warn("Voice activity detection unavailable:", vadError);
        }
      }
    } catch (err) {
      if (audioStream) {
        audioStream.getTracks().forEach((track) => track.stop());
      }

      console.error("Microphone error:", err);

      setError(
        err.message || "Unable to access microphone. Check browser permissions."
      );

      isListeningRef.current = false;
      setIsListening(false);
    }
  };

  // STOP VOICE RECORDING

  const stopVoiceRecording = () => {
    const recorder = mediaRecorderRef.current;

    if (recorder && recorder.state === "recording") {
      recorder.stop();
    }
  };

  // SEND AUDIO TO WHISPER

  const sendAudioForTranscription = async (audioBlob) => {
    isTranscribingRef.current = true;
    setIsTranscribing(true);

    try {
      setLiveTranscript("Transcribing your voice...");
      setError("");

      const formData = new FormData();

      const extension = audioBlob.type.includes("ogg")
        ? "ogg"
        : audioBlob.type.includes("mp4")
        ? "mp4"
        : "webm";

      formData.append("file", audioBlob, `voice-recording.${extension}`);

      const response = await fetch(`${API_URL}/api/transcribe`, {
        method: "POST",
        body: formData,
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.detail || "Speech transcription failed.");
      }

      const transcript = (result.transcript || "").trim();

      setLiveTranscript(transcript || "No speech was recognized.");

      if (!transcript) {
        setError("I couldn't recognize your speech. Please try again.");
        return;
      }

      console.log("Whisper transcript:", transcript);

      answerVoiceQuestion(transcript);
    } catch (err) {
      console.error("Transcription error:", err);

      setError(err.message || "Unable to transcribe audio.");
      setLiveTranscript("Transcription failed.");
    } finally {
      isTranscribingRef.current = false;
      setIsTranscribing(false);
    }
  };

  // VOICE QUESTION ANSWERING WITH AGENT + MEMORY

  const answerVoiceQuestion = async (command) => {
    const text = command
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
    const items = detectionsRef.current;

    if (!text) return;

    setLastCommand(command);

    // Voice commands that control the device stay local.
    const wantsStopSpeaking =
      /\b(stop|cancel|quiet|silence|enough)\b.*\b(speaking|talking|voice|reading|audio)\b/.test(text) ||
      /^(stop|quiet|silence|be quiet|enough)$/.test(text);

    const wantsCloseCamera =
      /\b(close|stop|turn off|switch off|disable|shut|end)\b.*\b(camera|detection|detecting)\b/.test(text);

    const wantsOpenCamera =
      /\b(open|start|turn on|switch on|launch|enable|begin|activate)\b.*\b(camera|detection|detecting)\b/.test(text);

    const wantsRepeat =
      /^(repeat|repeat that|read again|say again|say that again)$/.test(text);

    const wantsUploadImage =
      (/\b(upload|attach|browse)\b/.test(text) &&
        /\b(image|images|photo|photos|picture|pictures|file|files|gallery)\b/.test(text)) ||
      /\b(open|choose|select)\b.*\b(file|files|explorer|folder|gallery)\b/.test(text) ||
      /\b(choose|select)\b.*\b(image|photo|picture)\b/.test(text);

    if (wantsStopSpeaking) {
      stopSpeaking();
      return;
    }

    if (wantsCloseCamera) {
      if (streamRef.current) {
        stopCamera();
        speakMessage("Camera stopped.");
      } else {
        speakMessage("The camera is already off.");
      }
      return;
    }

    if (wantsOpenCamera) {
      if (!streamRef.current) {
        await startCamera();
      } else {
        speakMessage("Camera is already running.");
      }
      return;
    }

    if (wantsUploadImage) {
      openFilePickerByVoice();
      return;
    }

    if (wantsRepeat) {
      speakMessage(describeDetections(items));
      return;
    }

    // Prepare current YOLO scene information.
    const groupedObjects = {};

    items.forEach((item) => {
      const name = normalizeName(item.object) || "unknown";
      groupedObjects[name] = (groupedObjects[name] || 0) + 1;
    });

    const sceneContext = {
      source: "YOLO object detection",
      camera_status: streamRef.current ? "on" : "off",
      total_detected_objects: items.length,

      detected_objects: Object.entries(groupedObjects).map(
        ([object, count]) => ({
          object,
          count,
        })
      ),

      individual_detections: items.map((item) => ({
        object: normalizeName(item.object),
        position: getPosition(Number(item.x_center ?? 0.5)),
        confidence:
          Number((Number(item.confidence ?? 0) * 100).toFixed(1)) + "%",
      })),

      instructions: [
        "Use only the supplied detection information.",
        "Do not invent objects, colours, distances or surroundings.",
        "Use grouped counts for counting questions.",
        "Use supplied positions for location questions.",
        "If an object is not detected, say it was not detected.",
        "An undetected object may still be present.",
        "Keep answers short and suitable for speech.",
        "If the user asks about their surroundings while the camera is off and nothing was detected, tell them they can say open camera.",
      ],

      safety_note:
        "Image positions do not indicate distance, depth or path safety.",
    };

    isThinkingRef.current = true;
    setIsThinking(true);
    setError("");
    setLiveTranscript(`You asked: ${command}`);

    try {
      const recentHistory = conversationHistoryRef.current.slice(-6);

      const response = await fetch(`${API_URL}/api/agent`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          user_message: command,
          scene_context: JSON.stringify(sceneContext),
          conversation_history: recentHistory,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.detail || result.message || "JyotirMitra agent failed."
        );
      }

      const answer = String(result.result ?? result.response ?? "").trim();

      if (!answer) {
        throw new Error("The agent returned an empty response.");
      }

      // Store the latest six conversation messages.
      const updatedHistory = [
        ...recentHistory,
        { role: "user", content: command },
        { role: "assistant", content: answer },
      ].slice(-6);

      conversationHistoryRef.current = updatedHistory;
      setConversationHistory(updatedHistory);

      speakMessage(answer);
    } catch (err) {
      console.error("JyotirMitra agent error:", err);

      setError(err.message || "Unable to get an answer from JyotirMitra.");

      speakMessage("Sorry, I could not process your request. Please try again.");
    } finally {
      isThinkingRef.current = false;
      setIsThinking(false);
    }
  };

  // TAP THE MICROPHONE TO TALK (tap again to finish)

  const handleMicTap = () => {
    if (pendingPickerRef.current) {
      stopSpeaking();
      openFilePicker();
      return;
    }

    if (isListeningRef.current) {
      stopVoiceRecording();
      return;
    }

    if (isTranscribingRef.current || isThinkingRef.current) return;

    if (isSpeakingRef.current || window.speechSynthesis.speaking) {
      stopSpeaking();
      setTimeout(() => startVoiceAssistant(), 200);
      return;
    }

    startVoiceAssistant();
  };

  // USER INTERFACE

  const assistantStatus = isSpeaking
    ? "Speaking"
    : isListening
    ? "Listening"
    : isTranscribing
    ? "Transcribing"
    : isThinking
    ? "Thinking"
    : "Ready";

  const assistantStatusClass = isSpeaking
    ? "speaking"
    : isListening
    ? "listening"
    : isTranscribing || isThinking
    ? "processing"
    : "ready";

  return (
    <main className="vm-page">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@500;600;700;800&display=swap');

        .vm-page {
          --vm-ink: #30223E;
          --vm-muted: #756b7e;
          --vm-teal: #187F78;
          --vm-teal-dark: #12665f;
          --vm-line: #e9e1e8;
          --vm-soft: #F7F3ED;
          max-width: 1360px;
          margin: 0 auto;
          padding: 20px 24px 26px;
          color: var(--vm-ink);
          font-family: 'DM Sans', sans-serif;
        }
        .vm-page * { box-sizing: border-box; }

        /* ---------- COMPACT HERO BANNER (same content + animation, smaller) ---------- */
        .vm-hero {
          position: relative;
          isolation: isolate;
          overflow: hidden;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 24px;
          min-height: 104px;
          padding: 12px 30px;
          margin-bottom: 18px;
          border: 2px solid rgba(255,255,255,.88);
          border-radius: 22px;
          color: #fff;
          background: linear-gradient(120deg, #30223E 0%, #51405D 48%, #187F78 100%);
          background-size: 180% 180%;
          box-shadow: 0 14px 34px rgba(25, 71, 135, .17);
        }
        .vm-hero:before {
          content: "";
          position: absolute;
          z-index: -1;
          inset: 0;
          opacity: .42;
          background-image: radial-gradient(circle, rgba(255,255,255,.9) 1.2px, transparent 1.7px);
          background-size: 17px 17px;
          mask-image: linear-gradient(90deg, #000 0%, transparent 17%, transparent 83%, #000 100%);
          -webkit-mask-image: linear-gradient(90deg, #000 0%, transparent 17%, transparent 83%, #000 100%);
          pointer-events: none;
        }
        .vm-hero:after {
          content: "";
          position: absolute;
          z-index: -1;
          width: 190px; height: 190px;
          right: 8%; top: -115px;
          border: 1px solid rgba(255,255,255,.16);
          border-radius: 50%;
          box-shadow: 0 0 0 20px rgba(255,255,255,.035), 0 0 0 42px rgba(255,255,255,.025);
          pointer-events: none;
        }
        .vm-quote-symbol {
          position: relative;
          flex: 0 0 auto;
          width: 96px;
          min-height: 76px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-right: 1px solid rgba(255,255,255,.35);
          color: #fff;
        }
        .vm-quote-symbol:before {
          content: "";
          position: absolute;
          width: 70px;
          height: 70px;
          border: 3px solid rgba(190,91,255,.92);
          border-right-color: transparent;
          border-bottom-color: rgba(75,210,255,.55);
          border-radius: 50%;
          box-shadow: 0 0 16px rgba(172,75,255,.45), inset 0 0 14px rgba(172,75,255,.15);
          animation: vm-symbol-orbit 7s linear infinite;
        }
        .vm-quote-symbol svg {
          position: relative;
          z-index: 1;
          width: 50px;
          height: 58px;
          filter: drop-shadow(0 0 10px rgba(187,104,255,.75));
          animation: vm-symbol-glow 3.5s ease-in-out infinite;
        }
        .vm-quote-copy {
          position: relative;
          z-index: 2;
          flex: 1;
          min-width: 0;
          text-align: center;
        }
        .vm-quote-text {
          margin: 0;
          color: rgba(255,255,255,.92);
          font: 800 15px/1.4 'Manrope', sans-serif;
          letter-spacing: -.3px;
          text-shadow: 0 2px 18px rgba(0,0,0,.28);
        }
        .vm-quote-subtext {
          display: block;
          margin-top: 6px;
          color: rgba(255,255,255,.9);
          font-size: clamp(14px, 1.2vw, 17px);
          font-weight: 500;
          line-height: 1.4;
          letter-spacing: .1px;
        }
        .vm-quote-dots {
          display: flex;
          justify-content: center;
          align-items: center;
          gap: 10px;
          margin: 9px auto 0;
          max-width: 360px;
        }
        .vm-quote-dots:before, .vm-quote-dots:after {
          content: "";
          height: 2px;
          flex: 1;
          border-radius: 99px;
          background: linear-gradient(90deg, transparent, rgba(230,190,255,.95));
          box-shadow: 0 0 9px rgba(203,132,255,.8);
        }
        .vm-quote-dots:after {
          background: linear-gradient(90deg, rgba(230,190,255,.95), transparent);
        }
        .vm-quote-dots span {
          width: 7px; height: 7px;
          flex: 0 0 auto;
          border-radius: 50%;
          background: #e7baff;
          box-shadow: 0 0 12px #c36bff, 0 0 22px rgba(195,107,255,.7);
          animation: vm-dot-pulse 1.8s ease-in-out infinite;
        }
        .vm-quote-dots span:nth-child(2) { width: 12px; height: 12px; animation-delay: .25s; }
        .vm-quote-dots span:nth-child(3) { animation-delay: .5s; }
        .vm-quote-side {
          position: relative;
          flex: 0 0 auto;
          width: 96px;
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 76px;
          color: rgba(255,255,255,.9);
          font-size: 42px;
          text-align: center;
          text-shadow: 0 0 20px rgba(64,210,255,.9);
          animation: vm-orbit-float 6s ease-in-out infinite;
        }
        .vm-quote-side:before,
        .vm-quote-side:after {
          content: "";
          position: absolute;
          width: 28px;
          height: 46px;
          border-radius: 100% 0 100% 0;
          background: linear-gradient(145deg, rgba(132,222,255,.75), rgba(151,83,255,.08));
          transform: rotate(-35deg);
          filter: drop-shadow(0 0 8px rgba(110,191,255,.45));
        }
        .vm-quote-side:before { top: 4px; right: 20px; }
        .vm-quote-side:after { top: 26px; right: 50px; transform: rotate(45deg) scale(.8); }

        /* ---------- LAYOUT ---------- */
        .vm-error {
          margin: 0 0 14px; padding: 11px 14px; border: 1px solid #fecdd3; border-radius: 12px;
          background: #fff1f2; color: #9f1239; font-size: 12px; line-height: 1.5;
        }
        .vm-grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, .9fr) minmax(0, 1.1fr);
          gap: 18px;
          align-items: stretch;
        }
        .vm-col { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
        .vm-col-left > .vm-card, .vm-col-assistant > .vm-card { flex: 1; }

        .vm-card {
          min-width: 0;
          display: flex;
          flex-direction: column;
          background: #fff;
          border: 1px solid var(--vm-line);
          border-radius: 20px;
          padding: 18px;
          box-shadow: 0 7px 24px rgba(48,34,62,.05);
          transition: box-shadow .22s ease;
        }
        .vm-card:hover { box-shadow: 0 12px 30px rgba(48,34,62,.09); }
        .vm-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
        .vm-title-wrap { display: flex; gap: 11px; align-items: center; min-width: 0; }
        .vm-icon {
          flex: 0 0 38px; width: 38px; height: 38px; display: grid; place-items: center;
          border-radius: 12px; background: #E4F0E9; color: #187F78; font-size: 18px;
          transition: transform .25s ease;
        }
        .vm-card:hover .vm-icon { transform: translateY(-2px) rotate(-4deg); }
        .vm-card h2 { margin: 0; font: 700 16px 'Manrope', sans-serif; letter-spacing: -.3px; color: #30223E; }
        .vm-card-sub { margin: 3px 0 0; color: var(--vm-muted); font-size: 11.5px; line-height: 1.45; }
        .vm-tag {
          display: inline-flex; align-items: center; gap: 7px; padding: 6px 10px; border-radius: 999px;
          background: #f1ecf4; color: #5d5069; font-size: 11px; font-weight: 700; white-space: nowrap;
        }
        .vm-tag.active { background: #e4f4ec; color: #13784b; }
        .vm-dot { width: 7px; height: 7px; border-radius: 50%; }

        /* ---------- CAMERA ---------- */
        .vm-video {
          position: relative; width: 100%; aspect-ratio: 16/9; overflow: hidden; border-radius: 14px;
          background: radial-gradient(circle at 50% 35%, #3a2c4a, #1a1224 72%);
          border: 1px solid #2f2340;
        }
        .vm-video video { display: block; width: 100%; height: 100%; object-fit: contain; }
        .vm-video-placeholder {
          position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center;
          align-items: center; gap: 8px; color: #e6dcee; text-align: center; pointer-events: none;
        }
        .vm-camera-symbol { width: 46px; height: 46px; display: grid; place-items: center; border-radius: 15px; background: rgba(255,255,255,.09); font-size: 22px; }
        .vm-video-placeholder strong { font: 600 13px 'Manrope', sans-serif; }
        .vm-video-placeholder span { color: #b7a9c4; font-size: 11.5px; }
        .vm-bbox { position: absolute; border: 2px solid #5ee6a8; border-radius: 5px; pointer-events: none; box-shadow: 0 0 0 1px rgba(0,0,0,.15); }
        .vm-box-label { position: absolute; top: -22px; left: -2px; padding: 3px 7px; border-radius: 5px 5px 5px 0; background: #12a66a; color: white; font-size: 10px; font-weight: 700; white-space: nowrap; }
        .vm-camera-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 13px 0; }

        .vm-btn {
          display: inline-flex; justify-content: center; align-items: center; gap: 8px; min-height: 42px;
          border: 1px solid transparent; border-radius: 11px; padding: 9px 16px;
          font: 600 13px 'DM Sans', sans-serif; cursor: pointer;
          transition: transform .18s ease, background .18s ease, box-shadow .18s ease;
        }
        .vm-btn:hover:not(:disabled) { transform: translateY(-1px); }
        .vm-btn:active:not(:disabled) { transform: translateY(0); }
        .vm-btn:focus-visible, .vm-page input:focus-visible { outline: 3px solid #E8B982; outline-offset: 3px; }
        .vm-btn:disabled { opacity: .5; cursor: not-allowed; }
        .vm-btn-primary { background: #187F78; color: white; box-shadow: 0 5px 12px rgba(24,127,120,.20); }
        .vm-btn-primary:hover:not(:disabled) { background: #12665f; }
        .vm-btn-danger { background: #fff1f2; color: #be123c; border-color: #ffe0e5; }
        .vm-btn-quiet { background: #f3eef6; color: #42334f; border-color: #e6dded; }

        .vm-stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
        .vm-stat { padding: 10px 13px; border-radius: 12px; background: var(--vm-soft); border: 1px solid #ece5ee; }
        .vm-stat span { display: block; color: #7b6e86; font-size: 11px; font-weight: 600; }
        .vm-stat strong { display: block; margin-top: 3px; color: #30223E; font: 700 20px 'Manrope', sans-serif; }

        .vm-sees-head { margin-bottom: 8px; }
        .vm-sees-head h2 { font-size: 14px; }
        .vm-detection-list {
          display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;
          max-height: 136px; overflow: auto; padding-right: 2px;
        }
        .vm-detection-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 11px; border: 1px solid #efe8f1; border-radius: 11px; font-size: 12px; transition: transform .2s ease, border-color .2s ease, background .2s ease; }
        .vm-detection-item:hover { transform: translateY(-2px); border-color: #b9d9cd; background: #f7fbf8; }
        .vm-detection-item strong { text-transform: capitalize; }
        .vm-confidence { color: #7b6e86; font-size: 10px; white-space: nowrap; }
        .vm-empty { padding: 14px; border: 1px dashed #d9cfe0; border-radius: 12px; color: #7b6e86; font-size: 12px; text-align: center; background: #fcfaf7; line-height: 1.5; }

        /* ---------- ASSISTANT (CENTRE OF ATTENTION) ---------- */
        .vm-assistant-card {
          position: relative;
          overflow: hidden;
          color: #fff;
          padding: 20px 20px 18px;
          border: 1px solid rgba(255,255,255,.14);
          background: radial-gradient(120% 70% at 50% 0%, #4d3763 0%, #30223E 52%, #221631 100%);
          box-shadow: 0 24px 54px rgba(48,34,62,.36), 0 0 0 1px rgba(47,196,184,.2);
        }
        .vm-assistant-card:hover { box-shadow: 0 28px 60px rgba(48,34,62,.42), 0 0 0 1px rgba(47,196,184,.3); }
        .vm-assistant-card:before {
          content: "";
          position: absolute;
          width: 340px; height: 340px;
          left: 50%; top: -110px;
          transform: translateX(-50%);
          background: radial-gradient(circle, rgba(47,196,184,.30), transparent 65%);
          pointer-events: none;
        }
        .vm-assistant-card:after {
          content: "";
          position: absolute;
          width: 260px; height: 260px;
          right: -110px; bottom: -110px;
          background: radial-gradient(circle, rgba(190,91,255,.22), transparent 68%);
          pointer-events: none;
        }
        .vm-assistant-card > * { position: relative; z-index: 1; }
        .vm-assistant-card h2 { color: #fff; }
        .vm-assistant-card .vm-card-sub { color: rgba(255,255,255,.66); }
        .vm-assistant-card .vm-icon { background: rgba(255,255,255,.1); color: #7fe3d9; }
        .vm-assistant-card .vm-tag { background: rgba(255,255,255,.12); color: #d9f5f1; }

        .vm-assistant-center { text-align: center; padding: 0 4px; }

        .vm-orb-stage {
          position: relative;
          width: 164px; height: 164px;
          margin: 2px auto 6px;
          display: grid; place-items: center;
        }
        .vm-orb-ring {
          position: absolute; inset: 0; border-radius: 50%;
          border: 1.5px solid rgba(127,227,217,.38);
          animation: vm-ring-breathe 4s ease-in-out infinite;
        }
        .vm-orb-ring.r2 { inset: 16px; animation-delay: .6s; border-color: rgba(127,227,217,.26); }
        .vm-orb-stage.listening .vm-orb-ring { border-color: rgba(255,120,140,.55); animation: vm-ring-ping 1.7s ease-out infinite; }
        .vm-orb-stage.listening .vm-orb-ring.r2 { animation-delay: .55s; }
        .vm-orb-stage.speaking .vm-orb-ring { border-color: rgba(190,160,255,.5); animation: vm-ring-breathe 1.4s ease-in-out infinite; }
        .vm-orb-stage.processing .vm-orb-ring { border-color: rgba(255,190,100,.45); animation: vm-ring-breathe 1.8s ease-in-out infinite; }

        .vm-mic-orb {
          position: relative; z-index: 1;
          width: 98px; height: 98px; display: grid; place-items: center; border-radius: 50%;
          color: #fff;
          background: linear-gradient(145deg, #34cfc2, #187F78);
          box-shadow: 0 0 44px rgba(47,196,184,.55), 0 12px 28px rgba(0,0,0,.35), inset 0 2px 0 rgba(255,255,255,.35);
          border: 0; padding: 0; cursor: pointer; font: inherit;
          transform: scale(calc(1 + var(--vm-level, 0) * .16));
          transition: background .3s ease, box-shadow .3s ease, transform .09s linear;
        }
        .vm-mic-orb.ready { animation: vm-soft-glow 4s ease-in-out infinite; }
        .vm-mic-orb.listening {
          background: linear-gradient(145deg, #ee6a82, #A83D50);
          box-shadow: 0 0 46px rgba(238,106,130,.6), 0 12px 28px rgba(0,0,0,.35), inset 0 2px 0 rgba(255,255,255,.3);
        }
        .vm-mic-orb.speaking {
          background: linear-gradient(145deg, #a98bff, #5b3aa8);
          box-shadow: 0 0 46px rgba(169,139,255,.55), 0 12px 28px rgba(0,0,0,.35), inset 0 2px 0 rgba(255,255,255,.3);
          animation: vm-breathe 1.2s ease-in-out infinite;
        }
        .vm-mic-orb.processing {
          background: linear-gradient(145deg, #ffbf6b, #c77a14);
          box-shadow: 0 0 46px rgba(255,191,107,.5), 0 12px 28px rgba(0,0,0,.35), inset 0 2px 0 rgba(255,255,255,.3);
          animation: vm-breathe 1.6s ease-in-out infinite;
        }
        .vm-mic-orb.ready:hover { transform: scale(1.05); }
        .vm-mic-orb:focus-visible { outline: 3px solid #E8B982; outline-offset: 6px; }
        .vm-mic-orb:disabled { cursor: progress; }
        .vm-eq { display: flex; gap: 4px; align-items: center; height: 38px; }
        .vm-eq i { display: block; width: 5px; height: 100%; border-radius: 3px; background: #fff; animation: vm-eq-bar 1s ease-in-out infinite; }
        .vm-eq i:nth-child(2) { animation-delay: .15s; }
        .vm-eq i:nth-child(3) { animation-delay: .3s; }
        .vm-eq i:nth-child(4) { animation-delay: .45s; }
        .vm-eq i:nth-child(5) { animation-delay: .6s; }
        .vm-dots3 { display: flex; gap: 6px; }
        .vm-dots3 i { display: block; width: 9px; height: 9px; border-radius: 50%; background: #fff; animation: vm-dot-bounce 1.1s ease-in-out infinite; }
        .vm-dots3 i:nth-child(2) { animation-delay: .18s; }
        .vm-dots3 i:nth-child(3) { animation-delay: .36s; }

        .vm-tap-hint { display: block; margin-top: 2px; color: rgba(255,255,255,.72); font-size: 11.5px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; }
        .vm-assistant-center h3 { margin: 10px 0 5px; font: 800 20px 'Manrope', sans-serif; letter-spacing: -.4px; color: #fff; }
        .vm-assistant-center p { margin: 0 auto; max-width: 340px; min-height: 36px; color: rgba(255,255,255,.72); font-size: 12.5px; line-height: 1.5; }
        .vm-status {
          display: inline-flex; align-items: center; gap: 7px; margin-top: 10px; padding: 6px 12px; border-radius: 999px;
          background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.14); color: #f1ecf6; font-size: 11px; font-weight: 700;
        }
        .vm-status-dot { width: 7px; height: 7px; border-radius: 50%; background: #3ddc97; }
        .vm-status.listening .vm-status-dot { background: #ff7a90; animation: vm-blink 1s infinite; }
        .vm-status.speaking .vm-status-dot { background: #b79bff; animation: vm-blink 1s infinite; }
        .vm-status.processing .vm-status-dot { background: #ffbf6b; animation: vm-blink 1s infinite; }

        .vm-voice-actions { display: grid; grid-template-columns: 1.7fr 1fr; gap: 10px; margin: 16px 0 14px; }
        .vm-voice-actions .vm-btn { width: 100%; }
        .vm-btn-mic {
          min-height: 50px; font-size: 14px; font-weight: 700; color: #fff;
          background: linear-gradient(135deg, #2fc4b8, #187F78);
          box-shadow: 0 8px 20px rgba(24,127,120,.4);
        }
        .vm-btn-mic:hover:not(:disabled) { box-shadow: 0 10px 26px rgba(47,196,184,.5); }
        .vm-btn-mic.is-listening { background: linear-gradient(135deg, #ee6a82, #A83D50); box-shadow: 0 8px 20px rgba(168,61,80,.45); }
        .vm-btn-ghost { min-height: 50px; color: #f1ecf6; background: rgba(255,255,255,.1); border-color: rgba(255,255,255,.18); }
        .vm-btn-ghost:hover:not(:disabled) { background: rgba(255,255,255,.16); }

        .vm-label { display: block; margin-bottom: 6px; color: #8a7d95; font-size: 10px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; }
        .vm-assistant-card .vm-label { color: rgba(255,255,255,.55); }
        .vm-message { padding: 11px 13px; border-radius: 12px; background: var(--vm-soft); color: #3e3149; font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; min-height: 44px; }
        .vm-assistant-card .vm-message { background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.12); color: #f1ecf6; }
        .vm-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
        .vm-chip { padding: 5px 10px; border-radius: 999px; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.15); color: rgba(255,255,255,.88); font-size: 11px; }
        .vm-help { margin-top: 14px; }

        /* ---------- CONVERSATION + UPLOAD ---------- */
        .vm-chat-card { flex: 1; min-height: 0; }
        .vm-chat-history {
          display: flex; flex-direction: column; gap: 8px;
          flex: 1 1 0; min-height: 150px; overflow-y: auto;
          padding: 10px; border: 1px solid #f0e9f3; border-radius: 14px; background: #fcfaf7;
          scroll-behavior: smooth;
        }
        .vm-chat-row { max-width: 94%; padding: 9px 12px; border-radius: 12px; font-size: 11.5px; line-height: 1.55; overflow-wrap: anywhere; }
        .vm-chat-row.user { align-self: flex-end; background: #E4F0E9; color: #245b55; border-bottom-right-radius: 4px; }
        .vm-chat-row.assistant { align-self: flex-start; background: #f1ecf4; color: #3e3149; border-bottom-left-radius: 4px; }
        .vm-chat-role { display: block; margin-bottom: 3px; font-size: 9px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; opacity: .7; }
        .vm-chat-empty { flex: 1; display: grid; place-items: center; min-height: 110px; }

        .vm-upload { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; border: 1px dashed #cfc3d8; border-radius: 14px; padding: 12px; background: #fcfaf7; }
        .vm-upload input { width: 100%; color: #5d5069; font: 12px 'DM Sans', sans-serif; }
        .vm-upload input::file-selector-button {
          margin-right: 10px; padding: 7px 12px; border: 0; border-radius: 8px;
          background: #E4F0E9; color: #187F78; font: 600 12px 'DM Sans', sans-serif; cursor: pointer;
        }
        .vm-upload-preview { display: block; flex: 0 0 100%; width: 100%; max-height: 96px; border-radius: 10px; object-fit: contain; }
        .vm-btn-choose { min-height: 38px; padding: 7px 14px; background: #E4F0E9; color: #187F78; border-color: #cfe5da; }
        .vm-btn-choose:hover:not(:disabled) { background: #d7eadf; }
        .vm-upload-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #5d5069; font-size: 12px; }

        /* ---------- FOOTER NOTES ---------- */
        .vm-safety { display: flex; gap: 11px; align-items: flex-start; padding: 11px 15px; margin-top: 18px; border: 1px solid #f4dfb6; border-radius: 14px; background: #fff8eb; color: #76552c; }
        .vm-safety-icon { font-size: 17px; line-height: 1.3; }
        .vm-safety strong { display: block; margin-bottom: 2px; font-size: 12px; }
        .vm-safety p { margin: 0; font-size: 11px; line-height: 1.55; }
        .vm-support { margin: 10px 0 0; text-align: center; color: #8e8198; font-size: 11px; }

        /* ---------- RESPONSIVE ---------- */
        @media (max-width: 1100px) {
          .vm-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .vm-col-assistant { grid-column: 1 / -1; order: -1; }
        }
        @media (max-width: 800px) {
          .vm-page { padding: 16px 14px 32px; }
          .vm-hero { padding: 12px 18px; gap: 16px; }
          .vm-quote-symbol { width: 74px; }
          .vm-quote-side { display: none; }
        }
        @media (max-width: 720px) {
          .vm-grid { grid-template-columns: 1fr; }
          .vm-chat-history { flex: none; height: 260px; }
        }
        @media (max-width: 520px) {
          .vm-hero { flex-direction: column; text-align: center; gap: 8px; }
          .vm-quote-symbol { width: auto; min-height: 66px; border-right: 0; border-bottom: 1px solid rgba(255,255,255,.25); padding: 0 24px 6px; }
          .vm-card { padding: 15px; border-radius: 16px; }
          .vm-detection-list { grid-template-columns: 1fr; }
          .vm-voice-actions { grid-template-columns: 1fr; }
        }

        /* ---------- MOTION ---------- */
        @keyframes vm-gradient-drift { 0%, 100% { background-position: 0% 50%; } 50% { background-position: 100% 50%; } }
        @keyframes vm-page-enter { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes vm-orbit-float { 0%, 100% { transform: translate3d(0,0,0) rotate(0deg); } 50% { transform: translate3d(-12px,9px,0) rotate(5deg); } }
        @keyframes vm-card-enter { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes vm-soft-glow {
          0%, 100% { box-shadow: 0 0 40px rgba(47,196,184,.45), 0 12px 28px rgba(0,0,0,.35), inset 0 2px 0 rgba(255,255,255,.35); }
          50% { box-shadow: 0 0 62px rgba(47,196,184,.7), 0 12px 28px rgba(0,0,0,.35), inset 0 2px 0 rgba(255,255,255,.35); }
        }
        @keyframes vm-symbol-glow { 0%, 100% { transform: scale(1); filter: drop-shadow(0 0 4px rgba(185,107,255,.35)); } 50% { transform: scale(1.06); filter: drop-shadow(0 0 13px rgba(185,107,255,.9)); } }
        @keyframes vm-dot-pulse { 0%, 100% { opacity: .55; transform: scale(.85); } 50% { opacity: 1; transform: scale(1.18); } }
        @keyframes vm-symbol-orbit { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        @keyframes vm-breathe { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.06); } }
        @keyframes vm-blink { 50% { opacity: .35; } }
        @keyframes vm-ring-breathe { 0%, 100% { transform: scale(.92); opacity: .4; } 50% { transform: scale(1); opacity: .9; } }
        @keyframes vm-ring-ping { 0% { transform: scale(.62); opacity: .9; } 100% { transform: scale(1.12); opacity: 0; } }
        @keyframes vm-eq-bar { 0%, 100% { transform: scaleY(.25); } 50% { transform: scaleY(1); } }
        @keyframes vm-dot-bounce { 0%, 80%, 100% { transform: translateY(0); opacity: .6; } 40% { transform: translateY(-7px); opacity: 1; } }

        .vm-page { animation: vm-page-enter .65s ease-out both; }
        .vm-hero { animation: vm-gradient-drift 12s ease-in-out infinite; }
        .vm-hero:after { animation: vm-orbit-float 8s ease-in-out infinite; }
        .vm-card { animation: vm-card-enter .65s ease both; }
        .vm-col-left > .vm-card { animation-delay: .08s; }
        .vm-col-assistant > .vm-card { animation-delay: .14s; }
        .vm-col-middle > .vm-card:first-child { animation-delay: .2s; }
        .vm-col-middle > .vm-card:last-child { animation-delay: .26s; }

        @media (prefers-reduced-motion: reduce) {
          .vm-page *, .vm-page *:before, .vm-page *:after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
        }
      `}</style>

      <header className="vm-hero" aria-label="Assistive vision inspiration">
        <div className="vm-quote-symbol" aria-hidden="true">
          <svg viewBox="0 0 100 120" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="49" cy="15" r="10" fill="white" />
            <path d="M48 31 L37 55 L25 75 M42 47 L61 61 L76 83 M39 55 L49 82 L35 108 M49 82 L66 106" stroke="white" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"/>
            <path d="M62 61 L88 108" stroke="#D9C5FF" strokeWidth="3.5" strokeLinecap="round"/>
          </svg>
        </div>
        <div className="vm-quote-copy">
          <p className="vm-quote-text">“A little more awareness, a little more confidence.”</p>
          <span className="vm-quote-subtext">Explore your surroundings. Discover what is around you.</span>
          <div className="vm-quote-dots" aria-hidden="true"><span /><span /><span /></div>
        </div>
        <div className="vm-quote-side" aria-hidden="true">✦</div>
      </header>

      {error && <div className="vm-error" role="alert">⚠ {error}</div>}

      <div className="vm-grid">
        {/* LEFT: CAMERA + DETECTIONS */}
        <div className="vm-col vm-col-left">
          <section className="vm-card" aria-labelledby="vm-camera-heading">
            <div className="vm-card-head">
              <div className="vm-title-wrap">
                <div className="vm-icon" aria-hidden="true">⌖</div>
                <div>
                  <h2 id="vm-camera-heading">Live environment</h2>
                  <p className="vm-card-sub">Camera-based object detection</p>
                </div>
              </div>
              <span className={`vm-tag ${isCameraOn ? "active" : ""}`}>
                <span className="vm-dot" style={{ background: isCameraOn ? "#16a36a" : "#a79bb2" }} />
                {isCameraOn ? "Camera active" : "Camera off"}
              </span>
            </div>

            <div className="vm-video">
              <video ref={videoRef} autoPlay muted playsInline aria-label="Live camera preview" />
              {detections.map((item, index) => {
                if (!item.bbox) return null;
                const { x1, y1, x2, y2 } = item.bbox;
                return (
                  <div
                    key={`${item.object}-${index}`}
                    className="vm-bbox"
                    style={{
                      left: `${x1 * 100}%`,
                      top: `${y1 * 100}%`,
                      width: `${(x2 - x1) * 100}%`,
                      height: `${(y2 - y1) * 100}%`,
                    }}
                  >
                    <span className="vm-box-label">
                      {item.object} {Math.round((item.confidence || 0) * 100)}%
                    </span>
                  </div>
                );
              })}
              {!isCameraOn && (
                <div className="vm-video-placeholder">
                  <div className="vm-camera-symbol" aria-hidden="true">◎</div>
                  <strong>Your camera preview will appear here</strong>
                  <span>Start the camera when you're ready.</span>
                </div>
              )}
            </div>

            <div className="vm-camera-actions">
              {!isCameraOn ? (
                <button className="vm-btn vm-btn-primary" onClick={startCamera}>▶ Start camera</button>
              ) : (
                <button className="vm-btn vm-btn-danger" onClick={stopCamera}>■ Stop camera</button>
              )}
              <span className="vm-tag">{isLoading ? "Detecting…" : "Live detection"}</span>
            </div>

            <div className="vm-stats">
              <div className="vm-stat">
                <span>Objects detected</span>
                <strong aria-live="polite">{detections.length}</strong>
              </div>
              <div className="vm-stat">
                <span>Detection status</span>
                <strong style={{ fontSize: 16, marginTop: 6 }}>
                  {isLoading ? "Scanning…" : isCameraOn ? "Active" : "Standby"}
                </strong>
              </div>
            </div>

            <div className="vm-sees-head">
              <h2>What JyotirMitra sees</h2>
              <p className="vm-card-sub">Detected objects and estimated image position</p>
            </div>
            {detections.length > 0 ? (
              <div className="vm-detection-list" aria-live="polite">
                {detections.map((item, index) => (
                  <div className="vm-detection-item" key={`${item.object}-${index}`}>
                    <strong>{item.object}</strong>
                    <span className="vm-confidence">
                      {getPosition(Number(item.x_center ?? 0.5))} · {Math.round((item.confidence || 0) * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="vm-empty">
                {isCameraOn
                  ? "No objects detected in the current frame. Keep the camera steady and try again."
                  : "No detections yet. Start the camera or upload an image to begin."}
              </div>
            )}
          </section>
        </div>

        {/* MIDDLE: CONVERSATION + IMAGE UPLOAD */}
        <div className="vm-col vm-col-middle">
          <section className="vm-card vm-chat-card" aria-labelledby="vm-chat-heading">
            <div className="vm-card-head">
              <div className="vm-title-wrap">
                <div className="vm-icon" aria-hidden="true">✎</div>
                <div>
                  <h2 id="vm-chat-heading">Recent conversation</h2>
                  <p className="vm-card-sub">Your last few questions and answers</p>
                </div>
              </div>
            </div>
            {conversationHistory.length > 0 ? (
              <div className="vm-chat-history" aria-label="Recent conversation" ref={chatScrollRef}>
                {conversationHistory.map((message, index) => (
                  <div key={`${index}-${message.role}`} className={`vm-chat-row ${message.role}`}>
                    <span className="vm-chat-role">{message.role === "user" ? "You asked" : "JyotirMitra"}</span>
                    {message.content}
                  </div>
                ))}
              </div>
            ) : (
              <div className="vm-chat-empty">
                <div className="vm-empty" style={{ width: "100%" }}>
                  Your conversation with JyotirMitra will appear here.
                </div>
              </div>
            )}
          </section>

          <section className="vm-card" aria-labelledby="vm-upload-heading">
            <div className="vm-card-head" style={{ marginBottom: 12 }}>
              <div className="vm-title-wrap">
                <div className="vm-icon" aria-hidden="true">▧</div>
                <div>
                  <h2 id="vm-upload-heading">Explore an image</h2>
                  <p className="vm-card-sub">Upload a photo for object detection</p>
                </div>
              </div>
            </div>
            <div className="vm-upload">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                hidden
                tabIndex={-1}
                aria-hidden="true"
              />
              <button
                type="button"
                ref={uploadButtonRef}
                className="vm-btn vm-btn-choose"
                onClick={openFilePicker}
                aria-label="Choose an image to analyse"
              >
                ▧ Choose image
              </button>
              <span className="vm-upload-name">{file ? file.name : "No image selected"}</span>
              {preview && <img src={preview} alt="Selected image preview" className="vm-upload-preview" />}
            </div>
            <button
              className="vm-btn vm-btn-primary"
              style={{ width: "100%", marginTop: 12 }}
              onClick={handleUploadDetection}
              disabled={!file || isLoading}
            >
              {isLoading ? "Analysing image…" : "⌕ Detect objects"}
            </button>
          </section>
        </div>

        {/* RIGHT: VOICE ASSISTANT (FOCAL POINT) */}
        <div className="vm-col vm-col-assistant">
          <section className="vm-card vm-assistant-card" aria-labelledby="vm-assistant-heading">
            <div className="vm-card-head">
              <div className="vm-title-wrap">
                <div className="vm-icon" aria-hidden="true">♫</div>
                <div>
                  <h2 id="vm-assistant-heading">Talk to JyotirMitra</h2>
                  <p className="vm-card-sub">Your voice-powered AI companion</p>
                </div>
              </div>
              <span className="vm-tag">AI assistant</span>
            </div>

            <div className="vm-assistant-center" aria-live="polite">
              <div className={`vm-orb-stage ${assistantStatusClass}`}>
                <span className="vm-orb-ring r1" aria-hidden="true" />
                <span className="vm-orb-ring r2" aria-hidden="true" />
                <button
                  type="button"
                  ref={orbRef}
                  className={`vm-mic-orb ${assistantStatusClass}`}
                  onClick={handleMicTap}
                  disabled={isTranscribing || isThinking}
                  aria-pressed={isListening}
                  aria-label={
                    isListening
                      ? "Stop listening"
                      : isSpeaking
                      ? "Stop speaking and start listening"
                      : "Tap to talk to JyotirMitra"
                  }
                >
                  {isSpeaking ? (
                    <span className="vm-eq"><i /><i /><i /><i /><i /></span>
                  ) : isThinking || isTranscribing ? (
                    <span className="vm-dots3"><i /><i /><i /></span>
                  ) : (
                    <MicIcon />
                  )}
                </button>
              </div>
              <span className="vm-tap-hint" aria-hidden="true">
                {isListening
                  ? "Tap to finish"
                  : isSpeaking
                  ? "Tap to interrupt and speak"
                  : isThinking || isTranscribing
                  ? "Please wait"
                  : "Tap the microphone to talk"}
              </span>
              <h3>
                {isListening
                  ? "I'm listening…"
                  : isSpeaking
                  ? "Speaking to you"
                  : isTranscribing
                  ? "Understanding your words…"
                  : isThinking
                  ? "Thinking through your question…"
                  : "What would you like to know?"}
              </h3>
              <p>
                {isListening
                  ? "Speak naturally. I'll stop when you pause, or tap the microphone to finish."
                  : isSpeaking
                  ? "You can stop the audio whenever you need."
                  : "Say a command like “open camera”, or ask about the objects around you."}
              </p>
              <div className={`vm-status ${assistantStatusClass}`}>
                <span className="vm-status-dot" />
                Assistant status: {assistantStatus}
              </div>
            </div>

            <div className="vm-voice-actions">
              <button
                className={`vm-btn vm-btn-mic ${isListening ? "is-listening" : ""}`}
                onClick={isListening ? stopVoiceRecording : startVoiceAssistant}
                disabled={isSpeaking || isTranscribing || isThinking}
                aria-label={isListening ? "Stop listening" : "Start listening"}
              >
                {isListening ? "■ Stop listening" : isTranscribing ? "◌ Transcribing…" : "🎙 Start listening"}
              </button>
              <button className="vm-btn vm-btn-ghost" onClick={stopSpeaking} disabled={!isSpeaking}>
                ■ Stop speaking
              </button>
            </div>

            <div className="vm-transcript">
              <span className="vm-label">Recognized voice</span>
              <div className="vm-message" aria-live="polite">
                {liveTranscript || "Your spoken question will appear here."}
              </div>
            </div>

            <div className="vm-help">
              <span className="vm-label">Voice commands</span>
              <div className="vm-chips">
                <span className="vm-chip">“Open camera”</span>
                <span className="vm-chip">“Close camera”</span>
                <span className="vm-chip">“Repeat”</span>
                <span className="vm-chip">“Stop speaking”</span>
                <span className="vm-chip">“Upload an image”</span>
              </div>
              <span className="vm-label" style={{ marginTop: 12 }}>Try asking</span>
              <div className="vm-chips">
                <span className="vm-chip">“Describe what you can see”</span>
                <span className="vm-chip">“Where is the person?”</span>
                <span className="vm-chip">“How many chairs are visible?”</span>
                <span className="vm-chip">“Is there a bottle?”</span>
              </div>
            </div>
          </section>
        </div>
      </div>

      <aside className="vm-safety" aria-label="Important safety information">
        <div className="vm-safety-icon" aria-hidden="true">ⓘ</div>
        <div>
          <strong>A helpful reminder: JyotirMitra is an assistive companion, not a navigation device.</strong>
          <p>Object detection and left/centre/right positions are estimates based on the camera image. They do not measure distance, depth, obstacles or whether a path is safe. Please continue using your white cane or other established mobility aids, and use your own judgement when moving around.</p>
        </div>
      </aside>

      <p className="vm-support">Take your time. There's no rush — JyotirMitra is here to help you explore what the camera can identify. ✨</p>
    </main>
  );
}

export default FindObject;
