# JyotirMitra AI

**An AI-powered multimodal assistive application designed to support visually impaired individuals in their everyday activities.**

## About the Project

JyotirMitra AI is an AI-powered assistive application that combines computer vision, Optical Character Recognition (OCR), speech recognition and AI-based assistance.

It aims to make everyday interactions more accessible through voice-based controls, visual scene understanding, text recognition and object identification.

## Key Features

- **Smart Reader:** Extracts text from uploaded images and camera input using OCR.
- **Explore:** Helps users understand their surroundings through camera-based object detection and voice interaction.
- **Find Object:** Identifies and helps locate objects using YOLO-based object detection and voice commands.
- **AI Voice Assistant:** Supports natural-language interaction, intent recognition and intelligent tool selection.
- **Emergency Assistance:** Provides an emergency interface with location retrieval and trusted-contact management.
- **Activity History:** Maintains a record of supported application activities.
---

## Application Screenshots

### Home Page
![Home Page](Screenshots/Home.png)

### Smart Reader
![Smart Reader](Screenshots/SmartReader.png)

### Explore
![Explore](Screenshots/Explore.png)

### Find Object
![Find Object](Screenshots/FindObject.png)

### History
![History](Screenshots/History.png)

### Emergency Assistance
![Emergency Assistance](Screenshots/Emergency%20SOS.png)

## Technology Stack

| Component | Technologies |
|---|---|
| Frontend | React.js, Vite, CSS |
| Backend | Python, FastAPI |
| Object Detection | YOLO11, OpenCV |
| OCR | Tesseract, EasyOCR |
| Speech Recognition | Faster-Whisper |
| AI / LLM | Ollama, Qwen3 |
| Version Control | Git, GitHub |

## Computer Vision and AI

- **YOLO:** Used for camera-based object detection and identifying objects in the user's surroundings.
- **OpenCV:** Used for image processing and preprocessing.
- **OCR:** Tesseract and EasyOCR are used for extracting text from images.
- **Faster-Whisper:** Used for converting voice input into text.
- **Ollama with Qwen3:** Supports natural-language understanding and intent-based tool routing.

## Project Architecture

The application follows a frontend-backend architecture.

- **Frontend:** Provides the user interface, camera interaction and voice controls.
- **Backend:** Handles API requests, image processing, OCR and AI-related operations.
- **AI Components:** Support object detection, scene understanding, speech transcription and intent-based tool selection.

## Getting Started

### Prerequisites

- Python
- Node.js and npm
- Git
- Ollama (for local LLM functionality)
- Required Python dependencies

### 1. Clone the repository

```bash
git clone https://github.com/nilanjana1504/JyotirMitra-AI.git
cd JyotirMitra-AI
```

### 2. Set up the backend

```bash
cd backend
python -m venv venv
```

Activate the virtual environment on Windows:

```powershell
venv\Scripts\activate
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Start the backend:

```bash
python -m uvicorn main:app --reload --port 8000
```

Backend API documentation:

`http://127.0.0.1:8000/docs`

### 3. Set up the frontend

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the local Vite URL displayed in your terminal.

### 4. AI Model Setup

Some features require locally available AI models and their corresponding dependencies. Configure Ollama and obtain the required models before using the AI assistant and object detection functionality.

## Accessibility and Testing

Accessibility is an important design consideration in JyotirMitra AI.

The application includes:

- Voice-based interaction.
- Keyboard-only navigation.
- Visible keyboard focus indicators.
- Screen-reader compatibility considerations.
- Speech-based feedback.

**Screen-reader testing:** The application has been tested using NVDA (NonVisual Desktop Access) on Windows. Initial testing confirmed that page text and interactive elements could be accessed using the screen reader.

Keyboard-only navigation and visible focus indicators have also been checked across the application's pages.

## Current Limitations

- The application is currently designed and tested as a local prototype.
- Emergency SMS notifications are not yet integrated.
- Location retrieval depends on browser permission and device availability.
- Object detection and scene descriptions are assistive features, not replacements for established mobility aids such as a white cane.
- OCR accuracy can vary depending on image quality, lighting and handwriting.

## Future Scope

- Integration with a reliable emergency notification service.
- Improved OCR accuracy and processing speed.
- Further accessibility testing with visually impaired users.
- Deployment and cross-device compatibility improvements.
- Expansion of AI-powered assistive capabilities.

## Project Status

**Development prototype — ongoing improvements and finalisation.**

## Author

**Nilanjana Pal**

B.Tech — Electronics and Communication Engineering

GitHub: [@nilanjana1504](https://github.com/nilanjana1504)

---

*JyotirMitra AI — Technology with the purpose of making everyday experiences more accessible.*