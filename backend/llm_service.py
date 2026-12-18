
import json
import urllib.request
import urllib.error

OLLAMA_URL = "http://localhost:11434/api/chat"
MODEL_NAME = "qwen3:0.6b"


def ask_ollama(user_message, scene_context=""):

    system_prompt = """
You are Vision-Mate, an AI voice assistant designed
to assist visually impaired users.

Your job is to answer questions using the visual
information supplied by the YOLO object detection system.

STRICT RULES:

1. Use only the information provided in the scene context.
2. Never invent objects or visual details.
3. Never assume an object exists if it is not detected.
4. Use the provided object counts for counting questions.
5. Use the provided positions for location questions.
6. Do not guess colours, sizes, distances or surroundings.
7. If an object is not detected, clearly say so.
8. Explain that an undetected object may still be present.
9. Keep answers short and easy to understand.
10. Use natural language suitable for speech.
11. Never describe camera-image positions as safe walking directions.
12. If the scene context is empty, explain that no visual information is currently available.

IMPORTANT:
You are an assistive information tool, not a navigation or
obstacle-avoidance system.
"""

    prompt = f"""
/no_think

CURRENT VISUAL INFORMATION:
{scene_context}

USER QUESTION:
{user_message}

Answer the user's question using the visual information above.
"""

    payload = {
        "model": MODEL_NAME,
        "messages": [
            {
                "role": "system",
                "content": system_prompt
            },
            {
                "role": "user",
                "content": prompt
            }
        ],
        "stream": False,
        "think": False,
        "keep_alive": 0,
        "options": {
            "temperature": 0.2,
            "num_predict": 120
        }
    }

    request = urllib.request.Request(
        OLLAMA_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST"
    )

    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            result = json.loads(response.read().decode("utf-8"))

        message = result.get("message", {})
        answer = message.get("content", "").strip()

        if not answer:
            return {
                "success": False,
                "message": "The AI returned an empty response."
            }

        return {
            "success": True,
            "response": answer
        }

    except urllib.error.URLError as error:
        return {
            "success": False,
            "message": f"Could not connect to Ollama: {error}"
        }

    except Exception as error:
        return {
            "success": False,
            "message": str(error)
        }

import json
import urllib.request
import urllib.error

OLLAMA_URL = "http://localhost:11434/api/chat"
MODEL_NAME = "qwen3:0.6b"


def ask_ollama(user_message, scene_context=""):

    system_prompt = """
You are Vision-Mate, an AI voice assistant designed
to assist visually impaired users.

Your job is to answer questions using the visual
information supplied by the YOLO object detection system.

STRICT RULES:

1. Use only the information provided in the scene context.
2. Never invent objects or visual details.
3. Never assume an object exists if it is not detected.
4. Use the provided object counts for counting questions.
5. Use the provided positions for location questions.
6. Do not guess colours, sizes, distances or surroundings.
7. If an object is not detected, clearly say so.
8. Explain that an undetected object may still be present.
9. Keep answers short and easy to understand.
10. Use natural language suitable for speech.
11. Never describe camera-image positions as safe walking directions.
12. If the scene context is empty, explain that no visual information is currently available.

IMPORTANT:
You are an assistive information tool, not a navigation or
obstacle-avoidance system.
"""

    prompt = f"""
/no_think

CURRENT VISUAL INFORMATION:
{scene_context}

USER QUESTION:
{user_message}

Answer the user's question using the visual information above.
"""

    payload = {
        "model": MODEL_NAME,
        "messages": [
            {
                "role": "system",
                "content": system_prompt
            },
            {
                "role": "user",
                "content": prompt
            }
        ],
        "stream": False,
        "think": False,
        "keep_alive": 0,
        "options": {
            "temperature": 0.2,
            "num_predict": 120
        }
    }

    request = urllib.request.Request(
        OLLAMA_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST"
    )

    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            result = json.loads(response.read().decode("utf-8"))

        message = result.get("message", {})
        answer = message.get("content", "").strip()

        if not answer:
            return {
                "success": False,
                "message": "The AI returned an empty response."
            }

        return {
            "success": True,
            "response": answer
        }

    except urllib.error.URLError as error:
        return {
            "success": False,
            "message": f"Could not connect to Ollama: {error}"
        }

    except Exception as error:
        return {
            "success": False,
            "message": str(error)
        }
