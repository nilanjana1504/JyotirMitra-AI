"""
JyotirMitra AI - Comparative OCR pipeline (Tesseract + EasyOCR)

Goals:
- Preserve low-confidence detected words instead of silently dropping them.
- Try a small number of conservative image variants.
- Optionally rectify a clearly detected page quadrilateral.
- Keep raw OCR output; do not invent or rewrite unreadable text.
- Report engine confidence as an estimate, not true accuracy.
"""

import os
import re
import time
import threading

import cv2
import easyocr
import numpy as np
import pytesseract
from pytesseract import Output


# ------------------------------------------------------------
# CONFIGURATION
# ------------------------------------------------------------

TESSERACT_PATH = r"C:\Program Files\Tesseract-OCR\tesseract.exe"
if os.path.exists(TESSERACT_PATH):
    pytesseract.pytesseract.tesseract_cmd = TESSERACT_PATH

MAX_IMAGE_DIMENSION = 2400
TESSERACT_TIMEOUT = 30

_easy_reader = None
_easy_reader_lock = threading.Lock()


def get_easy_reader():
    """Load EasyOCR once and reuse it."""
    global _easy_reader
    with _easy_reader_lock:
        if _easy_reader is None:
            _easy_reader = easyocr.Reader(
                ["en"],
                gpu=False,
                verbose=False
            )
    return _easy_reader


# ------------------------------------------------------------
# IMAGE INPUT
# ------------------------------------------------------------

def decode_image(image_bytes):
    if not image_bytes:
        raise ValueError("Uploaded image is empty.")

    array = np.frombuffer(image_bytes, dtype=np.uint8)
    image = cv2.imdecode(array, cv2.IMREAD_COLOR)

    if image is None:
        raise ValueError("Unable to decode image. Please upload a JPG or PNG.")

    return image


def resize_image(image, max_dimension=MAX_IMAGE_DIMENSION):
    height, width = image.shape[:2]
    largest = max(height, width)

    if largest <= max_dimension:
        return image

    scale = max_dimension / float(largest)
    return cv2.resize(
        image,
        None,
        fx=scale,
        fy=scale,
        interpolation=cv2.INTER_AREA
    )


# ------------------------------------------------------------
# IMAGE QUALITY DIAGNOSTICS
# ------------------------------------------------------------

def assess_image_quality(image):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    blur_score = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    brightness = float(np.mean(gray))
    contrast = float(np.std(gray))

    if blur_score < 35:
        blur_label = "likely_blurry"
    elif blur_score < 90:
        blur_label = "moderate_sharpness"
    else:
        blur_label = "reasonably_sharp"

    if brightness < 65:
        lighting_label = "dark"
    elif brightness > 210:
        lighting_label = "overexposed"
    else:
        lighting_label = "normal"

    return {
        "blur_score": round(blur_score, 2),
        "brightness": round(brightness, 2),
        "contrast": round(contrast, 2),
        "blur_status": blur_label,
        "lighting_status": lighting_label
    }


# ------------------------------------------------------------
# DOCUMENT PERSPECTIVE CORRECTION
# ------------------------------------------------------------

def order_points(points):
    points = np.asarray(points, dtype=np.float32)
    ordered = np.zeros((4, 2), dtype=np.float32)

    sums = points.sum(axis=1)
    differences = np.diff(points, axis=1).reshape(-1)

    ordered[0] = points[np.argmin(sums)]       # top-left
    ordered[2] = points[np.argmax(sums)]       # bottom-right
    ordered[1] = points[np.argmin(differences)]  # top-right
    ordered[3] = points[np.argmax(differences)]  # bottom-left

    return ordered


