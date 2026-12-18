
import os
import sys
import tempfile
import threading
from typing import List, Literal

import cv2
import numpy as np

from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool
from faster_whisper import WhisperModel

from ocr import extract_text
from llm_service import ask_ollama
from agent_router import classify_intent
from agent_tools import execute_agent_tool


# ---------------- PROJECT IMPORTS ----------------

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

from ai_service.detect import detect_objects


# ---------------- FASTAPI APP ----------------

app = FastAPI(title="Vision-Mate AI Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------- WHISPER MODEL ----------------

whisper_model = None
whisper_lock = threading.Lock()


def get_whisper_model():
    global whisper_model

    if whisper_model is None:
        with whisper_lock:
            if whisper_model is None:
                whisper_model = WhisperModel(
                    "base",
                    device="cpu",
                    compute_type="int8"
                )

    return whisper_model


# ---------------- HOME ----------------

@app.get("/")
def home():
    return {
        "success": True,
        "message": "Vision-Mate AI Backend is running."
    }


# ==================================================
# 1. OCR ENDPOINT
# ==================================================

@app.post("/api/ocr")
async def perform_ocr(file: UploadFile = File(...)):

    allowed_types = [
        "image/jpeg",
        "image/png"
    ]

    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=400,
            detail="Only JPG and PNG images are supported."
        )

    image_bytes = await file.read()

    if not image_bytes:
        raise HTTPException(
            status_code=400,
            detail="Uploaded image is empty."
        )

    if len(image_bytes) > 10 * 1024 * 1024:
        raise HTTPException(
            status_code=413,
            detail="Image size must be below 10 MB."
        )

    try:
        result = await run_in_threadpool(
            extract_text,
            image_bytes
        )

        if not result.get("success"):
            raise HTTPException(
                status_code=422,
                detail=result.get("message", "OCR failed.")
            )

        return result

    except HTTPException:
        raise

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"OCR error: {str(e)}"
        )


# ==================================================
# 2. YOLO OBJECT DETECTION ENDPOINT
# ==================================================

@app.post("/api/detect")
async def perform_detection(file: UploadFile = File(...)):

    allowed_types = [
        "image/jpeg",
        "image/png"
    ]

    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=400,
            detail="Only JPG and PNG images are supported."
        )

    image_bytes = await file.read()

    if not image_bytes:
        raise HTTPException(
            status_code=400,
            detail="Uploaded image is empty."
        )

    if len(image_bytes) > 10 * 1024 * 1024:
        raise HTTPException(
            status_code=413,
            detail="Image size must be below 10 MB."
        )

    try:
        image_array = np.frombuffer(
            image_bytes,
            dtype=np.uint8
        )

        image = cv2.imdecode(
            image_array,
            cv2.IMREAD_COLOR
        )

        if image is None:
            raise HTTPException(
                status_code=400,
                detail="Unable to decode the uploaded image."
            )

        detections = await run_in_threadpool(
            detect_objects,
            image
        )

        return {
            "success": True,
            "total_objects": len(detections),
            "detections": detections,
            "message": "Object detection completed successfully."
        }

    except HTTPException:
        raise

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Object detection error: {str(e)}"
        )


# ==================================================
# 3. WHISPER SPEECH-TO-TEXT
# ==================================================

def transcribe_with_whisper(audio_path):

    model = get_whisper_model()

    segments, info = model.transcribe(
        audio_path,
        language="en",
        beam_size=5,
        vad_filter=True
    )

    transcript = " ".join(
        segment.text.strip()
        for segment in segments
    ).strip()

    return transcript


@app.post("/api/transcribe")
async def transcribe_audio(file: UploadFile = File(...)):

    audio_type = (
        file.content_type or ""
    ).split(";")[0].strip().lower()

    allowed_types = [
        "audio/webm",
        "audio/ogg",
        "audio/wav",
        "audio/x-wav",
        "audio/mpeg",
        "audio/mp4",
        "audio/x-m4a",
        "application/octet-stream"
    ]

    if audio_type not in allowed_types:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported audio format: {audio_type}"
        )

    audio_bytes = await file.read()

    if not audio_bytes:
        raise HTTPException(
            status_code=400,
            detail="No audio was received."
        )

    if len(audio_bytes) > 15 * 1024 * 1024:
        raise HTTPException(
            status_code=413,
            detail="Audio file must be below 15 MB."
        )

    suffix_map = {
        "audio/webm": ".webm",
        "audio/ogg": ".ogg",
        "audio/wav": ".wav",
        "audio/x-wav": ".wav",
        "audio/mpeg": ".mp3",
        "audio/mp4": ".mp4",
        "audio/x-m4a": ".m4a",
        "application/octet-stream": ".webm"
    }

    suffix = suffix_map.get(audio_type, ".webm")
    temp_path = None

    try:
        with tempfile.NamedTemporaryFile(
            delete=False,
            suffix=suffix
        ) as temp_file:

            temp_file.write(audio_bytes)
            temp_path = temp_file.name

        transcript = await run_in_threadpool(
            transcribe_with_whisper,
            temp_path
        )

        return {
            "success": True,
            "transcript": transcript
        }

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Transcription failed: {str(e)}"
        )

    finally:
        if temp_path and os.path.exists(temp_path):
            os.remove(temp_path)


# ==================================================
# 4. OLLAMA CHAT WITH CONVERSATION HISTORY
# ==================================================

