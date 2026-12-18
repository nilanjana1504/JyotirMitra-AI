
import json
from collections import Counter

from ocr import extract_text
from llm_service import ask_ollama


# ---------------- OBJECT NAME HELPERS ----------------

IRREGULAR_SINGULARS = {
    "people": "person",
    "men": "man",
    "women": "woman",
    "children": "child",
    "mice": "mouse",
    "geese": "goose",
}


def normalize_name(name):
    return " ".join(str(name or "").lower().strip().split())


def singularize_word(word):
    if word in IRREGULAR_SINGULARS:
        return IRREGULAR_SINGULARS[word]

    if word.endswith("ies") and len(word) > 3:
        return word[:-3] + "y"

    if word.endswith("sses"):
        return word[:-2]

    if word.endswith("es") and word[:-2] in {
        "bus", "box", "watch", "dish"
    }:
        return word[:-2]

    if word.endswith("s") and not word.endswith(("ss", "us", "is")):
        return word[:-1]

    return word


def singularize_name(name):
    words = normalize_name(name).split()

    if not words:
        return ""

    words[-1] = singularize_word(words[-1])

    return " ".join(words)


def pluralize_name(name):
    words = normalize_name(name).split()

    if not words:
        return "objects"

    last = words[-1]

    if last in {"person", "man", "woman", "child", "mouse", "goose"}:
        plural = {
            "person": "people",
            "man": "men",
            "woman": "women",
            "child": "children",
            "mouse": "mice",
            "goose": "geese",
        }
        words[-1] = plural[last]

    elif last.endswith("y") and len(last) > 1:
        words[-1] = last[:-1] + "ies"

    elif last.endswith(("s", "x", "ch", "sh")):
        words[-1] = last + "es"

    else:
        words[-1] = last + "s"

    return " ".join(words)


# ---------------- SCENE CONTEXT ----------------

def parse_scene_context(scene_context):
    if isinstance(scene_context, dict):
        return scene_context

    if not scene_context:
        return {}

    try:
        return json.loads(scene_context)
    except (json.JSONDecodeError, TypeError):
        return {}


def get_detections(scene):
    detections = scene.get("individual_detections", [])

    return detections if isinstance(detections, list) else []


# ---------------- COUNT OBJECTS ----------------

def count_objects(scene, target_object=""):
    detections = get_detections(scene)

    if not detections:
        return "No objects are currently detected."

    counts = Counter(
        normalize_name(item.get("object", "unknown"))
        for item in detections
    )

    if target_object:
        target = singularize_name(target_object)

        matching_count = sum(
            count
            for name, count in counts.items()
            if singularize_name(name) == target
        )

        if matching_count == 0:
            return (
                f"I cannot currently detect any "
                f"{pluralize_name(target)}."
            )

        if matching_count == 1:
            return f"I can detect one {target}."

        return (
            f"I can detect {matching_count} "
            f"{pluralize_name(target)}."
        )

    descriptions = []

    for name, count in counts.items():
        label = name if count == 1 else pluralize_name(name)
        descriptions.append(f"{count} {label}")

    return "I can detect " + ", ".join(descriptions) + "."


# ---------------- DESCRIBE SCENE ----------------

def describe_scene(scene):
    detections = get_detections(scene)

    if not detections:
        return "I cannot detect any objects right now."

    grouped = {}

    for item in detections:
        name = normalize_name(item.get("object", "unknown"))
        position = item.get("position", "unknown position")

        grouped.setdefault(name, []).append(position)

    descriptions = []

    for name, positions in grouped.items():
        count = len(positions)

        label = name if count == 1 else pluralize_name(name)
        unique_positions = ", ".join(dict.fromkeys(positions))

        descriptions.append(
            f"{count} {label} at {unique_positions}"
        )

    return "I can currently detect " + "; ".join(descriptions) + "."


# ---------------- LOCATE OBJECT ----------------

def locate_object(scene, target_object):
    detections = get_detections(scene)

    if not target_object:
        return "Which object would you like me to locate?"

    target = singularize_name(target_object)

    matches = [
        item for item in detections
        if singularize_name(
            item.get("object", "")
        ) == target
    ]

    if not matches:
        return (
            f"I cannot currently detect {pluralize_name(target)}. "
            "They may still be present but not detected."
        )

    positions = [
        item.get("position", "unknown position")
        for item in matches
    ]

    if len(positions) == 1:
        return (
            f"The {target} is {positions[0]} "
            "in the camera image."
        )

    return (
        f"I detected {len(positions)} "
        f"{pluralize_name(target)}. "
        f"Their positions are: {', '.join(positions)}."
    )


# ---------------- READ TEXT ----------------

def read_text(image_bytes):
    if not image_bytes:
        return {
            "success": False,
            "message": "Please provide an image to read."
        }

    return extract_text(image_bytes)


# ---------------- AGENT TOOL EXECUTION ----------------

def execute_agent_tool(
    intent,
    target_object="",
    scene_context="",
    image_bytes=None,
    user_message=""
):
    scene = parse_scene_context(scene_context)

    if intent == "count_objects":
        return {
            "success": True,
            "tool": "count_objects",
            "result": count_objects(scene, target_object)
        }

    if intent == "describe_scene":
        return {
            "success": True,
            "tool": "describe_scene",
            "result": describe_scene(scene)
        }

    if intent == "locate_object":
        return {
            "success": True,
            "tool": "locate_object",
            "result": locate_object(scene, target_object)
        }

    if intent == "read_text":
        result = read_text(image_bytes)

        return {
            **result,
            "tool": "read_text"
        }

    if intent == "general_chat":
        result = ask_ollama(
            user_message,
            json.dumps(scene)
        )

        return {
            **result,
            "tool": "general_chat"
        }

    if intent == "clarify":
        return {
            "success": True,
            "tool": "clarify",
            "result": "Could you please explain what you would like me to do?"
        }

    return {
        "success": False,
        "message": "Unsupported agent intent."
    }
