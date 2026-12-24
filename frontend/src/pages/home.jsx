import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

function Home() {
  const navigate = useNavigate();
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const audioStreamRef = useRef(null);
  const isTranscribingRef = useRef(false);
  const recognitionRef = useRef(null);
  const silenceIntervalRef = useRef(null);
  const audioContextRef = useRef(null);
  const heardSpeechRef = useRef(true);
  const SpeechRecognitionAPI =
    typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  const API_URL = "http://127.0.0.1:8000";
  const [listening, setListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState(
    "Hello! I'm Prabha, your AI assistant. How can I help you today?"
  );
  const [voiceSupported, setVoiceSupported] = useState(true);

  const features = [
    {
      number: "01",
      icon: "📖",
      title: "Smart Reader",
      subtitle: "Let written words be heard.",
      description: "Read printed and handwritten text from an image with OCR and listen through speech output.",
      path: "/reader",
      tone: "lavender",
      command: "Say: Open Smart Reader",
    },
    {
      number: "02",
      icon: "🌿",
      title: "Explore Surroundings",
      subtitle: "Understand the space around you.",
      description: "Use AI-powered visual understanding and scene descriptions to learn more about your surroundings.",
      path: "/explore",
      tone: "mint",
      command: "Say: Explore surroundings",
    },
    {
      number: "03",
      icon: "🔎",
      title: "Find Objects",
      subtitle: "Discover what's around you.",
      description: "Use your camera and object detection to identify objects and their estimated image positions.",
      path: "/find-object",
      tone: "blue",
      command: "Say: Find objects",
    },
    {
      number: "04",
      icon: "🎙️",
      title: "AI Voice Assistant",
      subtitle: "Ask. Listen. Understand.",
      description: "Ask questions about detected objects and receive context-aware spoken answers.",
      path: "/find-object",
      tone: "pink",
      command: "Say: Open voice assistant",
    },
    {
      number: "05",
      icon: "🆘",
      title: "Emergency Assistance",
      subtitle: "A quicker way to reach help.",
      description: "Open the emergency assistance page to access the available support options.",
      path: "/emergency",
      tone: "rose",
      command: "Say: Emergency",
    },
    {
      number: "06",
      icon: "🕘",
      title: "Activity History",
      subtitle: "Return to your recent activity.",
      description: "Visit your activity history and review previous activities.",
      path: "/history",
      tone: "gold",
      command: "Say: Open history",
    },
  ];

  const welcomeMessage =
    "Hello! I'm Prabha, your AI assistant. Welcome to JyotirMitra. " +
    "I can help you read printed and handwritten text using Smart Reader, " +
    "explore your surroundings, identify objects, answer your questions, " +
    "provide emergency assistance, and review your activity history. " +
    "You can speak to me or select any feature on the screen. " +
    "What would you like me to help you with today?";

  const highlights = [
    { icon: "👁️", title: "AI-powered vision", text: "Computer vision helps interpret visual information." },
    { icon: "🔊", title: "Audio accessibility", text: "Speech output and voice interaction make information easier to access." },
    { icon: "⚡", title: "Real-time assistance", text: "Camera-based features can describe detected objects as the scene changes." },
    { icon: "🤖", title: "Intelligent interaction", text: "Ask questions and receive context-aware responses from the assistant." },
  ];

  const speak = (message) => {
    if (!("speechSynthesis" in window)) {
      setVoiceStatus(message);
      return;
    }
    window.speechSynthesis.cancel();
    // Spell it out for the voice only, so "AI" isn't read as the word "I".
    const spoken = message.replace(/JyotirMitra/gi, "Jyotir Mitra").replace(/\bAI\b/g, "A I");
    const utterance = new SpeechSynthesisUtterance(spoken);
    utterance.lang = "en-IN";
    utterance.rate = 0.92;
    window.speechSynthesis.speak(utterance);
    setVoiceStatus(message);
  };

  const stopListening = () => {
    const recognition = recognitionRef.current;
    if (recognition) {
      setVoiceStatus("Finishing…");
      try { recognition.stop(); } catch {}
      return;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === "recording") {
      setVoiceStatus("Finishing your recording…");
      recorder.stop();
    }
  };

  const handleVoiceResult = (transcript) => {
    const command = transcript.toLowerCase().replace(/[.,!?]/g, "").trim();
    if (!command) {
      setVoiceStatus("I couldn't hear a command. Tap the microphone and try again.");
      return;
    }

    // Emergency commands take priority over normal page navigation.
    // The Emergency page can use this navigation state to start its emergency workflow.
    const emergencyTerms = [
      "emergency", "sos", "help me", "i need help", "i am in danger",
      "i'm in danger", "call my emergency contact", "call emergency contact",
      "send my location", "share my location", "i need emergency help"
    ];
    const isEmergencyCommand = emergencyTerms.some((term) => command.includes(term));

    if (isEmergencyCommand) {
      window.speechSynthesis?.cancel();
      setVoiceStatus("Emergency request recognised. Opening Emergency Assistance.");
      speak("Emergency request recognised. Opening Emergency Assistance.");
      navigate("/emergency", {
        state: {
          emergencyActivated: true,
          source: "home-voice",
          transcript,
          activatedAt: Date.now()
        }
      });
      return;
    }

    if (command.includes("stop speaking") || command === "stop" || command.includes("be quiet")) {
      window.speechSynthesis?.cancel();
      setVoiceStatus("Speech stopped.");
      return;
    }

    const routes = [
      { terms: ["smart reader", "reader", "read text", "read this", "open reading"], path: "/reader", label: "Smart Reader" },
      { terms: ["explore surroundings", "explore", "surroundings", "guide me"], path: "/explore", label: "Explore Surroundings" },
      { terms: ["find object", "find objects", "object detection", "identify object"], path: "/find-object", label: "Find Objects" },
      { terms: ["voice assistant", "assistant", "talk to assistant"], path: "/find-object", label: "AI Voice Assistant" },
      { terms: ["history", "activity history", "previous activity"], path: "/history", label: "Activity History" },
      { terms: ["home", "go home", "main page"], path: "/", label: "Home" },
    ];

    const match = routes.find((item) => item.terms.some((term) => command.includes(term)));
    if (match) {
      speak(`Opening ${match.label}.`);
      window.setTimeout(() => navigate(match.path), 800);
    } else {
      speak(`I heard ${transcript}. I don't recognise that as a page command. Try saying open Smart Reader, explore surroundings, find objects, or I need emergency help.`);
    }
  };

  const sendAudioForTranscription = async (audioBlob) => {
    isTranscribingRef.current = true;
    setVoiceStatus("Transcribing your voice…");

    try {
      const formData = new FormData();
      const mime = audioBlob.type || "audio/webm";
      const extension = mime.includes("ogg") ? "ogg" : mime.includes("mp4") ? "mp4" : "webm";
      formData.append("file", audioBlob, `home-voice-command.${extension}`);

      const response = await fetch(`${API_URL}/api/transcribe`, {
        method: "POST",
        body: formData,
      });

      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error("The transcription server returned an unreadable response.");
      }

      if (!response.ok || !result.success) {
        throw new Error(result.detail || result.message || `Transcription failed (HTTP ${response.status}).`);
      }

      const transcript = String(result.transcript || "").trim();
      if (!transcript) {
        setVoiceStatus("I couldn't recognise any speech. Please try again and speak clearly.");
        return;
      }

      setVoiceStatus(`I heard: "${transcript}"`);
      handleVoiceResult(transcript);
    } catch (error) {
      console.error("Home voice transcription error:", error);
      setVoiceStatus(
        error.message?.includes("Failed to fetch")
          ? "Cannot reach the backend. Make sure FastAPI is running at http://127.0.0.1:8000."
          : error.message || "Voice transcription failed. Please try again."
      );
    } finally {
      isTranscribingRef.current = false;
    }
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

  // Used by the recorder fallback: stops recording automatically once you finish speaking.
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

        const silentFor = now - lastVoiceAt;
        const totalTime = now - startedAt;
        const finishedSpeaking = heardSpeechRef.current && silentFor > 1400;
        const heardNothing = !heardSpeechRef.current && totalTime > 7000;
        const tooLong = totalTime > 15000;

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

  // Fallback: record audio and send it to the Whisper backend.
  const startRecordingFallback = async () => {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setVoiceStatus("Voice input is not supported in this browser. Please use the latest Chrome or Edge.");
      return;
    }

    let stream;
    try {
      setVoiceStatus("Requesting microphone access…");
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      audioStreamRef.current = stream;

      const supportedTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus",
        "audio/ogg",
        "audio/mp4",
      ];
      const mimeType = supportedTypes.find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) {
        throw new Error("This browser does not support a compatible recording format.");
      }

      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      heardSpeechRef.current = true;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      recorder.onerror = (event) => {
        console.error("MediaRecorder error:", event);
        stopSilenceDetection();
        setListening(false);
        setVoiceStatus("There was a microphone recording error. Please try again.");
      };

      recorder.onstop = async () => {
        stopSilenceDetection();
        setListening(false);
        const activeStream = audioStreamRef.current;
        if (activeStream) {
          activeStream.getTracks().forEach((track) => track.stop());
          audioStreamRef.current = null;
        }

        const audioBlob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        audioChunksRef.current = [];

        if (!heardSpeechRef.current) {
          setVoiceStatus("I didn't hear anything. Tap the microphone and try again.");
          return;
        }
        if (!audioBlob.size) {
          setVoiceStatus("No audio was recorded. Tap the microphone and try again.");
          return;
        }
        await sendAudioForTranscription(audioBlob);
      };

      recorder.start();
      setListening(true);
      setVoiceStatus("Listening… Speak your command. I'll stop when you pause, or tap the microphone to finish.");
      startSilenceDetection(stream);
    } catch (error) {
      console.error("Microphone start error:", error);
      if (stream) stream.getTracks().forEach((track) => track.stop());
      audioStreamRef.current = null;
      stopSilenceDetection();
      setListening(false);

      const message =
        error.name === "NotAllowedError" || error.name === "PermissionDeniedError"
          ? "Microphone permission is blocked. Click the lock icon in the address bar and allow the microphone."
          : error.name === "NotFoundError" || error.name === "DevicesNotFoundError"
          ? "No microphone was found. Connect or enable a microphone and try again."
          : error.name === "NotReadableError"
          ? "The microphone is being used by another app. Close that app and try again."
          : error.message || "Unable to start microphone recording.";
      setVoiceStatus(message);
    }
  };

  // Primary: the browser's built-in speech recognition (no backend needed).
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
      setListening(true);
      setVoiceStatus("Listening… Speak your command now.");
    };

    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const text = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalTranscript += text;
        else interim += text;
      }
      latestTranscript = (finalTranscript + interim).trim();
      if (latestTranscript) setVoiceStatus(`Hearing: "${latestTranscript}"`);
    };

    recognition.onerror = (event) => {
      console.warn("Speech recognition error:", event.error);
      switch (event.error) {
        case "not-allowed":
          errorMessage = "Microphone permission is blocked. Click the lock icon in the address bar and allow the microphone.";
          break;
        case "service-not-allowed":
        case "network":
          useFallback = true; // try the Whisper backend instead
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
      setListening(false);

      const transcript = (finalTranscript || latestTranscript).trim();
      if (transcript) {
        setVoiceStatus(`I heard: "${transcript}"`);
        handleVoiceResult(transcript);
        return;
      }
      if (useFallback) {
        setVoiceStatus("Switching to the backup voice engine…");
        startRecordingFallback();
        return;
      }
      setVoiceStatus(errorMessage || "I couldn't hear a command. Tap the microphone and try again.");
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
      setVoiceStatus("Please wait. I'm still processing your last command.");
      return;
    }

    // Stop any spoken reply so the microphone doesn't hear it.
    window.speechSynthesis?.cancel();

    if (SpeechRecognitionAPI) {
      startBrowserRecognition();
    } else {
      await startRecordingFallback();
    }
  };

  useEffect(() => {
    setVoiceSupported(
      Boolean(SpeechRecognitionAPI || (navigator.mediaDevices?.getUserMedia && window.MediaRecorder))
    );
    return () => {
      // Browser speech recognition
      const recognition = recognitionRef.current;
      if (recognition) {
        recognition.onstart = null;
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        try { recognition.abort(); } catch {}
        recognitionRef.current = null;
      }
      // Recorder fallback
      stopSilenceDetection();
      try {
        const recorder = mediaRecorderRef.current;
        if (recorder && recorder.state === "recording") {
          recorder.onstop = null;
          recorder.stop();
        }
      } catch {}
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach((track) => track.stop());
        audioStreamRef.current = null;
      }
      window.speechSynthesis?.cancel();
    };
  }, []);

  return (
    <main className="jm-home">
      <style>{`
        .jm-home {
          --cream:#F7F3ED; --plum:#30223E; --teal:#187F78;
          --muted:#655B6D; --lavender:#EDE5F1;
          min-height:100vh; overflow:hidden; color:var(--plum);
          background:
            radial-gradient(circle at 7% 12%, rgba(220,202,239,.48), transparent 26rem),
            radial-gradient(circle at 94% 38%, rgba(197,230,216,.42), transparent 25rem),
            var(--cream);
          font-family:inherit;
        }
        .jm-home * { box-sizing:border-box; }
        .jm-home button:focus-visible,.jm-home a:focus-visible {
          outline:4px solid #D08B28; outline-offset:4px;
        }
        .jm-shell { width:min(1180px, calc(100% - 40px)); margin:0 auto; }
        .jm-topline { display:flex; justify-content:center; align-items:center; padding:26px 0 22px; }
        .jm-click-btn {
          position:relative; isolation:isolate; overflow:hidden;
          display:inline-flex; align-items:center; gap:12px;
          min-height:58px; padding:14px 30px; border:1px solid rgba(255,255,255,.55); border-radius:999px;
          color:#fff; font:inherit; font-size:19px; font-weight:900; letter-spacing:.02em; cursor:pointer;
          background:linear-gradient(120deg,#30223E,#6a3d9a 40%,#187F78 100%);
          background-size:220% 100%; animation:jm-enter .8s ease both, jm-flow 6s ease-in-out infinite alternate, jm-glow 2.8s ease-in-out infinite;
          box-shadow:0 10px 26px #30223e40, 0 0 0 0 #8b55b855;
          transition:transform .25s ease, letter-spacing .25s ease;
        }
        .jm-click-btn:before {
          content:""; position:absolute; z-index:-1; top:0; bottom:0; width:45%; left:-60%;
          background:linear-gradient(105deg,transparent,rgba(255,255,255,.55),transparent);
          transform:skewX(-20deg); animation:jm-shine 3.4s ease-in-out infinite;
        }
        .jm-click-btn:hover { transform:translateY(-3px) scale(1.04); letter-spacing:.06em; }
        .jm-click-btn:active { transform:scale(.97); }
        .jm-click-spark { color:#f1d4ff; font-size:20px; animation:jm-twirl 3.6s ease-in-out infinite; }
        .jm-click-wave { display:inline-flex; align-items:center; gap:3px; height:20px; }
        .jm-click-wave i { display:block; width:3px; height:8px; border-radius:6px; background:#a8ecd9; animation:jm-bars .7s ease-in-out infinite alternate; }
        .jm-click-wave i:nth-child(2) { animation-delay:.15s; height:14px; }
        .jm-click-wave i:nth-child(3) { animation-delay:.3s; height:18px; }
        .jm-click-wave i:nth-child(4) { animation-delay:.05s; height:11px; }
        .jm-hero { position:relative; isolation:isolate; display:grid; grid-template-columns:1fr 1fr; gap:42px; align-items:center; min-height:470px; padding:42px clamp(28px,4.2vw,54px); border-radius:32px; overflow:hidden; color:white; background:linear-gradient(112deg,#30223E 0%,#49345E 58%,#176F70 120%); box-shadow:0 22px 48px #30223e25; animation:jm-enter .8s ease both; }
        .jm-hero:before { content:""; position:absolute; inset:0; z-index:-1; opacity:.3; background-image:radial-gradient(#fff 1px,transparent 1.7px); background-size:23px 23px; mask-image:linear-gradient(90deg,#000,transparent 80%); }
        .jm-hero:after { content:""; position:absolute; z-index:-1; width:440px;height:440px;right:-150px;top:-220px;border:1px solid #ffffff38;border-radius:50%;box-shadow:0 0 0 24px #ffffff08,0 0 0 50px #ffffff06,0 0 0 80px #ffffff05;animation:jm-orbit 28s linear infinite; }
        .jm-hero-copy { position:relative; z-index:1; }
        .jm-eyebrow { display:inline-flex;align-items:center;gap:9px;padding:9px 14px;border:1px solid #ffffff35;border-radius:99px;background:#ffffff12;color:#e8d9f2;font-size:11px;font-weight:900;letter-spacing:.15em;text-transform:uppercase; }
        .jm-live-dot { width:8px;height:8px;border-radius:50%;background:#85e4bf;box-shadow:0 0 13px #85e4bf;animation:jm-pulse 1.8s infinite; }
        .jm-hero h1 { margin:16px 0 10px;font-size:clamp(34px,4.6vw,56px);font-weight:900;line-height:1.04;letter-spacing:-.055em;color:white; }
        .jm-hero h1 span { display:block;color:#D8B4F2; }
        .jm-hero-copy>p { max-width:590px;margin:0;color:#f0e9f4;font-size:15px;line-height:1.65; }
        .jm-quote { margin-top:17px;padding-left:13px;border-left:3px solid #E8B982;color:#fff2dc;font-size:clamp(18px,2vw,23px);font-weight:850;line-height:1.45; }
        .jm-mic-area { display:flex;flex-direction:column;align-items:center;justify-content:center;position:relative;z-index:1;padding:8px 4px;min-width:0;gap:0;width:100%; }
        .jm-voice-card { width:min(100%,470px);min-height:390px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:28px 30px 30px;border:1px solid #ffffff45;border-radius:30px;background:linear-gradient(145deg,#ffffff24,#ffffff0d);box-shadow:0 18px 42px #10132335;backdrop-filter:blur(10px); }
        .jm-mic-halo { width:190px;height:190px;border-radius:50%;display:grid;place-items:center;position:relative;background:radial-gradient(circle,#ffffff22 0 42%,transparent 43%); }
        .jm-mic-halo:before,.jm-mic-halo:after { content:"";position:absolute;inset:8px;border:1px solid #ffffff55;border-radius:50%;animation:jm-ripple 3s ease-out infinite;pointer-events:none;z-index:0; }
        .jm-mic-halo:after { animation-delay:1.5s; }
        .jm-mic-button { position:relative;z-index:2;width:132px;height:132px;border:3px solid #ffffffbd;border-radius:50%;display:grid;place-items:center;background:linear-gradient(145deg,#2D9B91,#126D70);color:white;font-size:45px;cursor:pointer;box-shadow:0 0 0 11px #ffffff15,0 15px 35px #0b1d2a65;transition:transform .2s,filter .2s; }
        .jm-mic-button:hover { transform:scale(1.06);filter:brightness(1.1); }
        .jm-mic-button.is-listening { animation:jm-micbeat 1.2s ease-in-out infinite; }
        .jm-mic-title { margin:14px 0 7px;color:white;font-size:28px;font-weight:900; }
        .jm-mic-help { max-width:370px;text-align:center;color:#eee4f3;font-size:16px;line-height:1.55; }
        .jm-voice-status { margin-top:12px;width:100%;max-width:410px;min-height:48px;padding:13px 18px;border-radius:15px;background:#ffffff20;border:1px solid #ffffff45;text-align:center;color:white;font-size:15px;line-height:1.55; }
        .jm-sound-bars { pointer-events:none;height:32px;display:flex;align-items:center;gap:5px;margin-top:17px; }
        .jm-sound-bars i { width:5px;border-radius:8px;background:#D9B6F5;height:10px;animation:jm-bars .7s ease-in-out infinite alternate; }
        .jm-sound-bars i:nth-child(2),.jm-sound-bars i:nth-child(6){animation-delay:.2s;height:15px}
        .jm-sound-bars i:nth-child(3),.jm-sound-bars i:nth-child(5){animation-delay:.35s;height:21px}
        .jm-sound-bars i:nth-child(4){animation-delay:.1s;height:25px}
        .jm-section { padding:76px 0 20px; }
        .jm-section-head { max-width:700px;margin:0 auto 30px;text-align:center; }
        .jm-kicker { color:var(--teal);font-size:11px;font-weight:950;letter-spacing:.2em;text-transform:uppercase; }
        .jm-section-head h2 { margin:10px 0;color:var(--plum);font-size:clamp(28px,4vw,42px);font-weight:900;letter-spacing:-.04em; }
        .jm-section-head p { margin:0;color:var(--muted);font-size:16px;line-height:1.7; }
        .jm-feature-grid { display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px; }
        .jm-feature { position:relative;display:block;min-height:230px;padding:24px;border:1px solid #e8dfea;border-radius:23px;background:#fffdfa;color:var(--plum);text-decoration:none;box-shadow:0 8px 24px #30223e09;overflow:hidden;transition:transform .25s,box-shadow .25s,border-color .25s;animation:jm-enter .7s ease both; }
        .jm-feature:hover { transform:translateY(-7px);box-shadow:0 18px 32px #30223e18;border-color:#c9b3d7; }
        .jm-feature:after { content:"";position:absolute;width:130px;height:130px;right:-65px;bottom:-65px;border-radius:50%;background:var(--feature-glow);transition:transform .35s; }
        .jm-feature:hover:after { transform:scale(1.6); }
        .jm-feature-top { display:flex;justify-content:space-between;align-items:center; }
        .jm-feature-icon { width:58px;height:58px;border-radius:18px;display:grid;place-items:center;font-size:29px;background:var(--feature-bg); }
        .jm-feature-number { color:#a89eae;font-size:12px;font-weight:900;letter-spacing:.12em; }
        .jm-feature h3 { margin:20px 0 6px;font-size:20px;font-weight:900; }
        .jm-feature strong { color:var(--feature-accent);font-size:13px; }
        .jm-feature p { margin:11px 0 0;color:#71677A;font-size:14px;line-height:1.65; }
        .jm-command { display:inline-block;margin-top:15px;padding:7px 10px;border-radius:9px;background:#f4eff6;color:#59466b;font-size:11px;font-weight:800; }
        .jm-how { margin:66px 0 0;padding:35px;border-radius:27px;background:#EDE5F1;border:1px solid #e0d5e8; }
        .jm-how h2 { margin:0 0 8px;font-size:27px;font-weight:900; }
        .jm-how>p { margin:0;color:#655B6D;line-height:1.65; }
        .jm-steps { display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:23px; }
        .jm-step { padding:18px;border-radius:17px;background:#fffaf5; }
        .jm-step b { display:block;margin-bottom:7px;font-size:15px; }
        .jm-step span { color:#71677A;font-size:13px;line-height:1.6; }
        .jm-access-note { margin:28px 0 70px;padding:20px 24px;border-left:4px solid #187F78;border-radius:0 16px 16px 0;background:#E4F0E9;color:#345B51;font-size:14px;line-height:1.7; }
        .jm-footer { padding:27px 0 35px;border-top:1px solid #e5dce8;color:#71677A;font-size:13px; }
        .jm-footer-inner { display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap; }
        @keyframes jm-flow { from{background-position:0% 50%} to{background-position:100% 50%} }
        @keyframes jm-glow { 0%,100%{box-shadow:0 10px 26px #30223e40,0 0 0 0 #8b55b855} 50%{box-shadow:0 14px 32px #30223e55,0 0 0 14px #8b55b800} }
        @keyframes jm-shine { 0%{left:-60%} 55%,100%{left:130%} }
        @keyframes jm-twirl { 0%,100%{transform:rotate(0) scale(1)} 50%{transform:rotate(180deg) scale(1.25)} }
        @keyframes jm-enter { from{opacity:0;transform:translateY(20px)}to{opacity:1;transform:translateY(0)} }
        @keyframes jm-pulse { 0%,100%{opacity:.65;box-shadow:0 0 5px #85e4bf}50%{opacity:1;box-shadow:0 0 17px #85e4bf} }
        @keyframes jm-ripple { 0%{transform:scale(.78);opacity:.8}100%{transform:scale(1.25);opacity:0} }
        @keyframes jm-micbeat { 0%,100%{transform:scale(1);box-shadow:0 0 0 11px #ffffff15,0 15px 35px #0b1d2a65}50%{transform:scale(1.06);box-shadow:0 0 0 19px #ffffff10,0 0 35px #78e5d5a0} }
        @keyframes jm-bars { from{transform:scaleY(.45);opacity:.55}to{transform:scaleY(1);opacity:1} }
        @keyframes jm-orbit { to{transform:rotate(360deg)} }
        @media(max-width:850px){.jm-hero{grid-template-columns:1fr;gap:26px;min-height:0}.jm-mic-area{padding:4px 10px 8px}.jm-voice-card{max-width:520px;min-height:360px}.jm-feature-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
        @media(max-width:560px){.jm-shell{width:min(100% - 26px,1180px)}.jm-click-btn{font-size:17px;padding:12px 24px}.jm-hero{padding:28px 22px;border-radius:23px}.jm-hero h1{font-size:43px}.jm-hero-copy>p{font-size:15px}.jm-voice-card{min-height:330px;padding:22px 16px}.jm-mic-halo{width:160px;height:160px}.jm-mic-button{width:112px;height:112px}.jm-feature-grid,.jm-steps{grid-template-columns:1fr}.jm-feature{min-height:0}.jm-how{padding:24px 19px}}
        @media(prefers-reduced-motion:reduce){.jm-home *,.jm-home *:before,.jm-home *:after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}
      `}</style>

      <div className="jm-shell">
        <header className="jm-topline">
          <button
            type="button"
            className="jm-click-btn"
            onClick={() => speak(welcomeMessage)}
          >
            <span className="jm-click-spark" aria-hidden="true">✦</span>
            <span className="jm-click-label">Meet Prabha</span>
            <span className="jm-click-wave" aria-hidden="true"><i/><i/><i/><i/></span>
          </button>
        </header>

        <section className="jm-hero" aria-labelledby="jm-main-heading">
          <div className="jm-hero-copy">
            <div className="jm-eyebrow"><span className="jm-live-dot" /> Assistive technology · Voice-first experience</div>
            <h1 id="jm-main-heading">Your world.<span>Your way.</span></h1>
            <p>
              Meet <strong>JyotirMitra AI</strong>, an intelligent visual companion that helps make
              information more accessible through voice interaction, computer vision and AI.
            </p>
            <div className="jm-quote">“Possibilities have no limits. Let your journey begin.”</div>
          </div>

          <div className="jm-mic-area">
            <div className="jm-voice-card">
            <div className="jm-mic-halo">
              <button
                type="button"
                className={`jm-mic-button ${listening ? "is-listening" : ""}`}
                onClick={listening ? stopListening : startListening}
                aria-label={listening ? "Stop listening for a voice command" : "Start voice command. Say open Smart Reader, explore surroundings, find objects, or emergency."}
                aria-pressed={listening}
              >
                <span aria-hidden="true">{listening ? "◼" : "🎙"}</span>
              </button>
            </div>
            <div className="jm-mic-title">{listening ? "Tap to finish" : "Tap to speak"}</div>
            <div className="jm-mic-help">
              {listening
                ? "Listening now. Speak your command. I will stop when you pause, or tap again to finish."
                : "Try “Open Smart Reader”, “Explore surroundings” or “I need emergency help”."}
            </div>
            <div className="jm-sound-bars" aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/></div>
            <div className="jm-voice-status" role="status" aria-live="polite" aria-atomic="true">
              {voiceStatus}
            </div>
            {!voiceSupported && (
              <div className="jm-voice-status">Voice recognition is not available in this browser. Use Chrome or Edge for voice commands.</div>
            )}
            </div>
          </div>
        </section>

        <section className="jm-section" id="features" aria-labelledby="jm-features-heading">
          <div className="jm-section-head">
            <div className="jm-kicker">Your tools, one accessible place</div>
            <h2 id="jm-features-heading">How can I help you today?</h2>
            <p>Choose a feature with a tap, keyboard, screen reader or voice command.</p>
          </div>

          <div className="jm-feature-grid">
            {features.map((feature, index) => {
              const tones = {
                lavender: ["#F0E7F8", "#70449A", "#DCC8EE"],
                mint: ["#E4F2EA", "#187F78", "#C9E8D8"],
                blue: ["#E5EFF8", "#356B9A", "#C9DDED"],
                pink: ["#F8E8F0", "#A34F79", "#EED0DF"],
                rose: ["#F9E8E8", "#A83D50", "#F0CCCC"],
                gold: ["#F8F0DE", "#936A28", "#EEDDB8"],
              };
              const [bg, accent, glow] = tones[feature.tone];
              return (
                <Link
                  to={feature.path}
                  key={feature.number}
                  className="jm-feature"
                  style={{
                    "--feature-bg": bg,
                    "--feature-accent": accent,
                    "--feature-glow": glow,
                    animationDelay: `${index * 90}ms`,
                  }}
                  aria-label={`${feature.title}. ${feature.subtitle} ${feature.description} ${feature.command}`}
                >
                  <div className="jm-feature-top">
                    <span className="jm-feature-icon" aria-hidden="true">{feature.icon}</span>
                    <span className="jm-feature-number">{feature.number}</span>
                  </div>
                  <h3>{feature.title}</h3>
                  <strong>{feature.subtitle}</strong>
                  <p>{feature.description}</p>
                  <span className="jm-command">{feature.command}</span>
                </Link>
              );
            })}
          </div>
        </section>

        <section className="jm-how" aria-labelledby="jm-how-heading">
          <div className="jm-kicker">Simple to begin</div>
          <h2 id="jm-how-heading">Your voice can lead the way.</h2>
          <p>You do not need to remember every button. Start with the microphone and say what you want to do.</p>
          <div className="jm-steps">
            <div className="jm-step"><b>1. Tap the microphone</b><span>Use the large voice button near the top of this page.</span></div>
            <div className="jm-step"><b>2. Say what you need</b><span>For example, “Open Smart Reader” or “Find objects”.</span></div>
            <div className="jm-step"><b>3. Hear confirmation</b><span>JyotirMitra speaks a confirmation before opening the feature.</span></div>
          </div>
        </section>

        <div className="jm-access-note" role="note">
          <strong>Accessibility note:</strong> Voice commands are recorded in your browser and transcribed by JyotirMitra's backend.
          Allow microphone access when prompted. Keep the backend running while using voice commands.
          JyotirMitra's camera-based descriptions are assistive information, not a replacement for a white cane or other established mobility aids.
        </div>
      </div>

      <footer className="jm-footer">
        <div className="jm-shell jm-footer-inner">
          <strong>✦ JyotirMitra AI</strong>
          <span>Intelligent technology for a more accessible world.</span>
          <span>Built with purpose. Designed for accessibility.</span>
        </div>
      </footer>
    </main>
  );
}

export default Home;