def rectify_document(image):
    """
    Rectify only when a large, plausible four-sided page boundary is found.
    If detection is uncertain, return the original image unchanged.
    """
    height, width = image.shape[:2]
    resized = image.copy()

    scale = 1.0
    max_side = 1000
    if max(height, width) > max_side:
        scale = max_side / float(max(height, width))
        resized = cv2.resize(
            image,
            None,
            fx=scale,
            fy=scale,
            interpolation=cv2.INTER_AREA
        )

    gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    edges = cv2.Canny(blurred, 50, 150)

    contours, _ = cv2.findContours(
        edges,
        cv2.RETR_LIST,
        cv2.CHAIN_APPROX_SIMPLE
    )
    contours = sorted(contours, key=cv2.contourArea, reverse=True)

    image_area = resized.shape[0] * resized.shape[1]

    for contour in contours[:12]:
        perimeter = cv2.arcLength(contour, True)
        approximation = cv2.approxPolyDP(
            contour,
            0.02 * perimeter,
            True
        )

        if len(approximation) != 4:
            continue

        area = cv2.contourArea(approximation)
        if area < image_area * 0.20:
            continue

        points = order_points(approximation.reshape(4, 2))

        tl, tr, br, bl = points
        width_a = np.linalg.norm(br - bl)
        width_b = np.linalg.norm(tr - tl)
        height_a = np.linalg.norm(tr - br)
        height_b = np.linalg.norm(tl - bl)

        target_width = int(max(width_a, width_b))
        target_height = int(max(height_a, height_b))

        if target_width < 200 or target_height < 200:
            continue

        aspect = target_width / float(target_height)
        if aspect < 0.45 or aspect > 1.8:
            continue

        destination = np.array([
            [0, 0],
            [target_width - 1, 0],
            [target_width - 1, target_height - 1],
            [0, target_height - 1]
        ], dtype=np.float32)

        matrix = cv2.getPerspectiveTransform(points, destination)
        warped = cv2.warpPerspective(
            resized,
            matrix,
            (target_width, target_height),
            flags=cv2.INTER_CUBIC
        )

        # Reject implausibly small or extreme crops.
        if warped.size and warped.shape[0] >= 300 and warped.shape[1] >= 250:
            return warped, True

    return image, False


# ------------------------------------------------------------
# CONSERVATIVE PREPROCESSING VARIANTS
# ------------------------------------------------------------

def deskew_image(gray):
    """Correct small rotations only; avoid aggressive page rotations."""
    try:
        binary = cv2.threshold(
            gray,
            0,
            255,
            cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU
        )[1]

        coords = np.column_stack(np.where(binary > 0))
        if len(coords) < 100:
            return gray

        angle = cv2.minAreaRect(coords)[-1]
        if angle < -45:
            angle = -(90 + angle)
        else:
            angle = -angle

        if abs(angle) < 0.5 or abs(angle) > 6:
            return gray

        h, w = gray.shape[:2]
        matrix = cv2.getRotationMatrix2D((w // 2, h // 2), angle, 1.0)

        return cv2.warpAffine(
            gray,
            matrix,
            (w, h),
            flags=cv2.INTER_CUBIC,
            borderMode=cv2.BORDER_REPLICATE
        )
    except Exception:
        return gray


def make_ocr_variants(image):
    """
    Return a few independent variants. Do not chain every filter together:
    over-processing can destroy thin strokes and punctuation.
    """
    image = resize_image(image)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    gray = deskew_image(gray)

    clahe = cv2.createCLAHE(
        clipLimit=1.6,
        tileGridSize=(8, 8)
    )
    enhanced = clahe.apply(gray)

    # Mild unsharp mask; keeps original grayscale as a separate candidate.
    blurred = cv2.GaussianBlur(enhanced, (0, 0), 1.0)
    sharpened = cv2.addWeighted(enhanced, 1.35, blurred, -0.35, 0)

    # Estimate slow-changing illumination and divide it out. This can help
    # with page shadows, but it is kept as a separate candidate because it
    # can also amplify noise on very blurry images.
    illumination = cv2.GaussianBlur(gray, (0, 0), sigmaX=25, sigmaY=25)
    illumination = np.maximum(illumination, 1)
    shadow_corrected = cv2.divide(gray, illumination, scale=255)
    shadow_corrected = cv2.normalize(
        shadow_corrected, None, 0, 255, cv2.NORM_MINMAX
    ).astype(np.uint8)

    # Adaptive threshold is retained as an optional alternative.
    adaptive = cv2.adaptiveThreshold(
        enhanced, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY, 31, 11
    )

    return [
        ("grayscale", gray),
        ("contrast_enhanced", enhanced),
        ("shadow_corrected", shadow_corrected),
        ("mild_sharpen", sharpened),
        ("adaptive_threshold", adaptive)
    ]


# ------------------------------------------------------------
# TEXT CLEANING
# ------------------------------------------------------------

def clean_text(text):
    if not text:
        return ""

    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("\u00ad", "")
    text = text.replace("ﬁ", "fi").replace("ﬂ", "fl")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\s+([,.;:!?%)\]])", r"\1", text)
    text = re.sub(r"([(\[])\s+", r"\1", text)
    text = re.sub(r"\n[ \t]+", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)

    return text.strip()


# ------------------------------------------------------------
# TESSERACT OCR
# ------------------------------------------------------------

