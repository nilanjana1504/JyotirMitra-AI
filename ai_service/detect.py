
from ultralytics import YOLO
import cv2
import numpy as np
from pathlib import Path

# Project paths
BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent

MODEL_PATH = PROJECT_ROOT / "backend" / "yolo11n.pt"

# Load YOLO model only once
print("Loading YOLO model...")

model = YOLO(str(MODEL_PATH))

print("YOLO model loaded successfully!")


def detect_objects(image):

    # Accept an image path or an OpenCV image
    if isinstance(image, (str, Path)):
        image = cv2.imread(str(image))

    # Validate image
    if image is None:
        raise ValueError("Unable to read image.")

    if not isinstance(image, np.ndarray):
        raise ValueError("Invalid image format.")

    if image.ndim != 3 or image.shape[2] != 3:
        raise ValueError("Expected a color image.")

    # Run YOLO detection
    results = model.predict(
        source=image,
        conf=0.40,
        imgsz=640,
        save=False,
        verbose=False
    )

    detected_objects = []

    if not results:
        return detected_objects

    for result in results:

        if result.boxes is None:
            continue

        image_height, image_width = result.orig_shape

        for box in result.boxes:

            # Object class
            class_id = int(box.cls[0])
            object_name = model.names[class_id]

            # Confidence percentage
            confidence = float(box.conf[0]) * 100

            # Bounding box coordinates
            x1, y1, x2, y2 = box.xyxy[0].tolist()

            # Normalized centre coordinates
            x_center = ((x1 + x2) / 2) / image_width
            y_center = ((y1 + y2) / 2) / image_height

            # Normalized bounding box coordinates
            detected_objects.append({
                "object": object_name,
                "confidence": round(confidence, 2),

                "x_center": round(x_center, 4),
                "y_center": round(y_center, 4),

                "bbox": {
                    "x1": round(x1 / image_width, 4),
                    "y1": round(y1 / image_height, 4),
                    "x2": round(x2 / image_width, 4),
                    "y2": round(y2 / image_height, 4)
                }
            })

    return detected_objects


# Standalone testing
if __name__ == "__main__":

    test_image = BASE_DIR / "test.jpg"

    image = cv2.imread(str(test_image))

    detections = detect_objects(image)

    print("\nDetection Results:")

    for item in detections:
        print(item)

