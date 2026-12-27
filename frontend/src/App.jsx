import { useCallback, useEffect, useRef, useState } from "react";
import {
  getApiBaseUrl,
  getHandLane,
  sendHandFrame,
} from "./game/handControl.js";
import "./App.css";

function getCameraErrorMessage(error) {
  const message = error instanceof Error ? error.message : "Camera request failed";
  if (message.toLowerCase().includes("fetch")) {
    return "Cannot reach the hand-tracking service. Check its deployment and URL.";
  }
  if (error?.name === "NotAllowedError" || message === "Permission denied") {
    return "Allow camera access in your browser, then try again.";
  }
  if (error?.name === "NotFoundError") {
    return "No camera was found on this device.";
  }
  return message;
}

function App() {
  const [lane, setLane] = useState(1);
  const [score, setScore] = useState(0);
  const [gifts, setGifts] = useState(0);
  const [lives, setLives] = useState(3);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [gameOver, setGameOver] = useState(false);

  const [giftItems, setGiftItems] = useState([]);
  const [cloudItems, setCloudItems] = useState([]);

  // Hand tracking states
  const [handControl, setHandControl] = useState(false);
  const [cameraStatus, setCameraStatus] = useState("OFF");
  const [cameraError, setCameraError] = useState("");
  const cameraStreamRef = useRef(null);
  const cameraVideoRef = useRef(null);
  const cameraCanvasRef = useRef(null);
  const cameraSessionRef = useRef(null);

  const stopLocalCamera = useCallback(() => {
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    cameraSessionRef.current = null;
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
  }, []);

  const moveLeft = () => {
    if (playing) {
      setLane((v) => Math.max(0, v - 1));
    }
  };

  const moveRight = () => {
    if (playing) {
      setLane((v) => Math.min(2, v + 1));
    }
  };

  // Start and stop the player's browser camera.
  const toggleHandControl = async () => {
    if (handControl) {
      stopLocalCamera();
      setHandControl(false);
      setCameraStatus("OFF");
      setCameraError("");
      return;
    }

    let stream;
    try {
      setCameraStatus("CONNECTING...");
      setCameraError("");

      const apiBaseUrl = getApiBaseUrl();
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access requires HTTPS or a supported browser.");
      }

      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: 320 },
          height: { ideal: 240 },
        },
      });
      cameraStreamRef.current = stream;
      cameraSessionRef.current = crypto.randomUUID();
      cameraVideoRef.current.srcObject = stream;
      await cameraVideoRef.current.play();

      const response = await fetch(`${apiBaseUrl}/health`);
      if (!response.ok) {
        throw new Error("Hand-tracking service is not healthy.");
      }
      setHandControl(true);
      setCameraStatus("CONNECTED");
    } catch (error) {
      if (stream) stopLocalCamera();
      console.error("Camera error:", error);
      setCameraStatus("CAMERA ERROR");
      setCameraError(getCameraErrorMessage(error));
    }
  };

  // Keyboard controls
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "ArrowLeft" || event.key.toLowerCase() === "a") {
        moveLeft();
      }

      if (event.key === "ArrowRight" || event.key.toLowerCase() === "d") {
        moveRight();
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [playing]);

  // Send each player's camera frames to the stateless MediaPipe image endpoint.
  useEffect(() => {
    if (!handControl || !playing) return;

    let cancelled = false;
    let timer;

    const detectHand = async () => {
      try {
        const video = cameraVideoRef.current;
        const canvas = cameraCanvasRef.current;
        if (!video || !canvas || video.videoWidth === 0) {
          throw new Error("Camera is not ready. Try enabling hand control again.");
        }

        const width = Math.min(video.videoWidth, 320);
        const height = Math.round((video.videoHeight / video.videoWidth) * width);
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Could not capture a camera frame.");

        context.save();
        context.translate(width, 0);
        context.scale(-1, 1);
        context.drawImage(video, 0, 0, width, height);
        context.restore();

        const frame = await new Promise((resolve, reject) => {
          canvas.toBlob(
            (blob) => {
              if (blob) resolve(blob);
              else reject(new Error("Could not encode a camera frame."));
            },
            "image/jpeg",
            0.7
          );
        });
        const data = await sendHandFrame(
          getApiBaseUrl(),
          cameraSessionRef.current,
          frame
        );
        if (data.detected) {
          setLane(getHandLane(data.x));
        }
      } catch (error) {
        if (cancelled) return;
        console.error("Hand tracking error:", error);
        setCameraStatus("CAMERA ERROR");
        setCameraError(getCameraErrorMessage(error));
        setHandControl(false);
        stopLocalCamera();
        return;
      }

      if (!cancelled) {
        timer = setTimeout(detectHand, 150);
      }
    };

    detectHand();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [handControl, playing, stopLocalCamera]);

  // Generate and move gifts and cloud obstacles
  useEffect(() => {
    if (!playing) return;

    let frames = 0;
    let giftId = 0;
    let cloudId = 0;

    const timer = setInterval(() => {
      frames++;

      setGiftItems((current) => {
        let updated = current
          .map((item) => ({ ...item, y: item.y + 1.2 }))
          .filter((item) => item.y < 105);

        if (frames % 40 === 0) {
          updated.push({
            id: giftId++,
            lane: Math.floor(Math.random() * 3),
            y: 0,
          });
        }

        return updated;
      });

      setCloudItems((current) => {
        let updated = current
          .map((item) => ({ ...item, y: item.y + 0.8 }))
          .filter((item) => item.y < 100);

        if (frames % 100 === 0) {
          updated.push({
            id: cloudId++,
            lane: Math.floor(Math.random() * 3),
            y: 0,
          });
        }

        return updated;
      });
    }, 50);

    return () => clearInterval(timer);
  }, [playing]);

  // Collect gifts
  useEffect(() => {
    const collected = giftItems.filter(
      (item) =>
        item.lane === lane &&
        item.y >= 76 &&
        item.y <= 88
    );

    if (collected.length > 0) {
      const ids = collected.map((item) => item.id);

      setGiftItems((current) =>
        current.filter((item) => !ids.includes(item.id))
      );

      setGifts((v) => v + collected.length);
      setScore((v) => v + collected.length * 10);
    }
  }, [giftItems, lane]);

  // Cloud collision detection
  useEffect(() => {
    if (!playing) return;

    const collision = cloudItems.find(
      (item) =>
        item.lane === lane &&
        item.y >= 76 &&
        item.y <= 88
    );

    if (collision) {
      setCloudItems((current) =>
        current.filter((item) => item.id !== collision.id)
      );

      setLives((v) => Math.max(0, v - 1));
    }
  }, [cloudItems, lane, playing]);

  // Missed gift detection
  useEffect(() => {
    if (!playing) return;

    const missed = giftItems.filter(
      (item) => item.y >= 100
    );

    if (missed.length > 0) {
      const ids = missed.map((item) => item.id);

      setGiftItems((current) =>
        current.filter((item) => !ids.includes(item.id))
      );

      setLives((current) =>
        Math.max(0, current - missed.length)
      );
    }
  }, [giftItems, playing]);

  // Game over
  useEffect(() => {
    if (lives <= 0) {
      setPlaying(false);
      setGameOver(true);
    }
  }, [lives]);

  // Stop the local camera when the component is removed.
  useEffect(() => {
    return () => {
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  // Restart game
  const restartGame = () => {
    setLane(1);
    setScore(0);
    setGifts(0);
    setLives(3);
    setGiftItems([]);
    setCloudItems([]);
    setGameOver(false);
    setPlaying(true);
    setStarted(true);
  };

  return (
    <main className="game">
      <video
        ref={cameraVideoRef}
        autoPlay
        muted
        playsInline
        aria-hidden="true"
        style={{ display: "none" }}
      />
      <canvas ref={cameraCanvasRef} style={{ display: "none" }} />
      <div className="sky">
        <div className="moon">☾</div>
        <div className="stars">✦　·　✧　　✦　·　✧</div>

        <div className="cloud cloud-one">☁</div>
        <div className="cloud cloud-two">☁</div>
        <div className="cloud cloud-three">☁</div>
        <div className="cloud cloud-four">☁</div>

        {/* Gift objects */}
        {giftItems.map((item) => (
          <div
            key={item.id}
            className="floating-gift"
            style={{
              left: `${20 + item.lane * 30}%`,
              top: `${item.y}%`,
              transform: `translateX(-50%) scale(${0.55 + item.y / 180})`,
              zIndex: Math.floor(item.y),
              animation: "none",
            }}
          >
            🎁
          </div>
        ))}

        {/* Moving cloud obstacles */}
        {cloudItems.map((item) => (
          <div
            key={item.id}
            className="cloud-obstacle"
            style={{
              left: `${20 + item.lane * 30}%`,
              top: `${item.y}%`,
              transform: `translateX(-50%) scale(${0.55 + item.y / 180})`,
              zIndex: Math.floor(item.y),
            }}
          >
            ☁️
          </div>
        ))}
      </div>

      {/* Game information */}
      <header className="hud">
        <div className="brand">
          <span>✦</span> JINGLE JET
        </div>

        <div className="stats">
          <div className="stat">
            <span>⭐ SCORE</span>
            <strong>{score}</strong>
          </div>

          <div className="stat">
            <span>🎁 GIFTS</span>
            <strong>{gifts}</strong>
          </div>

          <div className="stat">
            <span>❤️ LIVES</span>
            <strong>{lives}</strong>
          </div>
        </div>
      </header>

      {/* Flying view */}
      <section className="flight-view">
        <div className="flight-message">
          <span>THE CHRISTMAS SKY AWAITS</span>
          <h1>Santa's Magical Journey</h1>
        </div>

        <div className="horizon-glow" />

        <div
          className="reindeer-team"
          style={{
            transform: `translateX(calc(-50% + ${(lane - 1) * 30}vw))`,
            transition: "transform 0.25s ease",
          }}
        >
          <div className="reindeer reindeer-left">
            <span className="antlers">♣</span>
            <span className="deer-body">🦌</span>
          </div>

          <div className="reindeer reindeer-right">
            <span className="antlers">♣</span>
            <span className="deer-body">🦌</span>
          </div>

          <div className="gift-basket">
            <span>🎁</span>
            <span>🎀</span>
            <span>🎁</span>
          </div>
        </div>

        <div className="reindeer-reins" />

        <div className="sleigh-edge">
          <span>🎄</span>
          <span className="sleigh-label">SANTA'S SLEIGH</span>
          <span>🎄</span>
        </div>
      </section>

      {/* Keyboard and button controls */}
      <div className="controls">
        <button onClick={moveLeft} disabled={!playing}>
          ←
        </button>

        <div className="control-info">
          <strong>STEER YOUR SLEIGH</strong>
          <span>Use ← → keys or hand gestures</span>
        </div>

        <button onClick={moveRight} disabled={!playing}>
          →
        </button>
      </div>

      {/* Camera status */}
      <div className="camera-status">
        <span className="status-dot" />
        HAND TRACKING: {cameraStatus}
        {cameraError && (
          <span className="camera-error" role="alert">
            {cameraError}
          </span>
        )}

        <button
          onClick={toggleHandControl}
          disabled={cameraStatus === "CONNECTING..."}
          style={{ marginLeft: "12px" }}
        >
          {handControl
            ? "STOP HAND CONTROL"
            : "ENABLE HAND CONTROL"}
        </button>
      </div>

      {/* Lane indicator */}
      <div className="lane-indicator">
        {[0, 1, 2].map((item) => (
          <span
            key={item}
            className={lane === item ? "active-lane" : ""}
          />
        ))}
      </div>

      {/* Start screen */}
      {!started && (
        <div className="pause-overlay start-overlay">
          <div className="start-content">
            <span className="start-icon">🎅</span>
            <p className="start-subtitle">WELCOME TO</p>
            <h1>JINGLE JET</h1>

            <p className="start-description">
              Fly through the magical Christmas sky!
            </p>

            <div className="start-instructions">
              🎁 Collect gifts to earn points
              <br />
              ☁️ Avoid the clouds
              <br />
              ⬅️ ➡️ Move your reindeer
            </div>

            <div className="start-camera-setup">
              <strong className="camera-setup-title">
                STEP 1: ENABLE HAND CONTROL
              </strong>
              <p>
                This is optional. Move your hand left or right in front of the
                camera to steer. Keyboard controls still work.
              </p>
              <strong aria-live="polite">HAND TRACKING: {cameraStatus}</strong>
              {cameraError && (
                <span className="camera-error" role="alert">
                  {cameraError}
                </span>
              )}
              <button
                className="camera-setup-button"
                onClick={toggleHandControl}
                disabled={cameraStatus === "CONNECTING..."}
              >
                {cameraStatus === "CONNECTING..."
                  ? "CONNECTING..."
                  : handControl
                    ? "STOP HAND CONTROL"
                    : "ENABLE HAND CONTROL"}
              </button>
            </div>

            <strong className="start-play-label">STEP 2: START THE GAME</strong>
            <button
              onClick={() => {
                setStarted(true);
                setPlaying(true);
              }}
            >
              PLAY NOW ✨
            </button>
          </div>
        </div>
      )}

      {/* Pause screen */}
      {!playing && started && !gameOver && (
        <div className="pause-overlay">
          <h2>Flight Paused</h2>

          <button onClick={() => setPlaying(true)}>
            RESUME FLIGHT
          </button>
        </div>
      )}

      {/* Game over screen */}
      {gameOver && (
        <div className="pause-overlay">
          <h2>GAME OVER!</h2>
          <p>Your Score: {score}</p>
          <p>Gifts Collected: {gifts}</p>

          <button onClick={restartGame}>
            PLAY AGAIN
          </button>
        </div>
      )}

      {/* Pause button */}
      <button
        className="pause-button"
        onClick={() => setPlaying((v) => !v)}
        disabled={gameOver}
      >
        {playing ? "Ⅱ" : "▶"}
      </button>
    </main>
  );
}

export default App;