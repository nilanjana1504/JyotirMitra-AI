import React, { useCallback, useEffect, useRef, useState } from "react";

const API_URL = "http://127.0.0.1:8000";

// Standard COCO class list used by default YOLO models (used only if the backend sends a class number but no name).
const COCO_CLASSES = [
  "person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat", "traffic light",
  "fire hydrant", "stop sign", "parking meter", "bench", "bird", "cat", "dog", "horse", "sheep", "cow",
  "elephant", "bear", "zebra", "giraffe", "backpack", "umbrella", "handbag", "tie", "suitcase", "frisbee",
  "skis", "snowboard", "sports ball", "kite", "baseball bat", "baseball glove", "skateboard", "surfboard",
  "tennis racket", "bottle", "wine glass", "cup", "fork", "knife", "spoon", "bowl", "banana", "apple",
  "sandwich", "orange", "broccoli", "carrot", "hot dog", "pizza", "donut", "cake", "chair", "couch",
  "potted plant", "bed", "dining table", "toilet", "tv", "laptop", "mouse", "remote", "keyboard", "cell phone",
  "microwave", "oven", "toaster", "sink", "refrigerator", "book", "clock", "vase", "scissors", "teddy bear",
  "hair drier", "toothbrush", "tv remote"
];

const NAME_KEYS = [
  "class_name", "className", "name", "label", "class", "category", "object",
  "object_name", "type", "cls_name", "class_label", "title", "description",
];