def tesseract_recognition(image, psm=6):
    config = (
        f"--oem 3 --psm {psm} "
        "-c preserve_interword_spaces=1"
    )

    data = pytesseract.image_to_data(
        image,
        lang="eng",
        config=config,
        output_type=Output.DICT,
        timeout=TESSERACT_TIMEOUT
    )

    line_map = {}
    all_confidences = []
    accepted_confidences = []

    for index, raw_word in enumerate(data["text"]):
        word = raw_word.strip()
        if not word:
            continue

        try:
            confidence = float(data["conf"][index])
        except (ValueError, TypeError):
            confidence = -1.0

        # IMPORTANT: retain detected words even with low confidence.
        # Negative confidence usually indicates a non-word structural row.
        if confidence < 0:
            continue

        all_confidences.append(confidence)
        if confidence >= 50:
            accepted_confidences.append(confidence)

        key = (
            int(data["block_num"][index]),
            int(data["par_num"][index]),
            int(data["line_num"][index])
        )

        top = int(data["top"][index])
        bottom = top + int(data["height"][index])

        if key not in line_map:
            line_map[key] = {
                "words": [],
                "top": top,
                "bottom": bottom
            }

        line_map[key]["words"].append({
            "text": word,
            "left": int(data["left"][index])
        })
        line_map[key]["top"] = min(line_map[key]["top"], top)
        line_map[key]["bottom"] = max(line_map[key]["bottom"], bottom)

    if not line_map:
        return None

    lines = []
    for key, item in line_map.items():
        words = sorted(item["words"], key=lambda value: value["left"])
        line_text = " ".join(word["text"] for word in words).strip()
        if line_text:
            lines.append({
                "text": line_text,
                "top": item["top"],
                "bottom": item["bottom"],
                "block_paragraph": key[:2]
            })

    lines.sort(key=lambda value: value["top"])
    if not lines:
        return None

    heights = [max(1, line["bottom"] - line["top"]) for line in lines]
    paragraph_gap = max(14, float(np.median(heights)) * 1.5)

    paragraphs = []
    current = [lines[0]["text"]]
    previous = lines[0]

    for line in lines[1:]:
        gap = line["top"] - previous["bottom"]
        new_paragraph = (
            line["block_paragraph"] != previous["block_paragraph"]
            or gap > paragraph_gap
        )

        if new_paragraph:
            paragraphs.append(" ".join(current))
            current = [line["text"]]
        else:
            current.append(line["text"])

        previous = line

    if current:
        paragraphs.append(" ".join(current))

    text = clean_text("\n\n".join(paragraphs))
    if not text:
        return None

    mean_confidence = (
        float(np.mean(all_confidences)) / 100.0
        if all_confidences else 0.0
    )

    return {
        "text": text,
        "confidence": mean_confidence,
        "engine": "Tesseract",
        "psm": psm,
        "detected_word_count": sum(len(item["words"]) for item in line_map.values()),
        "low_confidence_word_count": sum(
            1 for value in all_confidences if value < 50
        )
    }


# ------------------------------------------------------------
# EASYOCR
# ------------------------------------------------------------

def easyocr_recognition(image):
    reader = get_easy_reader()
    image = resize_image(image, 1800)

    results = reader.readtext(
        image,
        detail=1,
        paragraph=False,
        decoder="greedy",
        text_threshold=0.55,
        low_text=0.30,
        link_threshold=0.35,
        canvas_size=1800,
        mag_ratio=1.0,
        batch_size=1,
        workers=0
    )

    if not results:
        return None

    detections = []
    for box, raw_text, confidence in results:
        text = raw_text.strip()
        if not text:
            continue

        points = np.asarray(box, dtype=np.float32)
        detections.append({
            "text": text,
            "x": float(np.min(points[:, 0])),
            "top": float(np.min(points[:, 1])),
            "bottom": float(np.max(points[:, 1])),
            "center": float((np.min(points[:, 1]) + np.max(points[:, 1])) / 2),
            "height": float(max(1, np.max(points[:, 1]) - np.min(points[:, 1]))),
            "confidence": float(confidence)
        })

    if not detections:
        return None

    detections.sort(key=lambda item: (item["center"], item["x"]))

    lines = []
    for item in detections:
        match = None
        best_distance = float("inf")

        for line in lines:
            center = float(np.mean([word["center"] for word in line]))
            median_height = float(np.median([word["height"] for word in line]))
            tolerance = max(10.0, median_height * 0.6)
            distance = abs(item["center"] - center)

            if distance <= tolerance and distance < best_distance:
                match = line
                best_distance = distance

        if match is None:
            lines.append([item])
        else:
            match.append(item)

    line_records = []
    for line in lines:
        line.sort(key=lambda item: item["x"])
        line_records.append({
            "text": " ".join(item["text"] for item in line),
            "top": min(item["top"] for item in line),
            "bottom": max(item["bottom"] for item in line)
        })

    line_records.sort(key=lambda item: item["top"])
    if not line_records:
        return None

    heights = [max(1.0, item["bottom"] - item["top"]) for item in line_records]
    paragraph_gap = max(18.0, float(np.median(heights)) * 1.6)

    paragraphs = []
    current = [line_records[0]["text"]]
    previous = line_records[0]

    for line in line_records[1:]:
        if line["top"] - previous["bottom"] > paragraph_gap:
            paragraphs.append(" ".join(current))
            current = [line["text"]]
        else:
            current.append(line["text"])
        previous = line

    if current:
        paragraphs.append(" ".join(current))

    text = clean_text("\n\n".join(paragraphs))
    if not text:
        return None

    return {
        "text": text,
        "confidence": float(np.mean([item["confidence"] for item in detections])),
        "engine": "EasyOCR",
        "detected_word_count": len(detections)
    }


