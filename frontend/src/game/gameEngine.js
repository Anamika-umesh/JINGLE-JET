
export function startGame(canvas) {
  const ctx = canvas.getContext("2d");

  let running = true;
  let animationId;
  let score = 0;
  let playerLane = 1;
  let lastTime = 0;
  let giftTimer = 0;

  const gifts = [];
  const clouds = [];

  function resize() {
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
  }

  for (let i = 0; i < 8; i++) {
    clouds.push({
      x: Math.random() * 1000,
      y: Math.random() * 600,
      size: 35 + Math.random() * 35,
      speed: 15 + Math.random() * 30
    });
  }

  function moveLeft() {
    playerLane = Math.max(0, playerLane - 1);
  }

  function moveRight() {
    playerLane = Math.min(2, playerLane + 1);
  }

  function handleKey(event) {
    if (event.key === "ArrowLeft") moveLeft();
    if (event.key === "ArrowRight") moveRight();
  }

  window.addEventListener("keydown", handleKey);
  window.addEventListener("resize", resize);
  resize();

  function drawSky() {
    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, "#1678bd");
    gradient.addColorStop(0.65, "#76c9ed");
    gradient.addColorStop(1, "#d9f5ff");

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    clouds.forEach(cloud => {
      cloud.x -= cloud.speed / 60;

      if (cloud.x < -100) {
        cloud.x = canvas.width + 100;
        cloud.y = Math.random() * canvas.height * 0.7;
      }

      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.beginPath();
      ctx.arc(cloud.x, cloud.y, cloud.size, 0, Math.PI * 2);
      ctx.arc(cloud.x + 35, cloud.y - 15, cloud.size * 0.8, 0, Math.PI * 2);
      ctx.arc(cloud.x + 65, cloud.y, cloud.size, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawGifts(delta) {
    giftTimer += delta;

    if (giftTimer > 1.5) {
      gifts.push({
        lane: Math.floor(Math.random() * 3),
        y: -40
      });
      giftTimer = 0;
    }

    gifts.forEach((gift, index) => {
      gift.y += 190 * delta;

      const x = canvas.width * (0.2 + gift.lane * 0.3);
      const size = 35;

      ctx.font = `${size}px Arial`;
      ctx.textAlign = "center";
      ctx.fillText("🎁", x, gift.y);

      if (
        gift.lane === playerLane &&
        gift.y > canvas.height - 190 &&
        gift.y < canvas.height - 110
      ) {
        score += 10;
        gifts.splice(index, 1);
      } else if (gift.y > canvas.height + 50) {
        gifts.splice(index, 1);
      }
    });
  }

  function drawPlayer() {
    const x = canvas.width * (0.2 + playerLane * 0.3);
    const y = canvas.height - 170;

    ctx.textAlign = "center";
    ctx.font = "65px Arial";
    ctx.fillText("🦌", x - 45, y);
    ctx.fillText("🦌", x + 45, y);

    // Sleigh front edge
    ctx.fillStyle = "#8e2929";
    ctx.beginPath();
    ctx.moveTo(x - 110, canvas.height);
    ctx.lineTo(x - 75, y + 15);
    ctx.lineTo(x + 75, y + 15);
    ctx.lineTo(x + 110, canvas.height);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "#e8bd68";
    ctx.lineWidth = 7;
    ctx.stroke();
  }

  function drawScore() {
    ctx.fillStyle = "white";
    ctx.font = "bold 25px Arial";
    ctx.textAlign = "left";
    ctx.fillText(`🎁 Score: ${score}`, 25, 45);
  }

  function animate(time) {
    if (!running) return;

    const delta = Math.min((time - lastTime) / 1000, 0.05);
    lastTime = time;

    drawSky();
    drawGifts(delta);
    drawPlayer();
    drawScore();

    animationId = requestAnimationFrame(animate);
  }

  animationId = requestAnimationFrame(animate);

  return function stopGame() {
    running = false;
    cancelAnimationFrame(animationId);
    window.removeEventListener("keydown", handleKey);
    window.removeEventListener("resize", resize);
  };
}
