import {
  HandLandmarker,
  FilesetResolver
} from "./mediapipe/vision_bundle.mjs";

const video = document.getElementById("webcam");
const loadingElement = document.getElementById("loading");
const appContainer = document.getElementById("app");
const gestureCursor = document.getElementById("gesture-cursor");

// State
let handLandmarker = undefined;
let webcamRunning = false;
let lastVideoTime = -1;

let currentScreen = "screen-welcome";


// UI Elements
const screens = document.querySelectorAll(".screen");
const nameInputText = document.getElementById("name-input-text");
const btnNextKeyboard = document.getElementById("btn-next-keyboard");
const btnNextConfirm = document.getElementById("btn-next-confirm");

// Smart Board State
const canvas = document.getElementById("drawing-canvas");
const ctx = canvas ? canvas.getContext("2d") : null;
let currentColor = "#f8fafc";
let currentSize = 6;
let isEraser = false;
let isDrawingMode = false;
let lastDrawPos = null;

function resizeCanvas() {
  if (!canvas) return;
  const container = canvas.parentElement;
  canvas.width = container.clientWidth;
  canvas.height = container.clientHeight;
}
window.addEventListener("resize", resizeCanvas);
// Call resize later when screen is switched



// Generate Keyboard
function generateKeyboard() {
  const kbContainer = document.getElementById("virtual-keyboard");
  const layout = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
    ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
    ['Z', 'X', 'C', 'V', 'B', 'N', 'M', 'Del'],
    ['Space']
  ];

  layout.forEach(row => {
    const rowDiv = document.createElement("div");
    rowDiv.className = "kb-row";
    row.forEach(key => {
      const btn = document.createElement("button");
      btn.className = "key-btn";
      btn.textContent = key;
      if (key === "Space") btn.classList.add("space");
      if (key === "Del") btn.classList.add("action");

      btn.onclick = () => handleKeyPress(key);
      rowDiv.appendChild(btn);
    });
    kbContainer.appendChild(rowDiv);
  });
}



// Navigation Logic
function switchScreen(screenId) {
  screens.forEach(s => s.classList.remove("active"));
  document.getElementById(screenId).classList.add("active");
  currentScreen = screenId;


}

document.querySelectorAll("[data-action]").forEach(btn => {
  btn.addEventListener("click", (e) => {
    const action = e.currentTarget.dataset.action;

    if (action === "next-services") {
      switchScreen("screen-board");
      setTimeout(resizeCanvas, 50); // Ensure layout is done
    }
    if (action === "back-welcome") switchScreen("screen-welcome");

    if (action === "back-services") {
      switchScreen("screen-board");
      setTimeout(resizeCanvas, 50);
    }
    if (action === "next-keyboard") switchScreen("screen-keyboard");

    if (action === "back-datetime") switchScreen("screen-datetime");
    if (action === "next-confirm") switchScreen("screen-confirm");

    if (action === "back-keyboard") switchScreen("screen-keyboard");
    if (action === "confirm") {
      switchScreen("screen-success");
      setTimeout(() => {
        // Reset

        document.querySelectorAll(".selected").forEach(el => el.classList.remove("selected"));
        btnNextKeyboard.disabled = true;
        btnNextConfirm.disabled = true;
        nameInputText.textContent = "Type here...";
        nameInputText.classList.add("placeholder");
        switchScreen("screen-welcome");
      }, 4000);
    }
  });
});

// Board Tools Logic
document.querySelectorAll(".color-btn").forEach(btn => {
  btn.addEventListener("click", (e) => {
    isEraser = false;
    currentColor = e.currentTarget.dataset.color;
    document.querySelectorAll(".color-btn").forEach(b => b.classList.remove("selected"));
    e.currentTarget.classList.add("selected");
    document.getElementById("btn-eraser").classList.remove("selected");
  });
});

document.querySelectorAll(".size-btn").forEach(btn => {
  btn.addEventListener("click", (e) => {
    currentSize = parseInt(e.currentTarget.dataset.size);
    document.querySelectorAll(".size-btn").forEach(b => b.classList.remove("selected"));
    e.currentTarget.classList.add("selected");
  });
});

document.getElementById("btn-eraser")?.addEventListener("click", (e) => {
  isEraser = true;
  document.querySelectorAll(".color-btn").forEach(b => b.classList.remove("selected"));
  e.currentTarget.classList.add("selected");
});

document.getElementById("btn-clear")?.addEventListener("click", () => {
  document.getElementById("btn-eraser").classList.remove("selected");

  if (ctx && canvas) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
});

document.getElementById("btn-save")?.addEventListener("click", () => {
  if (canvas) {
    const dataURL = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = dataURL;
    a.download = "smart-board.png";
    a.click();
  }
});



// Initialize Hand Landmarker
async function createHandLandmarker() {
  const vision = await FilesetResolver.forVisionTasks(
    "./mediapipe/wasm"
  );
  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: `./mediapipe/hand_landmarker.task`,
      delegate: "GPU"
    },
    runningMode: "VIDEO",
    numHands: 1
  });

  loadingElement.classList.add("hidden");
  appContainer.classList.remove("hidden");
  generateKeyboard();
  startCamera();
}

// Start Camera
async function startCamera() {
  const constraints = {
    video: {
      facingMode: "user",
      width: { ideal: 640 },
      height: { ideal: 480 }
    }
  };
  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    video.srcObject = stream;
    video.addEventListener("loadeddata", () => {
      webcamRunning = true;
      window.requestAnimationFrame(predictWebcam);
    });
  } catch (err) {
    console.error("Error accessing webcam:", err);
  }
}