# ------------------------------------------------------------
# CANDIDATE RANKING
# ------------------------------------------------------------

def candidate_score(result):
    """
    Ranking heuristic only. It is NOT actual OCR accuracy.
    Prefer reasonable confidence and useful text length, but do not claim
    that a long output or high engine confidence proves completeness.
    """
    text = result.get("text", "")
    if not text.strip():
        return 0.0

    tokens = re.findall(r"\b[\w'-]+\b", text)
    if not tokens:
        return 0.0

    visible = [char for char in text if not char.isspace()]
    alpha_ratio = (
        sum(char.isalnum() for char in visible) / len(visible)
        if visible else 0.0
    )

    confidence = max(0.0, min(float(result.get("confidence", 0.0)), 1.0))
    plausible_token_ratio = sum(
        1 for token in tokens
        if len(token) <= 20 and re.search(r"[A-Za-z0-9]", token)
    ) / max(1, len(tokens))

    return (
        0.45 * confidence
        + 0.25 * alpha_ratio
        + 0.20 * plausible_token_ratio
        + 0.10 * min(len(visible) / 500.0, 1.0)
    )


def looks_like_usable_text(text):
    if not text or len(text.strip()) < 8:
        return False

    visible = [char for char in text if not char.isspace()]
    if not visible:
        return False

    return sum(char.isalnum() for char in visible) / len(visible) >= 0.40


# ------------------------------------------------------------
# MAIN EXTRACTION
# ------------------------------------------------------------