class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]

    content: str = Field(
        min_length=1,
        max_length=1000
    )


class ChatRequest(BaseModel):
    user_message: str = Field(
        min_length=1,
        max_length=1000
    )

    scene_context: str = Field(
        default="",
        max_length=8000
    )

    conversation_history: List[ChatMessage] = Field(
        default_factory=list,
        max_length=6
    )


@app.post("/api/chat")
async def chat_with_ollama(request: ChatRequest):

    try:
        history_lines = []

        for message in request.conversation_history[-6:]:

            role_name = (
                "User"
                if message.role == "user"
                else "Vision-Mate"
            )

            history_lines.append(
                f"{role_name}: {message.content}"
            )

        history_context = "\n".join(history_lines)

        combined_context = (
            "RECENT CONVERSATION HISTORY "
            "(use only for understanding follow-up questions):\n"
            + (
                history_context
                if history_context
                else "No previous conversation."
            )
            + "\n\nCURRENT VISUAL INFORMATION FROM YOLO:\n"
            + (
                request.scene_context
                if request.scene_context
                else "No visual information is currently available."
            )
        )

        result = await run_in_threadpool(
            ask_ollama,
            request.user_message,
            combined_context
        )

        if not result.get("success"):
            raise HTTPException(
                status_code=503,
                detail=result.get(
                    "message",
                    "Ollama could not generate a response."
                )
            )

        return {
            "success": True,
            "response": result["response"]
        }

    except HTTPException:
        raise

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"LLM error: {str(e)}"
        )


# ==================================================
# 5. AGENTIC AI WITH CONVERSATION HISTORY
# ==================================================

class AgentRequest(BaseModel):
    user_message: str = Field(
        min_length=1,
        max_length=1000
    )

    scene_context: str = Field(
        default="",
        max_length=8000
    )

    conversation_history: List[ChatMessage] = Field(
        default_factory=list,
        max_length=6
    )


# ---------------- FOLLOW-UP RESOLVER ----------------

def resolve_followup_question(question, conversation_history):

    question = question.lower().strip()

    location_followups = [
        "where are they",
        "where is it",
        "where are they located",
        "where is it located",
        "where can i find it",
        "where can i find them",
        "which side are they on",
        "what side are they on"
    ]

    if not any(
        phrase in question
        for phrase in location_followups
    ):
        return None

    # Look for the most recent user-mentioned object.
    known_objects = [
        ("cell phones", "cell phone"),
        ("cell phone", "cell phone"),
        ("chairs", "chair"),
        ("chair", "chair"),
        ("bottles", "bottle"),
        ("bottle", "bottle"),
        ("people", "person"),
        ("person", "person"),
        ("laptops", "laptop"),
        ("laptop", "laptop"),
        ("books", "book"),
        ("book", "book"),
        ("cups", "cup"),
        ("cup", "cup"),
        ("bags", "bag"),
        ("bag", "bag")
    ]

    for message in reversed(conversation_history):

        if message.role != "user":
            continue

        previous_question = message.content.lower()

        for phrase, object_name in known_objects:

            if phrase in previous_question:
                return {
                    "intent": "locate_object",
                    "target_object": object_name
                }

    return {
        "intent": "clarify",
        "target_object": ""
    }


# ---------------- AGENT ENDPOINT ----------------

@app.post("/api/agent")
async def run_agent(request: AgentRequest):

    try:
        # STEP 1: Prepare conversation history.
        history_lines = []

        for message in request.conversation_history[-6:]:

            role_name = (
                "User"
                if message.role == "user"
                else "Vision-Mate"
            )

            history_lines.append(
                f"{role_name}: {message.content}"
            )

        history_context = "\n".join(history_lines)

        # STEP 2: Give the classifier conversation context.
        classifier_input = (
            "RECENT CONVERSATION:\n"
            + (
                history_context
                if history_context
                else "No previous conversation."
            )
            + "\n\nCURRENT USER REQUEST:\n"
            + request.user_message
        )

        classification = await run_in_threadpool(
            classify_intent,
            classifier_input
        )

        if not classification.get("success"):
            raise HTTPException(
                status_code=503,
                detail=classification.get(
                    "message",
                    "Unable to understand the request."
                )
            )

        intent = classification["intent"]

        target_object = classification.get(
            "target_object",
            ""
        )

        # STEP 3: Resolve supported follow-up questions.
        followup = resolve_followup_question(
            request.user_message,
            request.conversation_history
        )

        if followup is not None:
            intent = followup["intent"]
            target_object = followup["target_object"]

        # STEP 4: Prepare context for general chat.
        agent_message = (
            "Recent conversation:\n"
            + (
                history_context
                if history_context
                else "No previous conversation."
            )
            + "\n\nCurrent user question:\n"
            + request.user_message
        )

        # STEP 5: Execute the selected tool.
        result = await run_in_threadpool(
            execute_agent_tool,
            intent,
            target_object,
            request.scene_context,
            None,
            agent_message
        )

        if not result.get("success"):
            raise HTTPException(
                status_code=422,
                detail=result.get(
                    "message",
                    "The selected tool could not complete the request."
                )
            )

        # STEP 6: Return the result.
        return {
            "success": True,
            "intent": intent,
            "target_object": target_object,
            "tool": result.get("tool"),
            "result": result.get(
                "result",
                result.get("response", result.get("text", ""))
            )
        }

    except HTTPException:
        raise

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Agent execution error: {str(e)}"
        )
