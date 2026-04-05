const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const hud = document.getElementById('hud');
const startScreen = document.getElementById('startScreen');
const gameOverScreen = document.getElementById('gameOverScreen');
const scoreEl = document.getElementById('score');
const killsEl = document.getElementById('kills');
const timerEl = document.getElementById('timer');

let W, H, cx, cy, arenaR;
let snakes, food, particles, score, kills, timeLeft, difficulty, running, animId;
let lastTime, timerAcc;

const DIFF = {
  easy:   { aiCount: 2, aiSpeed: 1.8, label: 'Easy' },
  normal: { aiCount: 3, aiSpeed: 2.4, label: 'Normal' },
  hard:   { aiCount: 4, aiSpeed: 2.9, label: 'Hard' }
};
const PLAYER_SPEED = 2.6;
const SEG_SPACING = 8;
const HEAD_R = 6;
const BODY_R = 4.5;
const FOOD_R = 4;
const MAX_FOOD = 5;
const TURN_RATE = 0.07;
const AI_TURN_RATE = 0.06;
const ROUND_TIME = 90;
const AI_COLORS = ['#e74c3c','#2ecc71','#f1c40f','#9b59b6'];
const PLAYER_COLOR = '#3498db';

function resize() {
  W = canvas.width = window.innerWidth;
  H = canvas.height = window.innerHeight;
  cx = W / 2; cy = H / 2;
  arenaR = Math.min(W, H) * 0.42;
}
window.addEventListener('resize', resize);
resize();

// Input
let keys = {};
let swipeDir = null;
window.addEventListener('keydown', e => keys[e.key.toLowerCase()] = true);
window.addEventListener('keyup', e => keys[e.key.toLowerCase()] = false);

let touchStart = null;
canvas.addEventListener('touchstart', e => {
  e.preventDefault();
  touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
}, { passive: false });
canvas.addEventListener('touchmove', e => {
  e.preventDefault();
  if (!touchStart) return;
  const dx = e.touches[0].clientX - touchStart.x;
  const dy = e.touches[0].clientY - touchStart.y;
  if (Math.abs(dx) + Math.abs(dy) > 15) {
    swipeDir = Math.atan2(dy, dx);
  }
}, { passive: false });
canvas.addEventListener('touchend', () => { touchStart = null; });

function getPlayerTarget(snake) {
  let tx = null, ty = null;
  if (keys['arrowleft'] || keys['a']) { tx = -1; ty = 0; }
  if (keys['arrowright'] || keys['d']) { tx = 1; ty = 0; }
  if (keys['arrowup'] || keys['w']) { tx = 0; ty = -1; }
  if (keys['arrowdown'] || keys['s']) { tx = 0; ty = 1; }
  if (tx !== null) return Math.atan2(ty, tx);
  if (swipeDir !== null) return swipeDir;
  return null;
}

function createSnake(x, y, angle, color, isPlayer, speed) {
  const segs = [];
  for (let i = 0; i < 5; i++) {
    segs.push({ x: x - Math.cos(angle) * i * SEG_SPACING, y: y - Math.sin(angle) * i * SEG_SPACING });
  }
  return { segs, angle, color, isPlayer, speed, alive: true, growQueue: 0, aiTimer: 0, aiTarget: null };
}

function randomInArena(margin) {
  const a = Math.random() * Math.PI * 2;
  const r = Math.random() * (arenaR - margin);
  return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
}

function spawnFood() {
  while (food.length < MAX_FOOD) {
    const p = randomInArena(20);
    food.push({ x: p.x, y: p.y, t: Math.random() * Math.PI * 2 });
  }
}

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function steerToward(current, target, rate) {
  const d = angleDiff(current, target);
  if (Math.abs(d) < rate) return target;
  return current + Math.sign(d) * rate;
}

function aiThink(snake, dt) {
  const head = snake.segs[0];
  snake.aiTimer -= dt;

  // Find nearest food
  let nearestFood = null, nearFoodDist = Infinity;
  for (const f of food) {
    const d = dist(head, f);
    if (d < nearFoodDist) { nearFoodDist = d; nearestFood = f; }
  }

  // Wall avoidance — check distance to arena edge
  const dEdge = arenaR - dist(head, { x: cx, y: cy });
  if (dEdge < 40) {
    // Steer toward center
    const toCenter = Math.atan2(cy - head.y, cx - head.x);
    snake.angle = steerToward(snake.angle, toCenter, AI_TURN_RATE * 2);
    return;
  }

  // Avoid other snake heads/bodies that are close
  for (const other of snakes) {
    if (other === snake || !other.alive) continue;
    for (let i = 0; i < Math.min(other.segs.length, 15); i++) {
      const d = dist(head, other.segs[i]);
      if (d < 25) {
        const away = Math.atan2(head.y - other.segs[i].y, head.x - other.segs[i].x);
        snake.angle = steerToward(snake.angle, away, AI_TURN_RATE * 2.5);
        return;
      }
    }
  }

  // Random direction change
  if (snake.aiTimer <= 0) {
    snake.aiTimer = 0.5 + Math.random() * 1.5;
    if (Math.random() < 0.3) {
      snake.aiTarget = snake.angle + (Math.random() - 0.5) * 1.5;
    } else if (nearestFood) {
      snake.aiTarget = Math.atan2(nearestFood.y - head.y, nearestFood.x - head.x);
    }
  }

  // Chase food or wander
  if (nearestFood && nearFoodDist < 200) {
    const target = Math.atan2(nearestFood.y - head.y, nearestFood.x - head.x);
    snake.angle = steerToward(snake.angle, target, AI_TURN_RATE);
  } else if (snake.aiTarget !== null) {
    snake.angle = steerToward(snake.angle, snake.aiTarget, AI_TURN_RATE);
  }
}

