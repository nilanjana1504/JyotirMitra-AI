
import json
import urllib.request
import urllib.error
import re

OLLAMA_URL = "http://localhost:11434/api/chat"
MODEL_NAME = "qwen3:0.6b"

AVAILABLE_INTENTS = {
    "count_objects",
    "describe_scene",
    "locate_object",
    "read_text",
    "general_chat",
    "clarify",
}


def classify_intent(user_message):
    """
    Identify what the user wants Vision-Mate to do.

    This function only selects an intent.
    It does not execute the selected tool.
    """

    prompt = f"""
/no_think

You are the intent classifier for Vision-Mate AI,
an assistive AI application.

Select exactly ONE intent for the user's request.

Available intents:

1. count_objects
   Use when the user asks how many objects are visible.

2. describe_scene
   Use when the user asks what objects or things are visible
   or requests a general scene description.

3. locate_object
   Use when the user asks where a particular detected object is.

4. read_text
   Use when the user asks to read, extract or explain text
   from a page, document or image.

5. general_chat
   Use for general questions that do not require a visual tool.

6. clarify
   Use when the request is ambiguous or cannot be classified.

Return ONLY valid JSON in this format:

{{
    "intent": "count_objects",
    "target_object": "chair"
}}

If there is no specific target object, use an empty string.

User request:
{user_message}
"""

    payload = {
        "model": MODEL_NAME,
        "messages": [
            {
                "role": "user",
                "content": prompt
            }
        ],
        "stream": False,
        "think": False,
        "keep_alive": 0,
        "format": "json",
        "options": {
            "temperature": 0,
            "num_predict": 80
        }
    }

    request = urllib.request.Request(
        OLLAMA_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST"
    )

    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            result = json.loads(response.read().decode("utf-8"))

        content = result.get("message", {}).get("content", "").strip()

        if not content:
            return {
                "success": False,
                "message": "The AI returned an empty classification."
            }

        # Extract JSON safely.
        try:
            classification = json.loads(content)
        except json.JSONDecodeError:
            match = re.search(r"\{.*\}", content, re.DOTALL)

            if not match:
                raise ValueError("Invalid JSON returned by the AI.")

            classification = json.loads(match.group())

        intent = classification.get("intent")
        target_object = classification.get("target_object", "")

        if intent not in AVAILABLE_INTENTS:
            return {
                "success": False,
                "message": "The AI returned an unsupported intent."
            }

        if not isinstance(target_object, str):
            target_object = ""

        return {
            "success": True,
            "intent": intent,
            "target_object": target_object.strip().lower()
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
