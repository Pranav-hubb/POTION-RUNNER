(() => {
  'use strict';

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  // Logical canvas dimensions (16:9)
  const W = 960;
  const H = 540;
  const GROUND_Y = 442;

  // UI Elements
  const titleOverlay = document.getElementById('titleOverlay');
  const pauseOverlay = document.getElementById('pauseOverlay');
  const gameOverOverlay = document.getElementById('gameOverOverlay');
  const startBtn = document.getElementById('startBtn');
  const resumeBtn = document.getElementById('resumeBtn');
  const restartFromPauseBtn = document.getElementById('restartFromPauseBtn');
  const restartBtn = document.getElementById('restartBtn');
  const muteBtn = document.getElementById('muteBtn');
  const muteIcon = document.getElementById('muteIcon');
  const pauseBtn = document.getElementById('pauseBtn');
  const pauseIcon = document.getElementById('pauseIcon');
  const finalScoreEl = document.getElementById('finalScore');
  const bestScoreEl = document.getElementById('bestScore');
  const finalPotionsEl = document.getElementById('finalPotions');
  const finalDistanceEl = document.getElementById('finalDistance');

  // Persistent High Score
  const BEST_KEY = 'potion_runner_best_v1';
  let bestScore = Number(localStorage.getItem(BEST_KEY) || 0);

  // Audio Synthesizer (Web Audio API)
  const Sound = (() => {
    let ac = null;
    let muted = false;

    function ensure() {
      if (!ac) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) ac = new AudioCtx();
      }
      if (ac && ac.state === 'suspended') {
        ac.resume().catch(() => {});
      }
    }

    function tone(freq, endFreq, duration, type = 'sine', volume = 0.08, delay = 0) {
      if (muted || !ac) return;
      const now = ac.currentTime + delay;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    return {
      unlock: ensure,
      isMuted: () => muted,
      toggleMute() {
        muted = !muted;
        muteIcon.textContent = muted ? '🔇' : '🔊';
        return muted;
      },
      jump() {
        ensure();
        tone(280, 560, 0.14, 'triangle', 0.09);
      },
      doubleJump() {
        ensure();
        tone(440, 880, 0.16, 'sine', 0.08);
        tone(660, 990, 0.12, 'triangle', 0.05, 0.04);
      },
      potion(combo = 1) {
        ensure();
        const base = 520 + Math.min(combo, 10) * 42;
        tone(base, base * 1.25, 0.12, 'sine', 0.09);
        tone(base * 1.5, base * 1.8, 0.16, 'triangle', 0.06, 0.05);
      },
      delivery() {
        ensure();
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((n, i) => tone(n, n, 0.24, 'triangle', 0.08, i * 0.065));
      },
      hit() {
        ensure();
        tone(170, 55, 0.26, 'sawtooth', 0.1);
        tone(110, 48, 0.22, 'square', 0.05, 0.03);
      },
      gameOver() {
        ensure();
        tone(392, 330, 0.28, 'triangle', 0.08, 0);
        tone(329.6, 261.6, 0.34, 'triangle', 0.08, 0.16);
        tone(261.6, 174.6, 0.5, 'sine', 0.09, 0.34);
      }
    };
  })();

  // Game State
  const STATE = {
    TITLE: 'title',
    PLAYING: 'playing',
    PAUSED: 'paused',
    GAMEOVER: 'gameover'
  };

  let state = STATE.TITLE;
  let score = 0;
  let distance = 0;
  let potionsCollected = 0;
  let combo = 0;
  let comboTimer = 0;
  let speed = 340;
  let lives = 3;
  const MAX_LIVES = 3;
  let time = 0;
  let shakeTime = 0;
  let shakeMag = 0;
  let nextDeliveryDist = 150;

  // Input
  let duckHeld = false;

  // Entities
  const player = {
    x: 165,
    y: GROUND_Y,
    w: 44,
    h: 72,
    vy: 0,
    jumpsLeft: 2,
    grounded: true,
    ducking: false,
    invuln: 0,
    runCycle: 0,
    squashX: 1,
    squashY: 1,
    scarfPoints: Array.from({ length: 7 }, (_, i) => ({ x: 165 - i * 8, y: GROUND_Y - 46 }))
  };

  const POTION_TYPES = [
    { name: 'ruby', color: '#ff4f79', glow: 'rgba(255, 79, 121, 0.55)', liquid: '#ff95b0', points: 25 },
    { name: 'sapphire', color: '#45b6ff', glow: 'rgba(69, 182, 255, 0.55)', liquid: '#9be0ff', points: 30 },
    { name: 'emerald', color: '#39e0a6', glow: 'rgba(57, 224, 166, 0.55)', liquid: '#a2f7d8', points: 35 },
    { name: 'amber', color: '#ffbf47', glow: 'rgba(255, 191, 71, 0.6)', liquid: '#ffe49e', points: 50 }
  ];

  let obstacles = [];
  let potions = [];
  let particles = [];
  let floatingTexts = [];
  let deliveryPosts = [];
  let spawnTimer = 1.2;
  let potionTimer = 0.7;

  // Background parallax assets
  const stars = Array.from({ length: 65 }, () => ({
    x: Math.random() * W,
    y: Math.random() * (GROUND_Y - 140),
    r: Math.random() * 1.8 + 0.5,
    phase: Math.random() * Math.PI * 2,
    speed: Math.random() * 2 + 1
  }));

  const fireflies = Array.from({ length: 22 }, () => ({
    x: Math.random() * W,
    y: 120 + Math.random() * (GROUND_Y - 140),
    r: Math.random() * 2.2 + 1,
    vx: -18 - Math.random() * 26,
    phase: Math.random() * Math.PI * 2,
    color: Math.random() > 0.35 ? '#ffe794' : '#7cf5cf'
  }));

  const treesFar = Array.from({ length: 14 }, (_, i) => ({
    x: i * 90 + Math.random() * 35,
    h: 110 + Math.random() * 85,
    w: 36 + Math.random() * 26
  }));

  const treesNear = Array.from({ length: 10 }, (_, i) => ({
    x: i * 130 + Math.random() * 50,
    h: 155 + Math.random() * 90,
    w: 50 + Math.random() * 32,
    hasLantern: i % 3 === 0
  }));

  const groundMushrooms = Array.from({ length: 12 }, (_, i) => ({
    x: i * 110 + Math.random() * 60,
    scale: 0.7 + Math.random() * 0.65,
    hue: i % 2 === 0 ? '#6ef2d6' : '#f28ae8'
  }));

  // Helpers
  function resetGame() {
    score = 0;
    distance = 0;
    potionsCollected = 0;
    combo = 0;
    comboTimer = 0;
    speed = 340;
    lives = MAX_LIVES;
    shakeTime = 0;
    shakeMag = 0;
    nextDeliveryDist = 150;

    player.y = GROUND_Y;
    player.vy = 0;
    player.jumpsLeft = 2;
    player.grounded = true;
    player.ducking = false;
    player.invuln = 0;
    player.runCycle = 0;
    player.squashX = 1;
    player.squashY = 1;
    player.scarfPoints.forEach((p, i) => {
      p.x = player.x - i * 8;
      p.y = player.y - 46;
    });

    obstacles = [];
    potions = [];
    particles = [];
    floatingTexts = [];
    deliveryPosts = [];
    spawnTimer = 1.15;
    potionTimer = 0.55;
    duckHeld = false;
  }

  function setState(next) {
    state = next;
    titleOverlay.classList.toggle('hidden', state !== STATE.TITLE);
    pauseOverlay.classList.toggle('hidden', state !== STATE.PAUSED);
    gameOverOverlay.classList.toggle('hidden', state !== STATE.GAMEOVER);
    pauseBtn.classList.toggle('hidden', state !== STATE.PLAYING && state !== STATE.PAUSED);
    pauseIcon.textContent = state === STATE.PAUSED ? '▶' : '⏸';
  }

  function startGame() {
    Sound.unlock();
    resetGame();
    setState(STATE.PLAYING);
  }

  function togglePause() {
    if (state === STATE.PLAYING) {
      setState(STATE.PAUSED);
    } else if (state === STATE.PAUSED) {
      setState(STATE.PLAYING);
    }
  }

  function triggerJump() {
    if (state === STATE.TITLE) {
      startGame();
      return;
    }
    if (state === STATE.GAMEOVER) {
      startGame();
      return;
    }
    if (state !== STATE.PLAYING) return;

    if (player.jumpsLeft > 0) {
      const isDouble = !player.grounded && player.jumpsLeft === 1;
      player.vy = isDouble ? -610 : -670;
      player.grounded = false;
      player.ducking = false;
      player.jumpsLeft--;
      player.squashX = 0.78;
      player.squashY = 1.24;

      if (isDouble) {
        Sound.doubleJump();
        spawnBurst(player.x, player.y - 8, '#7cf5cf', 14, 140);
        spawnBurst(player.x, player.y - 8, '#ffe39c', 8, 90);
      } else {
        Sound.jump();
        spawnBurst(player.x, player.y - 4, '#d9d0b8', 7, 90);
      }
    }
  }

  function spawnBurst(x, y, color, count, maxSpeed) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * maxSpeed;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 40,
        r: 2 + Math.random() * 3.5,
        color,
        life: 0.4 + Math.random() * 0.45,
        maxLife: 0.85
      });
    }
  }

  function addFloatingText(x, y, text, color = '#ffe39c', size = 20) {
    floatingTexts.push({ x, y, text, color, size, life: 1.0, maxLife: 1.0 });
  }

  function spawnObstacle() {
    const roll = Math.random();
    if (roll < 0.42) {
      // Cursed thorny bramble
      const w = 44 + Math.random() * 14;
      const h = 42 + Math.random() * 14;
      obstacles.push({
        type: 'bramble',
        x: W + 30,
        y: GROUND_Y,
        w,
        h
      });
    } else if (roll < 0.72) {
      // Rune crate / ancient stone
      obstacles.push({
        type: 'crate',
        x: W + 30,
        y: GROUND_Y,
        w: 46,
        h: 52
      });
    } else {
      // Swooping shadow bat (duck under or jump over)
      const high = Math.random() > 0.35;
      obstacles.push({
        type: 'bat',
        x: W + 40,
        y: high ? GROUND_Y - 76 : GROUND_Y - 122,
        w: 52,
        h: 34,
        phase: Math.random() * Math.PI * 2
      });
    }
  }

  function spawnPotionGroup() {
    const type = POTION_TYPES[Math.floor(Math.random() * POTION_TYPES.length)];
    const pattern = Math.random();
    if (pattern < 0.5) {
      // Arc of 3 potions
      const baseY = GROUND_Y - 62;
      for (let i = 0; i < 3; i++) {
        potions.push({
          x: W + 40 + i * 48,
          y: baseY - (i === 1 ? 54 : 8),
          r: 15,
          type,
          phase: i * 0.7
        });
      }
    } else if (pattern < 0.82) {
      // Single high potion (rewards double jump)
      potions.push({
        x: W + 40,
        y: GROUND_Y - 148,
        r: 16,
        type: POTION_TYPES[3], // Amber high value
        phase: Math.random() * Math.PI * 2
      });
    } else {
      // Low line (easy while running/sliding)
      for (let i = 0; i < 2; i++) {
        potions.push({
          x: W + 40 + i * 52,
          y: GROUND_Y - 38,
          r: 15,
          type,
          phase: i * 0.9
        });
      }
    }
  }

  // Input listeners
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault();
      if (!e.repeat) triggerJump();
    } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
      e.preventDefault();
      duckHeld = true;
    } else if (e.code === 'KeyM') {
      Sound.toggleMute();
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      togglePause();
    } else if (e.code === 'Enter' && (state === STATE.TITLE || state === STATE.GAMEOVER)) {
      startGame();
    } else if (e.code === 'KeyR' && (state === STATE.GAMEOVER || state === STATE.PAUSED)) {
      startGame();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowDown' || e.code === 'KeyS') {
      duckHeld = false;
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (state === STATE.PLAYING) {
      triggerJump();
    }
  });

  startBtn.addEventListener('click', startGame);
  resumeBtn.addEventListener('click', togglePause);
  restartFromPauseBtn.addEventListener('click', startGame);
  restartBtn.addEventListener('click', startGame);
  pauseBtn.addEventListener('click', togglePause);
  muteBtn.addEventListener('click', () => Sound.toggleMute());

  // Collision helper (slightly forgiving hitbox)
  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function update(dt) {
    time += dt;

    // Gentle ambient firefly movement even on title screen
    for (const f of fireflies) {
      f.x += f.vx * dt * (state === STATE.PLAYING ? 1.4 : 0.45);
      f.y += Math.sin(time * 2 + f.phase) * 14 * dt;
      if (f.x < -10) {
        f.x = W + 10;
        f.y = 110 + Math.random() * (GROUND_Y - 140);
      }
    }

    if (state !== STATE.PLAYING) {
      // Gentle scarf sway on title screen
      updateScarf(dt, 110);
      return;
    }

    // Difficulty ramp
    speed = Math.min(690, 340 + distance * 0.24);
    const dx = speed * dt;
    distance += dx * 0.045;
    score += dx * 0.03;

    // Combo decay
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) combo = 0;
    }

    // Screen shake decay
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

    // Invulnerability timer
    if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);

    // Scroll background elements
    for (const t of treesFar) {
      t.x -= dx * 0.22;
      if (t.x + t.w < -40) t.x = W + 40 + Math.random() * 60;
    }
    for (const t of treesNear) {
      t.x -= dx * 0.52;
      if (t.x + t.w < -60) t.x = W + 60 + Math.random() * 70;
    }
    for (const m of groundMushrooms) {
      m.x -= dx;
      if (m.x < -40) m.x = W + 40 + Math.random() * 90;
    }

    // Player physics
    player.ducking = duckHeld && player.grounded;
    if (duckHeld && !player.grounded) {
      player.vy += 1750 * dt; // Fast-fall when holding down mid-air
    }

    const gravity = 1850;
    player.vy += gravity * dt;
    player.y += player.vy * dt;

    if (player.y >= GROUND_Y) {
      if (!player.grounded) {
        player.squashX = 1.22;
        player.squashY = 0.8;
        spawnBurst(player.x, GROUND_Y - 2, '#b9aa8f', 5, 70);
      }
      player.y = GROUND_Y;
      player.vy = 0;
      player.grounded = true;
      player.jumpsLeft = 2;
    }

    // Ease squash & stretch back to normal
    player.squashX += (1 - player.squashX) * Math.min(1, dt * 14);
    player.squashY += (1 - player.squashY) * Math.min(1, dt * 14);
    player.runCycle += dt * (speed / 28);

    updateScarf(dt, speed);

    // Delivery milestone post every 150m
    if (distance >= nextDeliveryDist) {
      nextDeliveryDist += 150;
      deliveryPosts.push({ x: W + 80, delivered: false });
    }

    for (let i = deliveryPosts.length - 1; i >= 0; i--) {
      const post = deliveryPosts[i];
      post.x -= dx;
      if (!post.delivered && post.x <= player.x) {
        post.delivered = true;
        const bonus = 150;
        score += bonus;
        Sound.delivery();
        addFloatingText(post.x, GROUND_Y - 130, `DELIVERY +${bonus}!`, '#ffe39c', 26);
        spawnBurst(post.x, GROUND_Y - 95, '#ffe39c', 22, 180);
        spawnBurst(post.x, GROUND_Y - 95, '#4de0b2', 12, 150);
      }
      if (post.x < -120) deliveryPosts.splice(i, 1);
    }

    // Spawn obstacles
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnObstacle();
      const minInterval = Math.max(0.76, 1.55 - distance * 0.0009);
      spawnTimer = minInterval + Math.random() * 0.65;
    }

    // Spawn potions
    potionTimer -= dt;
    if (potionTimer <= 0) {
      spawnPotionGroup();
      potionTimer = 1.65 + Math.random() * 1.15;
    }

    // Player hitbox
    const pH = player.ducking ? 40 : 68;
    const playerBox = {
      x: player.x - 16,
      y: player.y - pH,
      w: 32,
      h: pH
    };

    // Update obstacles
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const o = obstacles[i];
      o.x -= dx * (o.type === 'bat' ? 1.14 : 1);

      const box = {
        x: o.x - o.w * 0.42,
        y: o.y - o.h * 0.9,
        w: o.w * 0.84,
        h: o.h * 0.85
      };

      if (player.invuln <= 0 && rectsOverlap(playerBox, box)) {
        lives--;
        combo = 0;
        player.invuln = 1.35;
        shakeTime = 0.28;
        shakeMag = 9;
        Sound.hit();
        spawnBurst(player.x, player.y - 36, '#ff5d7a', 18, 170);
        addFloatingText(player.x, player.y - 84, 'CRASH!', '#ff7d95', 22);

        if (lives <= 0) {
          endGame();
          return;
        }
      }

      if (o.x + o.w < -60) obstacles.splice(i, 1);
    }

    // Update potions
    for (let i = potions.length - 1; i >= 0; i--) {
      const p = potions[i];
      p.x -= dx;
      const bobY = p.y + Math.sin(time * 4.5 + p.phase) * 6;
      const px = player.x;
      const py = player.y - pH * 0.5;
      const distSq = (p.x - px) ** 2 + (bobY - py) ** 2;

      if (distSq < (p.r + 28) ** 2) {
        potionsCollected++;
        combo++;
        comboTimer = 2.6;
        const mult = 1 + Math.min(combo - 1, 5) * 0.25;
        const pts = Math.round(p.type.points * mult);
        score += pts;
        Sound.potion(combo);
        spawnBurst(p.x, bobY, p.type.color, 12, 130);
        addFloatingText(
          p.x,
          bobY - 12,
          combo >= 3 ? `+${pts} x${combo}` : `+${pts}`,
          p.type.liquid,
          combo >= 3 ? 20 : 17
        );
        potions.splice(i, 1);
        continue;
      }

      if (p.x < -50) potions.splice(i, 1);
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 320 * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    // Update floating texts
    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.y -= 48 * dt;
      ft.life -= dt;
      if (ft.life <= 0) floatingTexts.splice(i, 1);
    }
  }

  function updateScarf(dt, flowSpeed) {
    const anchorX = player.x - 6;
    const anchorY = player.y - (player.ducking ? 28 : 48);
    player.scarfPoints[0].x = anchorX;
    player.scarfPoints[0].y = anchorY;

    for (let i = 1; i < player.scarfPoints.length; i++) {
      const prev = player.scarfPoints[i - 1];
      const curr = player.scarfPoints[i];
      const targetX = prev.x - 8.5 - (flowSpeed / 500) * 2;
      const wave = Math.sin(time * 12 - i * 0.9) * (3.5 + flowSpeed * 0.008);
      const targetY = prev.y + wave;
      curr.x += (targetX - curr.x) * Math.min(1, dt * 18);
      curr.y += (targetY - curr.y) * Math.min(1, dt * 16);
    }
  }

  function endGame() {
    const finalScore = Math.floor(score);
    if (finalScore > bestScore) {
      bestScore = finalScore;
      localStorage.setItem(BEST_KEY, String(bestScore));
    }
    finalScoreEl.textContent = finalScore.toLocaleString();
    bestScoreEl.textContent = bestScore.toLocaleString();
    finalPotionsEl.textContent = String(potionsCollected);
    finalDistanceEl.textContent = `${Math.floor(distance)}m`;
    Sound.gameOver();
    setState(STATE.GAMEOVER);
  }

  // Drawing functions
  function drawSky() {
    const grad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    grad.addColorStop(0, '#0f1433');
    grad.addColorStop(0.52, '#222457');
    grad.addColorStop(0.84, '#5a3869');
    grad.addColorStop(1, '#9c5c5c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, GROUND_Y);

    // Stars
    for (const s of stars) {
      const twinkle = 0.45 + 0.55 * Math.sin(time * s.speed + s.phase);
      ctx.fillStyle = `rgba(255, 245, 214, ${twinkle.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Glowing Crescent Moon
    const moonX = 770;
    const moonY = 98;
    const moonGlow = ctx.createRadialGradient(moonX, moonY, 18, moonX, moonY, 92);
    moonGlow.addColorStop(0, 'rgba(255, 232, 168, 0.42)');
    moonGlow.addColorStop(1, 'rgba(255, 232, 168, 0)');
    ctx.fillStyle = moonGlow;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 92, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fff0c4';
    ctx.beginPath();
    ctx.arc(moonX, moonY, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#181c42';
    ctx.beginPath();
    ctx.arc(moonX + 11, moonY - 6, 26, 0, Math.PI * 2);
    ctx.fill();

    // Distant floating castle silhouette
    ctx.save();
    const castleY = 178 + Math.sin(time * 0.7) * 5;
    const castleX = 240;
    ctx.fillStyle = 'rgba(30, 28, 66, 0.65)';
    // Island rock
    ctx.beginPath();
    ctx.moveTo(castleX - 58, castleY);
    ctx.lineTo(castleX + 58, castleY);
    ctx.lineTo(castleX + 26, castleY + 34);
    ctx.lineTo(castleX - 6, castleY + 50);
    ctx.lineTo(castleX - 38, castleY + 26);
    ctx.closePath();
    ctx.fill();
    // Spires
    ctx.fillRect(castleX - 34, castleY - 46, 16, 46);
    ctx.fillRect(castleX - 10, castleY - 68, 22, 68);
    ctx.fillRect(castleX + 18, castleY - 40, 14, 40);
    drawTriangle(castleX - 38, castleY - 46, castleX - 26, castleY - 76, castleX - 14, castleY - 46);
    drawTriangle(castleX - 14, castleY - 68, castleX + 1, castleY - 104, castleX + 16, castleY - 68);
    drawTriangle(castleX + 15, castleY - 40, castleX + 25, castleY - 66, castleX + 35, castleY - 40);
    // Warm tiny windows
    ctx.fillStyle = '#ffd982';
    ctx.fillRect(castleX - 2, castleY - 52, 5, 7);
    ctx.fillRect(castleX - 28, castleY - 30, 4, 6);
    ctx.fillRect(castleX + 23, castleY - 26, 4, 6);
    ctx.restore();
  }

  function drawTriangle(x1, y1, x2, y2, x3, y3) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.closePath();
    ctx.fill();
  }

  function drawParallaxForest() {
    // Distant mountain ridge
    ctx.fillStyle = '#241f49';
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    for (let x = 0; x <= W; x += 80) {
      const y = GROUND_Y - 110 - Math.sin(x * 0.008 + 1.2) * 38 - Math.cos(x * 0.019) * 18;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, GROUND_Y);
    ctx.closePath();
    ctx.fill();

    // Far trees
    ctx.fillStyle = '#1d1c3d';
    for (const t of treesFar) {
      ctx.fillRect(t.x + t.w * 0.4, GROUND_Y - t.h * 0.35, t.w * 0.2, t.h * 0.35);
      drawTriangle(t.x, GROUND_Y - t.h * 0.24, t.x + t.w * 0.5, GROUND_Y - t.h, t.x + t.w, GROUND_Y - t.h * 0.24);
      drawTriangle(t.x + 6, GROUND_Y - t.h * 0.5, t.x + t.w * 0.5, GROUND_Y - t.h * 1.12, t.x + t.w - 6, GROUND_Y - t.h * 0.5);
    }

    // Near trees + hanging lanterns
    for (const t of treesNear) {
      ctx.fillStyle = '#131630';
      ctx.fillRect(t.x + t.w * 0.4, GROUND_Y - t.h * 0.4, t.w * 0.2, t.h * 0.4);
      drawTriangle(t.x, GROUND_Y - t.h * 0.28, t.x + t.w * 0.5, GROUND_Y - t.h, t.x + t.w, GROUND_Y - t.h * 0.28);

      if (t.hasLantern) {
        const lx = t.x + t.w * 0.72;
        const ly = GROUND_Y - t.h * 0.36;
        const glow = ctx.createRadialGradient(lx, ly, 2, lx, ly, 36);
        glow.addColorStop(0, 'rgba(255, 214, 112, 0.55)');
        glow.addColorStop(1, 'rgba(255, 214, 112, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(lx, ly, 36, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe294';
        ctx.fillRect(lx - 3, ly - 4, 6, 8);
      }
    }
  }

  function drawGround() {
    // Mossy upper lip
    ctx.fillStyle = '#2e5e4e';
    ctx.fillRect(0, GROUND_Y, W, 12);

    // Cobblestone path body
    const g = ctx.createLinearGradient(0, GROUND_Y + 10, 0, H);
    g.addColorStop(0, '#3a344c');
    g.addColorStop(1, '#191627');
    ctx.fillStyle = g;
    ctx.fillRect(0, GROUND_Y + 10, W, H - GROUND_Y - 10);

    // Scrolling cobblestones
    const offset = (distance * 22.2) % 64;
    ctx.fillStyle = 'rgba(255, 240, 220, 0.08)';
    for (let x = -offset; x < W + 64; x += 64) {
      ctx.beginPath();
      ctx.roundRect(x + 6, GROUND_Y + 20, 48, 18, 6);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(x + 28, GROUND_Y + 46, 52, 20, 6);
      ctx.fill();
    }

    // Glowing forest mushrooms along the edge
    for (const m of groundMushrooms) {
      const s = m.scale;
      ctx.fillStyle = '#d9ccb8';
      ctx.fillRect(m.x - 3 * s, GROUND_Y - 9 * s, 6 * s, 10 * s);
      ctx.fillStyle = m.hue;
      ctx.beginPath();
      ctx.arc(m.x, GROUND_Y - 9 * s, 9 * s, Math.PI, 0);
      ctx.fill();
    }
  }

  function drawDeliveryPost(post) {
    const x = post.x;
    // Wooden signpost & hanging potion lantern
    ctx.fillStyle = '#5c3c24';
    ctx.fillRect(x - 6, GROUND_Y - 118, 12, 118);
    ctx.fillRect(x - 6, GROUND_Y - 108, 42, 10);

    // Banner
    ctx.fillStyle = post.delivered ? '#39e0a6' : '#f5c96b';
    ctx.beginPath();
    ctx.moveTo(x + 12, GROUND_Y - 98);
    ctx.lineTo(x + 34, GROUND_Y - 98);
    ctx.lineTo(x + 34, GROUND_Y - 68);
    ctx.lineTo(x + 23, GROUND_Y - 76);
    ctx.lineTo(x + 12, GROUND_Y - 68);
    ctx.closePath();
    ctx.fill();

    // Glow
    const glowColor = post.delivered ? 'rgba(57, 224, 166, 0.5)' : 'rgba(245, 201, 107, 0.45)';
    const gl = ctx.createRadialGradient(x + 23, GROUND_Y - 82, 4, x + 23, GROUND_Y - 82, 48);
    gl.addColorStop(0, glowColor);
    gl.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.arc(x + 23, GROUND_Y - 82, 48, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawObstacle(o) {
    if (o.type === 'bramble') {
      ctx.save();
      ctx.translate(o.x, o.y);
      ctx.fillStyle = '#2d1c2e';
      ctx.strokeStyle = '#8b4367';
      ctx.lineWidth = 2;
      // Spiky bush
      ctx.beginPath();
      ctx.moveTo(-o.w * 0.5, 0);
      ctx.lineTo(-o.w * 0.42, -o.h * 0.72);
      ctx.lineTo(-o.w * 0.16, -o.h * 0.48);
      ctx.lineTo(0, -o.h);
      ctx.lineTo(o.w * 0.2, -o.h * 0.52);
      ctx.lineTo(o.w * 0.44, -o.h * 0.78);
      ctx.lineTo(o.w * 0.5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Glowing cursed berries
      ctx.fillStyle = '#ff5d7a';
      ctx.beginPath();
      ctx.arc(-10, -16, 3.5, 0, Math.PI * 2);
      ctx.arc(9, -22, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (o.type === 'crate') {
      ctx.save();
      ctx.translate(o.x, o.y);
      ctx.fillStyle = '#5a3d28';
      ctx.strokeStyle = '#2e1d11';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-o.w / 2, -o.h, o.w, o.h, 6);
      ctx.fill();
      ctx.stroke();
      // Diagonal brace
      ctx.beginPath();
      ctx.moveTo(-o.w / 2 + 5, -o.h + 5);
      ctx.lineTo(o.w / 2 - 5, -5);
      ctx.stroke();
      // Rune emblem
      ctx.fillStyle = '#45b6ff';
      ctx.beginPath();
      ctx.arc(0, -o.h / 2, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (o.type === 'bat') {
      ctx.save();
      ctx.translate(o.x, o.y + Math.sin(time * 9 + o.phase) * 7);
      const wing = Math.sin(time * 18 + o.phase) * 14;
      ctx.fillStyle = '#1f1635';
      // Left wing
      ctx.beginPath();
      ctx.moveTo(-4, -2);
      ctx.quadraticCurveTo(-22, -20 + wing, -34, -4 + wing * 0.6);
      ctx.quadraticCurveTo(-18, 8, -4, 6);
      ctx.fill();
      // Right wing
      ctx.beginPath();
      ctx.moveTo(4, -2);
      ctx.quadraticCurveTo(22, -20 + wing, 34, -4 + wing * 0.6);
      ctx.quadraticCurveTo(18, 8, 4, 6);
      ctx.fill();
      // Body
      ctx.fillStyle = '#2c1f4a';
      ctx.beginPath();
      ctx.ellipse(0, 0, 12, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      // Glowing eyes
      ctx.fillStyle = '#ff6b8b';
      ctx.beginPath();
      ctx.arc(-4, -2, 2.3, 0, Math.PI * 2);
      ctx.arc(4, -2, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPotion(p) {
    const bobY = p.y + Math.sin(time * 4.5 + p.phase) * 6;
    ctx.save();
    ctx.translate(p.x, bobY);

    // Glow halo
    const gl = ctx.createRadialGradient(0, 2, 3, 0, 2, p.r * 2.1);
    gl.addColorStop(0, p.type.glow);
    gl.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.arc(0, 2, p.r * 2.1, 0, Math.PI * 2);
    ctx.fill();

    // Cork
    ctx.fillStyle = '#c49058';
    ctx.fillRect(-4, -p.r - 4, 8, 6);
    // Neck
    ctx.fillStyle = 'rgba(235, 248, 255, 0.78)';
    ctx.fillRect(-5, -p.r + 1, 10, 6);
    // Round glass flask
    ctx.fillStyle = p.type.color;
    ctx.beginPath();
    ctx.arc(0, 3, p.r * 0.78, 0, Math.PI * 2);
    ctx.fill();
    // Glass highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.ellipse(-4.5, -1, 3, 5.5, -0.4, 0, Math.PI * 2);
    ctx.fill();
    // Rim
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 3, p.r * 0.78, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawPlayer() {
    // Flicker during invulnerability
    if (player.invuln > 0 && Math.floor(player.invuln * 14) % 2 === 0) {
      return;
    }

    // Flowing scarf behind character
    ctx.save();
    ctx.strokeStyle = '#ff5d7a';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    player.scarfPoints.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(player.x, player.y);

    // Ground shadow
    const heightRatio = Math.max(0.25, 1 - (GROUND_Y - player.y) / 220);
    ctx.fillStyle = `rgba(0, 0, 0, ${0.35 * heightRatio})`;
    ctx.beginPath();
    ctx.ellipse(0, GROUND_Y - player.y + 3, 24 * heightRatio, 6 * heightRatio, 0, 0, Math.PI * 2);
    ctx.fill();

    // Apply squash/stretch and ducking
    const sx = player.squashX * (player.ducking ? 1.18 : 1);
    const sy = player.squashY * (player.ducking ? 0.68 : 1);
    ctx.scale(sx, sy);

    const runBob = player.grounded ? Math.abs(Math.sin(player.runCycle)) * 4 : 0;
    const legSwing = player.grounded ? Math.sin(player.runCycle) * 11 : 7;

    // Legs / boots
    ctx.strokeStyle = '#2d1c1e';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, -18 - runBob);
    ctx.lineTo(-4 - legSwing, -4);
    ctx.moveTo(4, -18 - runBob);
    ctx.lineTo(4 + legSwing, -4);
    ctx.stroke();

    // Potion backpack satchel (with glowing emerald flask peeking out)
    ctx.fillStyle = '#6e4526';
    ctx.strokeStyle = '#3a2210';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-24, -46 - runBob, 18, 24, 5);
    ctx.fill();
    ctx.stroke();
    // Glowing flask in backpack
    ctx.fillStyle = '#39e0a6';
    ctx.beginPath();
    ctx.arc(-16, -48 - runBob, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe39c';
    ctx.fillRect(-19, -56 - runBob, 6, 4);

    // Cloak / tunic body
    ctx.fillStyle = '#2d3f8f';
    ctx.beginPath();
    ctx.moveTo(-12, -46 - runBob);
    ctx.lineTo(13, -46 - runBob);
    ctx.lineTo(16, -15 - runBob);
    ctx.lineTo(-15, -15 - runBob);
    ctx.closePath();
    ctx.fill();

    // Gold belt buckle
    ctx.fillStyle = '#f5c96b';
    ctx.fillRect(-13, -27 - runBob, 26, 4);

    // Head
    ctx.fillStyle = '#f5d2b3';
    ctx.beginPath();
    ctx.arc(2, -55 - runBob, 11.5, 0, Math.PI * 2);
    ctx.fill();
    // Eye
    ctx.fillStyle = '#1b1626';
    ctx.beginPath();
    ctx.arc(7, -56 - runBob, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Pointed Alchemist Hat
    ctx.fillStyle = '#1e2861';
    ctx.beginPath();
    ctx.ellipse(1, -64 - runBob, 21, 5.5, -0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-11, -64 - runBob);
    ctx.lineTo(-4, -92 - runBob);
    ctx.lineTo(12, -64 - runBob);
    ctx.closePath();
    ctx.fill();
    // Hat band
    ctx.fillStyle = '#f5c96b';
    ctx.fillRect(-10, -68 - runBob, 21, 3.5);

    ctx.restore();
  }

  function drawFireflies() {
    for (const f of fireflies) {
      const alpha = 0.4 + 0.6 * Math.sin(time * 4 + f.phase);
      ctx.fillStyle = f.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawParticles() {
    for (const pt of particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawFloatingTexts() {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ft of floatingTexts) {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.font = `700 ${ft.size}px Georgia, serif`;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillText(ft.text, ft.x + 1.5, ft.y + 1.5);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;
  }

  function drawHUD() {
    if (state === STATE.TITLE) return;

    // Top-left potion heart flasks
    for (let i = 0; i < MAX_LIVES; i++) {
      const hx = 28 + i * 32;
      const hy = 28;
      ctx.save();
      ctx.translate(hx, hy);
      ctx.fillStyle = i < lives ? '#ff4f79' : 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.arc(0, 2, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = i < lives ? '#ffd1dd' : 'rgba(255,255,255,0.12)';
      ctx.fillRect(-3.5, -10, 7, 5);
      ctx.strokeStyle = 'rgba(255,240,220,0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 2, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Score & Distance panel
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 22px Georgia, serif';
    ctx.fillStyle = '#ffe39c';
    ctx.fillText(`${Math.floor(score).toLocaleString()}`, 132, 16);

    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = 'rgba(248, 241, 223, 0.8)';
    ctx.fillText(`${Math.floor(distance)}m  •  🧪 ${potionsCollected}`, 132, 42);

    if (combo >= 2) {
      ctx.fillStyle = '#4de0b2';
      ctx.font = '700 14px system-ui, -apple-system, sans-serif';
      ctx.fillText(`COMBO x${combo}`, 132, 60);
    }
  }

  function render() {
    ctx.save();
    if (shakeTime > 0) {
      const s = shakeMag * (shakeTime / 0.28);
      ctx.translate((Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2);
    }

    drawSky();
    drawParallaxForest();
    drawGround();

    for (const post of deliveryPosts) drawDeliveryPost(post);
    for (const p of potions) drawPotion(p);
    for (const o of obstacles) drawObstacle(o);

    drawPlayer();
    drawFireflies();
    drawParticles();
    drawFloatingTexts();
    drawHUD();

    ctx.restore();
  }

  // Main Loop
  let lastTime = 0;
  function loop(now) {
    if (!lastTime) lastTime = now;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  setState(STATE.TITLE);
  requestAnimationFrame(loop);
})();