function moveSnake(snake) {
  const head = snake.segs[0];
  const nx = head.x + Math.cos(snake.angle) * snake.speed;
  const ny = head.y + Math.sin(snake.angle) * snake.speed;
  snake.segs.unshift({ x: nx, y: ny });
  if (snake.growQueue > 0) {
    snake.growQueue--;
  } else {
    snake.segs.pop();
  }
}

function killSnake(snake) {
  snake.alive = false;
  for (const seg of snake.segs) {
    const a = Math.random() * Math.PI * 2;
    const spd = 1 + Math.random() * 3;
    particles.push({ x: seg.x, y: seg.y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, r: BODY_R, color: snake.color, life: 1 });
  }
}

function checkCollisions() {
  for (const snake of snakes) {
    if (!snake.alive) continue;
    const head = snake.segs[0];

    // Arena wall
    if (dist(head, { x: cx, y: cy }) > arenaR - HEAD_R) {
      killSnake(snake);
      continue;
    }

    // Self collision (skip first few segments)
    for (let i = 8; i < snake.segs.length; i++) {
      if (dist(head, snake.segs[i]) < HEAD_R + BODY_R - 2) {
        killSnake(snake);
        break;
      }
    }
    if (!snake.alive) continue;

    // Collision with other snakes
    for (const other of snakes) {
      if (other === snake || !other.alive) continue;
      for (let i = 0; i < other.segs.length; i++) {
        const threshold = (i === 0) ? HEAD_R * 2 : HEAD_R + BODY_R;
        if (dist(head, other.segs[i]) < threshold - 1) {
          // Head-on: both die
          if (i === 0) {
            killSnake(snake);
            killSnake(other);
            if (!snake.isPlayer && other.isPlayer) { kills++; score += 50; }
            if (!other.isPlayer && snake.isPlayer) { kills++; score += 50; }
          } else {
            // snake ran into other's body
            killSnake(snake);
            if (snake.isPlayer) break;
            if (!snake.isPlayer && other.isPlayer) { kills++; score += 50; }
          }
          break;
        }
      }
      if (!snake.alive) break;
    }

    // Eat food
    if (snake.alive) {
      for (let i = food.length - 1; i >= 0; i--) {
        if (dist(head, food[i]) < HEAD_R + FOOD_R + 2) {
          snake.growQueue += 3;
          food.splice(i, 1);
          if (snake.isPlayer) score += 10;
        }
      }
    }
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vx *= 0.96;
    p.vy *= 0.96;
    p.life -= dt * 1.5;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

function drawArena() {
  ctx.fillStyle = '#0a0a1a';
  ctx.fillRect(0, 0, W, H);
  ctx.beginPath();
  ctx.arc(cx, cy, arenaR, 0, Math.PI * 2);
  ctx.strokeStyle = '#333';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Subtle inner glow
  const grad = ctx.createRadialGradient(cx, cy, arenaR * 0.8, cx, cy, arenaR);
  grad.addColorStop(0, 'transparent');
  grad.addColorStop(1, 'rgba(50,50,80,0.15)');
  ctx.fillStyle = grad;
  ctx.fill();
}

function drawSnake(snake) {
  if (!snake.alive) return;
  // Body segments back to front
  for (let i = snake.segs.length - 1; i >= 0; i--) {
    const seg = snake.segs[i];
    const isHead = i === 0;
    const r = isHead ? HEAD_R : BODY_R;
    const alpha = 0.5 + 0.5 * (1 - i / snake.segs.length);
    ctx.beginPath();
    ctx.arc(seg.x, seg.y, r, 0, Math.PI * 2);
    ctx.fillStyle = snake.color;
    ctx.globalAlpha = alpha;
    ctx.fill();
    if (isHead) {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // Eyes
      const ex1 = seg.x + Math.cos(snake.angle - 0.4) * 3;
      const ey1 = seg.y + Math.sin(snake.angle - 0.4) * 3;
      const ex2 = seg.x + Math.cos(snake.angle + 0.4) * 3;
      const ey2 = seg.y + Math.sin(snake.angle + 0.4) * 3;
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(ex1, ey1, 1.5, 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.beginPath(); ctx.arc(ex2, ey2, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function drawFood(t) {
  for (const f of food) {
    const pulse = 1 + 0.25 * Math.sin(t * 4 + f.t);
    const r = FOOD_R * pulse;
    // Glow
    const glow = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r * 3);
    glow.addColorStop(0, 'rgba(255,200,100,0.3)');
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(f.x, f.y, r * 3, 0, Math.PI * 2);
    ctx.fill();
    // Core
    ctx.beginPath();
    ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#ffc864';
    ctx.fill();
  }
}

function drawParticles() {
  for (const p of particles) {
    ctx.globalAlpha = p.life;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function getHighScores() {
  try { return JSON.parse(localStorage.getItem('snakeArenaHS') || '{}'); }
  catch { return {}; }
}
function saveHighScore(diff, s) {
  const hs = getHighScores();
  if (!hs[diff] || s > hs[diff]) { hs[diff] = s; localStorage.setItem('snakeArenaHS', JSON.stringify(hs)); }
}

function showGameOver() {
  running = false;
  hud.style.display = 'none';
  const player = snakes.find(s => s.isPlayer);
  const won = player && player.alive;
  const aliveCount = snakes.filter(s => s.alive && !s.isPlayer).length;
  saveHighScore(difficulty, score);
  const hs = getHighScores();

  gameOverScreen.innerHTML = `
    <h2>${won ? 'VICTORY' : 'DEFEATED'}</h2>
    <div class="stat">Score: <span>${score}</span></div>
    <div class="stat">Snakes Killed: <span>${kills}</span></div>
    <div class="stat">AI Remaining: <span>${aliveCount}</span></div>
    <div class="stat">High Score (${DIFF[difficulty].label}): <span>${hs[difficulty] || 0}</span></div>
    <button id="playAgain" onclick="document.getElementById('gameOverScreen').style.display='none'; document.getElementById('startScreen').style.display='block';">Play Again</button>
  `;
  gameOverScreen.style.display = 'block';
}

function update(dt) {
  const now = performance.now() / 1000;

  // Timer
  timerAcc += dt;
  if (timerAcc >= 1) { timerAcc -= 1; timeLeft--; timerEl.textContent = Math.max(0, timeLeft); }
  if (timeLeft <= 0) { showGameOver(); return; }

  // Player input
  const player = snakes.find(s => s.isPlayer && s.alive);
  if (player) {
    const target = getPlayerTarget(player);
    if (target !== null) {
      player.angle = steerToward(player.angle, target, TURN_RATE);
    }
  }

  // AI
  for (const s of snakes) {
    if (!s.isPlayer && s.alive) aiThink(s, dt);
  }

  // Move all
  for (const s of snakes) {
    if (s.alive) moveSnake(s);
  }

  checkCollisions();
  spawnFood();
  updateParticles(dt);

  // Update HUD
  scoreEl.textContent = score;
  killsEl.textContent = kills;

  // Check game end: player dead or all AI dead
  if (player && !player.alive) { showGameOver(); return; }
  if (snakes.filter(s => !s.isPlayer && s.alive).length === 0) { showGameOver(); return; }
}

function draw(t) {
  drawArena();
  drawFood(t);
  for (const s of snakes) drawSnake(s);
  drawParticles();
}

function loop(ts) {
  if (!running) return;
  const dt = Math.min((ts - lastTime) / 1000, 0.05);
  lastTime = ts;
  update(dt);
  if (!running) return;
  draw(ts / 1000);
  animId = requestAnimationFrame(loop);
}

window.startGame = function(diff) {
  difficulty = diff;
  const cfg = DIFF[diff];
  resize();

  snakes = [];
  food = [];
  particles = [];
  score = 0; kills = 0; timeLeft = ROUND_TIME; timerAcc = 0;

  // Player starts near center
  const pAngle = Math.random() * Math.PI * 2;
  snakes.push(createSnake(cx + Math.cos(pAngle) * 60, cy + Math.sin(pAngle) * 60, pAngle, PLAYER_COLOR, true, PLAYER_SPEED));

  // AI snakes spaced evenly
  for (let i = 0; i < cfg.aiCount; i++) {
    const a = (Math.PI * 2 * i / cfg.aiCount) + Math.PI;
    const spawnR = arenaR * 0.5;
    snakes.push(createSnake(cx + Math.cos(a) * spawnR, cy + Math.sin(a) * spawnR, a + Math.PI, AI_COLORS[i], false, cfg.aiSpeed));
  }

  spawnFood();
  keys = {};
  swipeDir = null;

  startScreen.style.display = 'none';
  gameOverScreen.style.display = 'none';
  hud.style.display = 'flex';
  timerEl.textContent = ROUND_TIME;

  running = true;
  lastTime = performance.now();
  if (animId) cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
};