def extract_text(image_bytes):
    start_time = time.time()

    try:
        original = resize_image(decode_image(image_bytes))
        quality = assess_image_quality(original)

        # Try perspective correction, but keep the original as a candidate.
        page_image, perspective_corrected = rectify_document(original)

        image_sources = [("original", original)]
        if perspective_corrected:
            image_sources.append(("perspective_corrected", page_image))

        candidates = []
        errors = []
        tesseract_attempts = 0

        # Printed text: use a small, controlled set of variants and PSM modes.
        for source_name, source_image in image_sources:
            variants = make_ocr_variants(source_image)

            # Keep CPU work bounded: compare four distinct image treatments
            # with PSM 6, then one alternate layout mode on grayscale only.
            selected_variants = variants[:4]
            for variant_index, (variant_name, variant_image) in enumerate(selected_variants):
                psm_modes = (6, 3) if variant_index == 0 else (6,)
                for psm in psm_modes:
                    try:
                        result = tesseract_recognition(variant_image, psm=psm)
                        tesseract_attempts += 1

                        if result and looks_like_usable_text(result["text"]):
                            result["preprocessing"] = (
                                f"{source_name}/{variant_name}/PSM{psm}"
                            )
                            result["score"] = candidate_score(result)
                            candidates.append(result)

                    except Exception as error:
                        errors.append(
                            f"Tesseract {source_name}/{variant_name}/PSM{psm}: {error}"
                        )

        # EasyOCR is run once on the best available colour source. It is
        # expensive on CPU, so it is not repeatedly run on every variant.
        try:
            easy_result = easyocr_recognition(page_image if perspective_corrected else original)
            if easy_result and looks_like_usable_text(easy_result["text"]):
                easy_result["preprocessing"] = (
                    "perspective_corrected/original"
                    if perspective_corrected else "original"
                )
                easy_result["score"] = candidate_score(easy_result)
                candidates.append(easy_result)
        except Exception as error:
            errors.append(f"EasyOCR: {error}")

        processing_time = round(time.time() - start_time, 2)

        if not candidates:
            print("OCR completed but no usable candidates were produced.", flush=True)
            if errors:
                print("Candidate errors:", " | ".join(errors), flush=True)
            return {
                "success": False,
                "text": "",
                "confidence": 0,
                "paper_detected": None,
                "engine": None,
                "processing_time": processing_time,
                "image_quality": quality,
                "message": "No readable text could be detected. Try a sharper, brighter, straight-on image."
            }

        # Select by a transparent heuristic, not by confidence alone.
        best = max(candidates, key=lambda item: item["score"])
        final_text = clean_text(best["text"])

        # A short or low-confidence result is returned for review, not silently
        # rewritten or expanded by a language model.
        confidence_pct = round(float(best.get("confidence", 0.0)) * 100, 2)
        if confidence_pct < 45 or len(final_text) < 20:
            message = "Only partial or uncertain text was detected. Please review it or capture a clearer image."
        else:
            message = "Text extracted. Please review the result for recognition errors."

        # Return each engine's raw candidate so we can compare actual outputs.
        # The ranking score is only a heuristic, not verified OCR accuracy.
        candidate_summaries = [
            {
                "engine": item.get("engine"),
                "preprocessing": item.get("preprocessing"),
                "confidence": round(float(item.get("confidence", 0.0)) * 100, 2),
                "ranking_score": round(float(item.get("score", 0.0)), 3),
                "text": item.get("text", "")
            }
            for item in sorted(candidates, key=lambda value: value.get("score", 0), reverse=True)
        ]

        print("\n========== OCR DIAGNOSTICS ==========")
        print("Selected engine:", best["engine"], flush=True)
        print("Preprocessing:", best.get("preprocessing"), flush=True)
        print("Engine confidence:", confidence_pct, "% (not measured accuracy)", flush=True)
        print("Candidate ranking score:", round(best["score"], 3), flush=True)
        print("Tesseract attempts:", tesseract_attempts, flush=True)
        print("Perspective corrected:", perspective_corrected, flush=True)
        print("Image quality:", quality, flush=True)
        print("Processing time:", processing_time, "seconds", flush=True)
        print("\nAll candidate outputs:", flush=True)
        for number, item in enumerate(candidate_summaries, start=1):
            print(
                f"[{number}] {item['engine']} | {item['preprocessing']} | "
                f"confidence={item['confidence']}% | score={item['ranking_score']}",
                flush=True
            )
            print(item["text"], flush=True)
        print("\nSelected text:\n", final_text, flush=True)
        if errors:
            print("Candidate errors:", " | ".join(errors))
        print("=====================================\n")

        return {
            "success": bool(final_text),
            "text": final_text,
            "confidence": confidence_pct,
            "paper_detected": perspective_corrected,
            "engine": best["engine"],
            "processing_time": processing_time,
            "image_quality": quality,
            "preprocessing": best.get("preprocessing"),
            "candidate_results": candidate_summaries,
            "message": message
        }

    except Exception as error:
        processing_time = round(time.time() - start_time, 2)
        print("OCR ERROR:", str(error))

        return {
            "success": False,
            "text": "",
            "confidence": 0,
            "paper_detected": None,
            "engine": None,
            "processing_time": processing_time,
            "message": str(error)
        }


# ------------------------------------------------------------
# OPTIONAL EVALUATION METRICS
# ------------------------------------------------------------

def _edit_distance(reference, hypothesis):
    previous = list(range(len(hypothesis) + 1))

    for i, ref_char in enumerate(reference, start=1):
        current = [i]
        for j, hyp_char in enumerate(hypothesis, start=1):
            cost = 0 if ref_char == hyp_char else 1
            current.append(min(
                previous[j] + 1,
                current[j - 1] + 1,
                previous[j - 1] + cost
            ))
        previous = current

    return previous[-1]


def calculate_cer(reference_text, extracted_text):
    """Character Error Rate; requires manually verified reference text."""
    reference = re.sub(r"\s+", " ", reference_text.strip())
    hypothesis = re.sub(r"\s+", " ", extracted_text.strip())

    if not reference:
        return 0.0 if not hypothesis else 1.0

    return _edit_distance(reference, hypothesis) / len(reference)


def calculate_wer(reference_text, extracted_text):
    """Word Error Rate; requires manually verified reference text."""
    reference = reference_text.strip().split()
    hypothesis = extracted_text.strip().split()

    if not reference:
        return 0.0 if not hypothesis else 1.0

    return _edit_distance(reference, hypothesis) / len(reference)