function getBaseName(item) {
  if (!item) return "object";
  if (typeof item === "string" && item.trim()) return item.trim();

  // 1) Any of the usual name fields that holds text
  for (const key of NAME_KEYS) {
    const value = item[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }

  // 2) A numeric class id -> COCO name
  const id = [item.class_id, item.class_idx, item.class_index, item.cls, item.class, item.label]
    .find((value) => Number.isInteger(Number(value)) && value !== "" && value !== null && value !== undefined && typeof value !== "boolean");
  if (id !== undefined && COCO_CLASSES[Number(id)]) return COCO_CLASSES[Number(id)];

  // 3) Last resort: the first text value that is not obviously a position or score
  for (const [key, value] of Object.entries(item)) {
    if (typeof value === "string" && value.trim() && !/conf|box|pos|direction|side|region|score/i.test(key)) {
      return value.trim();
    }
  }
  return "object";
}

// What the user sees and hears. People that did not move during the scan are flagged as pictures.
function getDetectionName(item) {
  const base = getBaseName(item);
  if (base.toLowerCase() === "person") {
    if (item?.live_status === "static") return "likely a picture of a person";
    if (item?.live_status === "unclear") return "person (unconfirmed)";
  }
  return base;
}

// ───────── Real person vs. picture check (movement based) ─────────
// The camera watches ~1.5 seconds. A real person always moves a little (breathing, blinking, head);
// a poster, photo or painting does not. Tune these numbers if you get wrong results.
const LIVE_CHECK = {
  frames: 6,               // frames captured during a scan
  intervalMs: 250,         // gap between frames
  width: 160,              // frames are shrunk to this width for the comparison
  pixelDelta: 18,          // a pixel counts as "changed" if its brightness differs by more than this
  cameraMovingLimit: 0.05, // if more than 5% of the background changes, the camera itself is moving
  minLiveChange: 0.004,    // a real person changes at least 0.4% of their box...
  liveVsBackground: 2,     // ...and at least 2x more than the background does
};

async function captureMotionFrames(video) {
  const width = LIVE_CHECK.width;
  const height = Math.max(1, Math.round((width * video.videoHeight) / video.videoWidth));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const frames = [];
  for (let i = 0; i < LIVE_CHECK.frames; i += 1) {
    context.drawImage(video, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    const gray = new Uint8Array(width * height);
    for (let p = 0, j = 0; p < gray.length; p += 1, j += 4) {
      gray[p] = data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114;
    }
    frames.push(gray);
    if (i < LIVE_CHECK.frames - 1) await new Promise((resolve) => setTimeout(resolve, LIVE_CHECK.intervalMs));
  }
  return { frames, width, height };
}

// Finds the detection's box as fractions (0..1) of the frame. Supports the common YOLO output shapes.
function getNormalizedBox(item, frameWidth, frameHeight) {
  const toNumber = (value) => (value === undefined || value === null || value === "" ? NaN : Number(value));
  const clamp01 = (value) => Math.min(1, Math.max(0, value));
  const build = (x1, y1, x2, y2) => {
    if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
    const inPixels = Math.max(x1, y1, x2, y2) > 1.5;
    const box = {
      x1: clamp01(inPixels ? x1 / frameWidth : x1),
      y1: clamp01(inPixels ? y1 / frameHeight : y1),
      x2: clamp01(inPixels ? x2 / frameWidth : x2),
      y2: clamp01(inPixels ? y2 / frameHeight : y2),
    };
    return box.x2 - box.x1 > 0.01 && box.y2 - box.y1 > 0.01 ? box : null;
  };

  // [x1, y1, x2, y2]
  const list = item?.bbox ?? item?.box ?? item?.xyxy ?? item?.bounding_box;
  if (Array.isArray(list) && list.length >= 4) {
    const box = build(...list.slice(0, 4).map(toNumber));
    if (box) return box;
  }
  // x1/y1/x2/y2 or xmin/ymin/xmax/ymax
  const corners = build(
    toNumber(item?.x1 ?? item?.xmin), toNumber(item?.y1 ?? item?.ymin),
    toNumber(item?.x2 ?? item?.xmax), toNumber(item?.y2 ?? item?.ymax)
  );
  if (corners) return corners;
  // centre + size
  const cx = toNumber(item?.x_center ?? item?.center_x ?? item?.center?.x);
  const cy = toNumber(item?.y_center ?? item?.center_y ?? item?.center?.y);
  const w = toNumber(item?.width ?? item?.w);
  const h = toNumber(item?.height ?? item?.h);
  if ([cx, cy, w, h].every(Number.isFinite)) {
    const inPixels = Math.max(cx, cy, w, h) > 1.5;
    const nx = inPixels ? cx / frameWidth : cx;
    const ny = inPixels ? cy / frameHeight : cy;
    const nw = inPixels ? w / frameWidth : w;
    const nh = inPixels ? h / frameHeight : h;
    return build(nx - nw / 2, ny - nh / 2, nx + nw / 2, ny + nh / 2);
  }
  // Only a horizontal centre is known: use a tall strip around it
  if (Number.isFinite(cx) && cx <= 1.5) {
    return { x1: clamp01(cx - 0.15), y1: 0, x2: clamp01(cx + 0.15), y2: 1 };
  }
  return null;
}

// Returns { [detectionIndex]: "live" | "static" | "unclear" } for every detected person.
function checkPersonLiveness(detections, motion, frameWidth, frameHeight) {
  const result = {};
  const personIndexes = detections
    .map((item, index) => (getBaseName(item).toLowerCase() === "person" ? index : -1))
    .filter((index) => index >= 0);
  if (!personIndexes.length) return result;

  if (!motion || motion.frames.length < 2) {
    personIndexes.forEach((index) => { result[index] = "unclear"; });
    return result;
  }

  const { frames, width, height } = motion;
  const total = width * height;
  const inAnyPerson = new Uint8Array(total);

  const ranges = personIndexes.map((index) => {
    const box = getNormalizedBox(detections[index], frameWidth, frameHeight);
    if (!box) return null;
    const range = {
      x1: Math.floor(box.x1 * width),
      x2: Math.min(width, Math.ceil(box.x2 * width)),
      y1: Math.floor(box.y1 * height),
      y2: Math.min(height, Math.ceil(box.y2 * height)),
    };
    for (let y = range.y1; y < range.y2; y += 1) {
      for (let x = range.x1; x < range.x2; x += 1) inAnyPerson[y * width + x] = 1;
    }
    return range;
  });

  let backgroundPixels = 0;
  for (let i = 0; i < total; i += 1) if (!inAnyPerson[i]) backgroundPixels += 1;
  const backgroundKnown = backgroundPixels > total * 0.1;

  const personChange = personIndexes.map(() => 0);
  let backgroundChange = 0;
  const delta = LIVE_CHECK.pixelDelta;

  for (let f = 1; f < frames.length; f += 1) {
    const previous = frames[f - 1];
    const current = frames[f];

    if (backgroundKnown) {
      let changed = 0;
      for (let i = 0; i < total; i += 1) {
        if (!inAnyPerson[i] && Math.abs(current[i] - previous[i]) > delta) changed += 1;
      }
      backgroundChange = Math.max(backgroundChange, changed / backgroundPixels);
    }

    ranges.forEach((range, k) => {
      if (!range) return;
      let changed = 0;
      let count = 0;
      for (let y = range.y1; y < range.y2; y += 1) {
        for (let x = range.x1; x < range.x2; x += 1) {
          const i = y * width + x;
          count += 1;
          if (Math.abs(current[i] - previous[i]) > delta) changed += 1;
        }
      }
      if (count) personChange[k] = Math.max(personChange[k], changed / count);
    });
  }

  const cameraMoving = backgroundKnown && backgroundChange > LIVE_CHECK.cameraMovingLimit;
  personIndexes.forEach((index, k) => {
    if (!ranges[k] || cameraMoving) {
      result[index] = "unclear"; // can't judge: no usable box, or the whole picture is shaking
      return;
    }
    const change = personChange[k];
    const moved = change >= LIVE_CHECK.minLiveChange && (!backgroundKnown || change >= LIVE_CHECK.liveVsBackground * backgroundChange);
    result[index] = moved ? "live" : "static";
  });

  console.log("Explore liveness check:", {
    cameraMoving,
    backgroundChange: Number(backgroundChange.toFixed(4)),
    people: personIndexes.map((index, k) => ({ index, change: Number(personChange[k].toFixed(4)), status: result[index] })),
  });
  return result;
}

function getDetectionPosition(item) {
  const x = Number(item?.x_center ?? item?.center_x ?? item?.center?.x);
  if (!Number.isFinite(x)) return "";
  if (x < 0.38) return "on the left";
  if (x > 0.62) return "on the right";
  return "near the centre";
}

function buildSceneContext(data) {
  const detections = Array.isArray(data?.detections) ? data.detections : [];
  if (!detections.length) return "The latest camera scan did not return any detected objects.";
  const summary = detections.map((item) => {
    const name = getDetectionName(item);
    const position = getDetectionPosition(item);
    return `${name}${position ? ` ${position}` : ""}`;
  });
  return `Latest YOLO camera scan detected ${detections.length} object(s): ${summary.join(", ")}. Each position is the object's side in the camera view (on the left, on the right, or near the centre). When the user asks about an object, always say which side it is on if a position is given. An item called "likely a picture of a person" did not move during a one-second check, so it is probably a poster, photo or painting: never describe it as a real or living person. An item called "person (unconfirmed)" might be a real person but this could not be checked. These are object detections only; do not infer distance, path safety, or relationships that are not provided.`;
}

// Answers "where is the chair?", "what is on my left?" etc. straight from the latest scan.
function buildDirectionAnswer(detections, command) {
  if (!detections.length) {
    return "I haven't detected any objects yet. Turn on the camera and say describe my surroundings, then ask me again.";
  }
  const entries = detections.map((item) => ({
    name: getDetectionName(item),
    base: getBaseName(item),
    position: getDetectionPosition(item),
    status: item?.live_status,
  }));

  // 1) A specific object was named, e.g. "where is the person"
  const named = entries.filter(
    (entry) => command.includes(entry.base.toLowerCase()) || command.includes(entry.name.toLowerCase())
  );
  if (named.length) {
    return named
      .map((entry) => {
        const where = entry.position || "in a position I can't tell";
        return entry.status === "static"
          ? `There is likely a picture of a person ${where}. It did not move, so it is probably not a real person.`
          : `The ${entry.name} is ${where}.`;
      })
      .join(" ");
  }

  // 2) A side was asked about, e.g. "what is on my left"
  const sides = [];
  if (/\bleft\b/.test(command)) sides.push({ position: "on the left", intro: "On your left", none: "I don't see any detected objects on the left." });
  if (/\bright\b/.test(command)) sides.push({ position: "on the right", intro: "On your right", none: "I don't see any detected objects on the right." });
  if (/\b(centre|center|front|middle|ahead)\b/.test(command)) sides.push({ position: "near the centre", intro: "Straight ahead, near the centre", none: "I don't see any detected objects near the centre." });
  if (sides.length) {
    return sides
      .map((side) => {
        const here = entries
          .filter((entry) => entry.position === side.position)
          .map((entry) => (entry.status === "static" ? "what looks like a picture of a person" : entry.name));
        return here.length ? `${side.intro}, I can see ${here.join(", ")}.` : side.none;
      })
      .join(" ");
  }

  // 3) General overview
  return `Here is where things are: ${entries.map((entry) => `${entry.name} ${entry.position || "in an unknown position"}`).join(", ")}.`;
}

export default function Explore() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const chatListRef = useRef(null);
  const detectionsRef = useRef([]);
  const sceneContextRef = useRef("No scene scan yet. Turn on the camera and select Scan surroundings.");

  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [scanning, setScanning] = useState(false);
  const [sceneContext, setSceneContext] = useState("No scene scan yet. Turn on the camera and select Scan surroundings.");
  const [detections, setDetections] = useState([]);
  const [scanMessage, setScanMessage] = useState("");
  const [recording, setRecording] = useState(false);
  const [processingVoice, setProcessingVoice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([
    { role: "assistant", content: "Hello! I can help describe objects detected in the camera view. Turn on your camera, scan the surroundings, and ask me a question." }
  ]);
  const [speaking, setSpeaking] = useState(false);

  const speak = useCallback((text) => {
    if (!("speechSynthesis" in window) || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-IN";
    utterance.rate = 0.9;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }, []);

  // Scroll only the chat box (not the whole page) to the newest message.
  useEffect(() => {
    const list = chatListRef.current;
    if (list) list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    return () => {
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      window.speechSynthesis?.cancel();
    };
  }, []);

  const startCamera = async () => {
    setCameraError("");
    if (streamRef.current && videoRef.current) return true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
      return true;
    } catch (error) {
      setCameraError("Camera access was not available. Please allow camera permission and try again.");
      return false;
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  };

  const scanScene = async () => {
    if (!videoRef.current || !streamRef.current) {
      setScanMessage("Turn on the camera before scanning.");
      return;
    }
    if (!videoRef.current.videoWidth || !videoRef.current.videoHeight) {
      setScanMessage("The camera is still starting. Please try again in a moment.");
      return;
    }

    setScanning(true);
    setScanMessage("Capturing and analysing the scene… please hold the camera steady.");
    try {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);

      // Start watching for movement straight away (used to tell real people from pictures).
      const motionPromise = captureMotionFrames(video).catch((error) => {
        console.warn("Movement check unavailable:", error);
        return null;
      });

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
      if (!blob) throw new Error("Could not capture a camera frame.");

      const formData = new FormData();
      formData.append("file", blob, "explore-scene.jpg");
      const detectPromise = fetch(`${API_URL}/api/detect`, { method: "POST", body: formData }).then(
        async (response) => ({ response, data: await response.json() })
      );

      const [{ response, data }, motion] = await Promise.all([detectPromise, motionPromise]);
      // Handy while debugging: shows exactly what the backend sent (open DevTools > Console).
      console.log("Explore /api/detect response:", data);
      if (!response.ok || !data.success) throw new Error(data.detail || data.message || "Scene detection failed.");

      const rawFound = Array.isArray(data.detections) ? data.detections : [];
      const liveness = checkPersonLiveness(rawFound, motion, canvas.width, canvas.height);
      const found = rawFound.map((item, index) =>
        liveness[index] && item && typeof item === "object" ? { ...item, live_status: liveness[index] } : item
      );

      setDetections(found);
      detectionsRef.current = found;
      const contextText = buildSceneContext({ detections: found });
      setSceneContext(contextText);
      sceneContextRef.current = contextText;

      const pictures = found.filter((item) => item?.live_status === "static").length;
      const unconfirmed = found.filter((item) => item?.live_status === "unclear").length;
      setScanMessage(
        found.length
          ? `Scan complete — ${found.length} object(s) detected${pictures ? `, ${pictures} that look like a picture of a person` : ""}${unconfirmed ? ". Could not confirm if people are real — hold the camera steady" : ""}.`
          : "Scan complete — no objects were detected."
      );

      if (found.length) {
        const spoken = found
          .map((item) => {
            const position = getDetectionPosition(item);
            return `${getDetectionName(item)}${position ? ` ${position}` : ""}`;
          })
          .join(", ");
        const note = unconfirmed
          ? " I could not check whether the people are real because the camera was moving. Please hold it steady and scan again."
          : "";
        speak(`Scan complete. I detected ${found.length} ${found.length === 1 ? "object" : "objects"}: ${spoken}.${note} You can ask me where any of them is.`);
      } else {
        speak("Scan complete. I could not detect any objects in this frame. Try adjusting the camera.");
      }
    } catch (error) {
      setScanMessage(error.message || "Unable to scan the scene.");
    } finally {
      setScanning(false);
    }
  };

  const sendQuestion = async (textValue = question) => {
    const text = textValue.trim();
    if (!text || busy) return;
    const nextMessages = [...messages, { role: "user", content: text }];
    setMessages(nextMessages);
    setQuestion("");
    setBusy(true);
    try {
      const history = nextMessages.slice(-6).map((message) => ({
        role: message.role === "assistant" ? "assistant" : "user",
        content: message.content
      }));
      const response = await fetch(`${API_URL}/api/agent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_message: text,
          scene_context: sceneContextRef.current,
          conversation_history: history.slice(0, -1)
        })
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.detail || "The assistant could not answer that.");
      const result = typeof data.result === "string"
        ? data.result
        : data.result?.response || data.result?.text || JSON.stringify(data.result);
      const answer = result || "I couldn't form an answer from the latest scene scan.";
      setMessages((current) => [...current, { role: "assistant", content: answer }]);
      speak(answer);
    } catch (error) {
      const message = error.message || "Something went wrong. Please try again.";
      setMessages((current) => [...current, { role: "assistant", content: message }]);
      speak(message);
    } finally {
      setBusy(false);
    }
  };

  const handleVoiceCommand = async (transcript) => {
    const command = transcript.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    setMessages((current) => [...current, { role: "user", content: transcript }]);

    const reply = (message, shouldSpeak = true) => {
      setMessages((current) => [...current, { role: "assistant", content: message }]);
      if (shouldSpeak) speak(message);
    };

    // "Stop speaking" / "be quiet" -> only silence the voice
    if (/\b(stop speaking|stop talking|be quiet|quiet|silence)\b/.test(command)) {
      window.speechSynthesis?.cancel();
      setSpeaking(false);
      reply("Okay, I've stopped speaking.", false);
      return;
    }

    // "Stop", "stop the camera", "turn off the camera" -> camera off
    const asksToStopCamera =
      /\b(stop|close|turn off|switch off|shut off|shut down|disable|end)\b.*\bcamera\b/.test(command) ||
      /\bcamera\b.*\b(off|stop|stopped|close)\b/.test(command) ||
      /^(stop|stop it|stop everything|cancel|enough)$/.test(command);
    if (asksToStopCamera) {
      window.speechSynthesis?.cancel();
      if (streamRef.current) {
        stopCamera();
        reply("Camera stopped.");
      } else {
        reply("The camera is already off.");
      }
      return;
    }

    // "Where is the chair?", "What is on my left?" -> answer from the latest scan, with sides
    const asksDirection =
      /\b(left|right|centre|center|direction|which side|what side|on my|in front|ahead)\b/.test(command) ||
      (/\bwhere\b/.test(command) && /\b(is|are|was)\b/.test(command));
    if (asksDirection) {
      reply(buildDirectionAnswer(detectionsRef.current, command));
      return;
    }

    const asksToOpenCamera = /\b(open|start|turn on|switch on)\b.*\bcamera\b/.test(command) || /\bcamera\b.*\b(open|start|on)\b/.test(command);
    const asksToDescribe = /\b(describe|explore|scan|tell me about|what.*(around|surroundings|see))\b/.test(command)
      || command.includes("surroundings") || command.includes("what can you see");

    if (asksToOpenCamera || asksToDescribe) {
      const opened = await startCamera();
      if (!opened) {
        const message = "I couldn't open the camera. Please check the camera permission in your browser.";
        setMessages((current) => [...current, { role: "assistant", content: message }]);
        speak(message);
        return;
      }

      if (asksToDescribe) {
        const message = "Camera is on. I'll scan the surroundings now.";
        setMessages((current) => [...current, { role: "assistant", content: message }]);
        speak(message);
        // Give the camera a moment to provide its first complete frame.
        await new Promise((resolve) => setTimeout(resolve, 700));
        await scanScene();
      } else {
        const message = "The camera is now on. Say describe my surroundings when you're ready.";
        setMessages((current) => [...current, { role: "assistant", content: message }]);
        speak(message);
      }
      return;
    }

    await sendQuestion(transcript);
  };

  // One-tap shortcuts that behave exactly like speaking the command.
  const runQuickCommand = (text) => {
    if (busy || processingVoice || recording) return;
    handleVoiceCommand(text);
  };

  const toggleVoice = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      setProcessingVoice(true);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setMessages((current) => [...current, { role: "assistant", content: "Voice recording is not supported in this browser." }]);
      return;
    }
    try {
      window.speechSynthesis?.cancel();
      const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(audioStream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        audioStream.getTracks().forEach((track) => track.stop());
        try {
          const audioBlob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
          const formData = new FormData();
          formData.append("file", audioBlob, "explore-question.webm");
          const response = await fetch(`${API_URL}/api/transcribe`, { method: "POST", body: formData });
          const data = await response.json();
          if (!response.ok || !data.success) throw new Error(data.detail || "Voice transcription failed.");
          const transcript = (data.transcript || "").trim();
          if (transcript) await handleVoiceCommand(transcript);
          else setMessages((current) => [...current, { role: "assistant", content: "I couldn't hear a clear question. Please try again." }]);
        } catch (error) {
          setMessages((current) => [...current, { role: "assistant", content: error.message || "Could not process your voice." }]);
        } finally {
          setProcessingVoice(false);
        }
      };
      recorder.start();
      setRecording(true);
    } catch {
      setMessages((current) => [...current, { role: "assistant", content: "Microphone access was not available. Please allow microphone permission." }]);
    }
  };

  const voiceStatus = recording
    ? "Listening… tap the microphone to send"
    : processingVoice
    ? "Transcribing your question…"
    : busy
    ? "Thinking…"
    : "Tap the microphone and speak";

  return (
    <main className="flex min-h-screen flex-col bg-[#F7F3ED] px-4 py-4 text-[#30223E] sm:px-6 lg:h-[calc(100vh-6rem)] lg:min-h-0 lg:overflow-hidden lg:px-8">
      <style>{`
        @keyframes jm-scan { from { top: 0%; } to { top: 100%; } }
        .jm-scanline { position:absolute; left:0; right:0; height:3px; background:linear-gradient(90deg, transparent, #5eead4, transparent); box-shadow:0 0 18px 4px rgba(94,234,212,.45); animation: jm-scan 1.6s ease-in-out infinite alternate; }
      `}</style>

      <div className="mx-auto flex w-full max-w-[1500px] min-h-0 flex-1 flex-col">
        {/* Page header */}
        <header className="mb-4 flex shrink-0 flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#187F78]">Discover your surroundings</p>
            <h1 className="text-2xl font-extrabold sm:text-3xl">Explore</h1>
          </div>
          <p className="max-w-md text-sm leading-5 text-[#655B6D] sm:text-right">
            Scan what is around you, then ask JyotirMitra AI about the objects it detects.
          </p>
        </header>

        <div className="grid min-h-0 flex-1 gap-5 lg:grid-cols-[1.5fr_1fr] lg:grid-rows-[minmax(0,1fr)]">
          {/* ───────── LEFT: camera ───────── */}
          <section
            className="flex min-h-0 flex-col rounded-3xl border border-[#E4DCE8] bg-white p-4 shadow-[0_12px_35px_rgba(48,34,62,0.08)] sm:p-5"
            aria-labelledby="camera-heading"
          >
            <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="camera-heading" className="text-lg font-bold">Live camera view</h2>
                <p className="text-sm text-[#766C7C]">Keep the camera steady and include the scene you want to scan.</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${cameraOn ? "bg-[#E4F0E9] text-[#187F78]" : "bg-[#F1EDF3] text-[#74687B]"}`}>
                {cameraOn ? "● Camera on" : "Camera off"}
              </span>
            </div>

            {/* Video stage */}
            <div className="relative min-h-[260px] flex-1 overflow-hidden rounded-2xl bg-gradient-to-br from-[#21192B] to-[#2E2140] ring-1 ring-black/5">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`absolute inset-0 h-full w-full object-contain ${cameraOn ? "block" : "hidden"}`}
                aria-label="Live camera preview"
              />

              {!cameraOn && (
                <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center text-white">
                  <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-white/10 text-4xl ring-1 ring-white/20">◉</div>
                  <p className="text-lg font-semibold">Your camera preview will appear here</p>
                  <p className="mt-2 text-sm text-white/65">Select Start camera to begin.</p>
                </div>
              )}

              {cameraOn && (
                <>
                  <span className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-black/45 px-3 py-1 text-xs font-bold tracking-wider text-white backdrop-blur">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-[#ff6b6b]" /> LIVE
                  </span>
                  <span className="pointer-events-none absolute left-3 top-12 h-6 w-6 rounded-tl-lg border-l-2 border-t-2 border-white/60" />
                  <span className="pointer-events-none absolute right-3 top-3 h-6 w-6 rounded-tr-lg border-r-2 border-t-2 border-white/60" />
                  <span className="pointer-events-none absolute bottom-3 left-3 h-6 w-6 rounded-bl-lg border-b-2 border-l-2 border-white/60" />
                  <span className="pointer-events-none absolute bottom-3 right-3 h-6 w-6 rounded-br-lg border-b-2 border-r-2 border-white/60" />
                </>
              )}

              {scanning && (
                <div className="pointer-events-none absolute inset-0 bg-[#187F78]/10">
                  <div className="jm-scanline" />
                </div>
              )}
              <canvas ref={canvasRef} className="hidden" />
            </div>

            {cameraError && <p role="alert" className="mt-3 shrink-0 text-sm font-medium text-[#A83D50]">{cameraError}</p>}

            {/* Controls */}
            <div className="mt-3 flex shrink-0 flex-wrap items-center gap-3">
              {!cameraOn ? (
                <button onClick={startCamera} className="rounded-xl bg-[#187F78] px-5 py-2.5 font-bold text-white shadow-sm transition hover:bg-[#126A64] focus:outline-none focus:ring-4 focus:ring-[#187F78]/25">Start camera</button>
              ) : (
                <>
                  <button onClick={scanScene} disabled={scanning} className="rounded-xl bg-[#187F78] px-5 py-2.5 font-bold text-white shadow-sm transition hover:bg-[#126A64] disabled:opacity-60 focus:outline-none focus:ring-4 focus:ring-[#187F78]/25">{scanning ? "Scanning…" : "Scan surroundings"}</button>
                  <button onClick={stopCamera} className="rounded-xl border border-[#D8CEDD] px-5 py-2.5 font-semibold text-[#51445D] transition hover:bg-[#F7F3F9]">Stop camera</button>
                </>
              )}
              <p className="min-h-5 text-sm text-[#655B6D]" aria-live="polite">{scanMessage}</p>
            </div>

            {/* Detected objects */}
            <div className="mt-3 max-h-28 shrink-0 overflow-y-auto rounded-2xl bg-[#F3EFF5] p-3">
              <h3 className="text-sm font-bold">Detected objects</h3>
              {detections.length ? (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {detections.map((item, index) => (
                    <li
                      key={`${getDetectionName(item)}-${index}`}
                      title={item?.live_status === "static" ? "This did not move during the check, so it is probably a picture, not a real person." : undefined}
                      className={`rounded-full border px-3 py-1 text-sm font-medium ${item?.live_status === "static" ? "border-dashed border-[#E0B24F] bg-[#FFF8E8] text-[#7A5A12]" : "border-[#DED3E5] bg-white"}`}
                    >
                      {getDetectionName(item)}{getDetectionPosition(item) ? ` · ${getDetectionPosition(item)}` : ""}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-[#766C7C]">No scan results yet. Scan the camera view to list detected objects.</p>
              )}
            </div>
          </section>

          {/* ───────── RIGHT: microphone (pinned) + chat ───────── */}
          <section
            className="flex h-[680px] min-h-0 flex-col overflow-hidden rounded-3xl border border-[#E4DCE8] bg-white shadow-[0_12px_35px_rgba(48,34,62,0.08)] lg:h-auto"
            aria-labelledby="assistant-heading"
          >
            {/* Pinned microphone panel */}
            <div className="shrink-0 border-b border-[#EEE7F1] bg-gradient-to-b from-[#F1ECF5] to-white px-5 pb-4 pt-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#187F78]">PRABHA · YOUR VOICE-FIRST ASSISTANT</p>
                  <h2 id="assistant-heading" className="mt-0.5 text-lg font-bold">Ask about your surroundings</h2>
                </div>
                {speaking && (
                  <button
                    onClick={() => { window.speechSynthesis?.cancel(); setSpeaking(false); }}
                    className="shrink-0 rounded-lg border border-[#D8CEDD] bg-white px-3 py-1.5 text-xs font-bold text-[#51445D] transition hover:bg-[#F7F3F9]"
                  >
                    ■ Stop speaking
                  </button>
                )}
              </div>

              <div className="mt-3 flex flex-col items-center">
                <div className="relative">
                  {recording && <span className="absolute inset-0 animate-ping rounded-full bg-[#A83D50]/30" />}
                  <button
                    onClick={toggleVoice}
                    disabled={processingVoice || busy}
                    className={`relative flex h-20 w-20 items-center justify-center rounded-full text-3xl text-white shadow-lg ring-8 transition focus:outline-none focus:ring-[#187F78]/30 disabled:opacity-60 ${recording ? "bg-[#A83D50] ring-[#A83D50]/15" : "bg-gradient-to-br from-[#2D9B91] to-[#126D70] ring-[#187F78]/10 hover:brightness-110"}`}
                    aria-label={recording ? "Stop recording" : "Start voice question"}
                  >
                    {recording ? "■" : "🎙"}
                  </button>
                </div>
                <p className="mt-3 text-center text-sm font-semibold text-[#51445D]" aria-live="polite">{voiceStatus}</p>

                <div className="mt-2 flex flex-wrap justify-center gap-2">
                  {["Open the camera", "Describe my surroundings", "What is on my left?", "Stop the camera"].map((phrase) => (
                    <button
                      key={phrase}
                      onClick={() => runQuickCommand(phrase)}
                      disabled={busy || processingVoice || recording}
                      className="rounded-full border border-[#D8CEDD] bg-white px-3 py-1 text-xs font-semibold text-[#51445D] transition hover:border-[#187F78] hover:text-[#187F78] disabled:opacity-40"
                    >
                      “{phrase}”
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Scrollable chat */}
            <div
              ref={chatListRef}
              className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-[#FBF9FC] px-4 py-4"
              aria-live="polite"
              aria-label="Assistant conversation"
            >
              {messages.map((message, index) => (
                <div
                  key={index}
                  className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-6 shadow-sm ${message.role === "user" ? "ml-auto rounded-br-md bg-[#187F78] text-white" : "mr-auto rounded-bl-md border border-[#E7DFEA] bg-white text-[#30223E]"}`}
                >
                  <span className="mb-0.5 block text-[11px] font-bold uppercase tracking-wider opacity-65">{message.role === "user" ? "You" : "JyotirMitra"}</span>
                  {message.content}
                </div>
              ))}
            </div>

            {/* Type a question */}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const text = question.trim();
                if (!text || busy) return;
                setQuestion("");
                handleVoiceCommand(text);
              }}
              className="flex shrink-0 gap-2 border-t border-[#EEE7F1] bg-white px-4 py-3"
            >
              <input
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Or type a question…"
                aria-label="Type a question"
                className="min-w-0 flex-1 rounded-xl border border-[#DCD2E1] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#187F78] focus:ring-2 focus:ring-[#187F78]/15"
              />
              <button type="submit" disabled={!question.trim() || busy} className="rounded-xl bg-[#30223E] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#42305a] disabled:opacity-40">Send</button>
            </form>
          </section>
        </div>

        <p className="mx-auto mt-3 max-w-4xl shrink-0 text-center text-[11px] leading-4 text-[#766C7C]">
          Accessibility note: Explore reports objects detected in a camera frame. It does not reliably determine distance, identify every obstacle, or confirm that a route is safe. People who stay perfectly still may be mistaken for a picture, and pictures that move (for example on a screen) may be mistaken for people. Continue using your usual mobility aids and safety practices.
        </p>
      </div>
    </main>
  );
}