// Interaction State
let isSelecting = false;
let hoveredElement = null;
let handVisible = false;

function setHandVisible(visible) {
  if (visible !== handVisible) {
    handVisible = visible;
    if (visible) {
      gestureCursor.classList.remove("hidden");
    } else {
      gestureCursor.classList.add("hidden");
      if (hoveredElement) {
        hoveredElement.classList.remove("hover-active", "pinch-active");
        hoveredElement = null;
      }
    }
  }
}

function processGesture(x, y, selecting) {
  gestureCursor.style.left = `${x}px`;
  gestureCursor.style.top = `${y}px`;

  // Find DOM element under cursor
  // (The cursor has pointer-events: none in CSS so it won't block this)
  let el = document.elementFromPoint(x, y);

  // Bubble up to find clickable element
  let clickable = null;
  while (el && el !== document.body) {
    if (el.tagName === "BUTTON" && !el.disabled) {
      clickable = el;
      break;
    }
    el = el.parentElement;
  }

  // Handle Hover state
  if (clickable !== hoveredElement) {
    if (hoveredElement) hoveredElement.classList.remove("hover-active", "pinch-active");
    if (clickable) clickable.classList.add("hover-active");
    hoveredElement = clickable;

    // If we sweep over a new button while holding the selection gesture, click it immediately
    if (selecting && hoveredElement) {
      hoveredElement.classList.add("pinch-active");
      hoveredElement.click();
    }
  }

  // Handle Selection state
  if (selecting) {
    gestureCursor.classList.add("pinching");
    // If just started selection on an element
    if (hoveredElement && !isSelecting) {
      hoveredElement.classList.add("pinch-active");
      hoveredElement.click(); // Trigger actual click immediately
    }
  } else {
    gestureCursor.classList.remove("pinching");
    if (isSelecting && hoveredElement) {
      hoveredElement.classList.remove("pinch-active");
    }
  }

  isSelecting = selecting;
}

function drawOnCanvas(x, y, isDrawing) {
  if (!ctx || !canvas) return;

  // Adjust x,y to be relative to canvas
  const rect = canvas.getBoundingClientRect();
  const canvasX = x - rect.left;
  const canvasY = y - rect.top;

  if (isDrawing) {
    if (!lastDrawPos) {
      lastDrawPos = { x: canvasX, y: canvasY };
      return;
    }

    ctx.beginPath();
    ctx.moveTo(lastDrawPos.x, lastDrawPos.y);
    ctx.lineTo(canvasX, canvasY);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = currentSize;

    if (isEraser) {
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "rgba(0,0,0,1)";
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = currentColor;
    }

    ctx.stroke();
    lastDrawPos = { x: canvasX, y: canvasY };
  } else {
    lastDrawPos = null;
  }
}

let lastTime = 0;
async function predictWebcam(currentTime) {
  if (webcamRunning && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const results = handLandmarker.detectForVideo(video, performance.now());

    if (results.landmarks && results.landmarks.length > 0) {
      setHandVisible(true);
      const landmarks = results.landmarks[0];

      const indexTip = landmarks[8];
      const indexPip = landmarks[6];
      const thumbTip = landmarks[4];
      const middleTip = landmarks[12];
      const middlePip = landmarks[10];
      const ringTip = landmarks[16];
      const ringPip = landmarks[14];
      const pinkyTip = landmarks[20];
      const pinkyPip = landmarks[18];

      const px = (1 - indexTip.x) * window.innerWidth;
      const py = indexTip.y * window.innerHeight;

      // Simple gesture detection
      const isIndexUp = indexTip.y < indexPip.y;
      const isMiddleUp = middleTip.y < middlePip.y;
      const isRingUp = ringTip.y < ringPip.y;
      const isPinkyUp = pinkyTip.y < pinkyPip.y;

      const isAllUp = isIndexUp && isMiddleUp && isRingUp && isPinkyUp;
      const isSelecting = isIndexUp && isMiddleUp && !isAllUp;

      if (isAllUp && currentScreen === "screen-board") {
        isEraser = true;
        document.querySelectorAll(".color-btn").forEach(b => b.classList.remove("selected"));
        document.getElementById("btn-eraser")?.classList.add("selected");

      }

      // Filter jitter
      const smoothedX = px;
      const smoothedY = py;

      // Always update cursor position to track the finger
      gestureCursor.style.left = `${smoothedX}px`;
      gestureCursor.style.top = `${smoothedY}px`;

      // Check if we are drawing or pointer mode
      let shouldDraw = false;
      if (currentScreen === "screen-board") {
        if (isIndexUp && !isMiddleUp) {
          shouldDraw = true;
          gestureCursor.classList.remove("hidden");
          gestureCursor.classList.add("drawing-mode");
        } else {
          gestureCursor.classList.remove("hidden");
          gestureCursor.classList.remove("drawing-mode");
        }
        drawOnCanvas(smoothedX, smoothedY, shouldDraw);
      }

      if (!shouldDraw) {
        processGesture(smoothedX, smoothedY, isSelecting);
      }

    } else {
      setHandVisible(false);
    }
  }

  if (webcamRunning) {
    window.requestAnimationFrame(predictWebcam);
  }
}

createHandLandmarker();
