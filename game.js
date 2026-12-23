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
  const victoryOverlay = document.getElementById('victoryOverlay');
  const startBtn = document.getElementById('startBtn');
  const resumeBtn = document.getElementById('resumeBtn');
  const restartFromPauseBtn = document.getElementById('restartFromPauseBtn');
  const restartBtn = document.getElementById('restartBtn');
  const restartTopBtn = document.getElementById('restartTopBtn');
  const playAgainBtn = document.getElementById('playAgainBtn');
  const muteBtn = document.getElementById('muteBtn');
  const muteIcon = document.getElementById('muteIcon');
  const pauseBtn = document.getElementById('pauseBtn');
  const pauseIcon = document.getElementById('pauseIcon');
  const finalScoreEl = document.getElementById('finalScore');
  const bestScoreEl = document.getElementById('bestScore');
  const finalPotionsEl = document.getElementById('finalPotions');
  const finalDistanceEl = document.getElementById('finalDistance');
  const victoryScoreEl = document.getElementById('victoryScore');
  const victoryBestEl = document.getElementById('victoryBest');
  const victoryPotionsEl = document.getElementById('victoryPotions');
  const victoryDeliveriesEl = document.getElementById('victoryDeliveries');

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
      },
      victory() {
        ensure();
        const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        fanfare.forEach((n, i) => tone(n, n, 0.34, 'triangle', 0.08, i * 0.085));
      },
      musicNote(step) {
        if (muted || !ac || ac.state !== 'running') return;
        const scale = [261.6, 329.6, 392.0, 493.9, 523.3, 493.9, 392.0, 329.6];
        const freq = scale[step % scale.length];
        tone(freq, freq, 0.38, 'sine', 0.022);
      }
    };
  })();

  // Game State
  const STATE = {
    TITLE: 'title',
    PLAYING: 'playing',
    PAUSED: 'paused',
    GAMEOVER: 'gameover',
    VICTORY: 'victory'
  };

  let musicTimer = 0;
  let musicStep = 0;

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
  let nextDeliveryDist = 120;
  let deliveryStartDist = 0;
  let deliveriesDone = 0;
  let currentLevel = 1;
  let levelTimer = 45;
  const LEVEL_DURATION = 45;

  // Input
  let duckHeld = false;
  let leftHeld = false;
  let rightHeld = false;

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
    tilt: 0,
    coyoteTimer: 0,
    jumpBuffer: 0,
    instability: 0,
    stability: 100,
    carriedPotion: null,
    bubbleTimer: 0,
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

  const treesFar = Array.from({ length: 12 }, (_, i) => ({
    x: i * 105 + Math.random() * 35,
    h: 95 + Math.random() * 65,
    w: 58 + Math.random() * 28,
    palette: i % 3
  }));

  const treesNear = Array.from({ length: 9 }, (_, i) => ({
    x: i * 145 + Math.random() * 40,
    h: 140 + Math.random() * 75,
    w: 76 + Math.random() * 34,
    hasLantern: i % 2 === 0,
    palette: i % 3
  }));

  const crystals = Array.from({ length: 8 }, (_, i) => ({
    x: i * 160 + Math.random() * 55,
    scale: 0.78 + Math.random() * 0.55,
    color: ['#45f0df', '#ff6bd6', '#7b8cff', '#ffcf54'][i % 4]
  }));

  const potionShops = [
    { x: 260, roofColor: '#b8426f', awningA: '#ffcf54', awningB: '#c93c66' },
    { x: 860, roofColor: '#3f76b8', awningA: '#5cf0c7', awningB: '#2d5c94' }
  ];

  const clouds = Array.from({ length: 5 }, (_, i) => ({
    x: i * 240 + Math.random() * 60,
    y: 62 + Math.random() * 90,
    scale: 0.75 + Math.random() * 0.55
  }));

  const groundMushrooms = Array.from({ length: 14 }, (_, i) => ({
    x: i * 92 + Math.random() * 45,
    scale: 0.72 + Math.random() * 0.65,
    hue: ['#ff5d8f', '#4df0c8', '#b77dff', '#ffbe4f'][i % 4]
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
    currentLevel = 1;
    nextDeliveryDist = 120;
    deliveryStartDist = 0;
    deliveriesDone = 0;
    levelTimer = LEVEL_DURATION;
    speed = 260;

    player.x = 165;
    player.y = GROUND_Y;
    player.vx = 0;
    player.vy = 0;
    player.jumpsLeft = 2;
    player.grounded = true;
    player.ducking = false;
    player.invuln = 0;
    player.runCycle = 0;
    player.squashX = 1;
    player.squashY = 1;
    player.tilt = 0;
    player.coyoteTimer = 0;
    player.jumpBuffer = 0;
    player.instability = 0;
    player.stability = 100;
    player.carriedPotion = POTION_TYPES[2]; // Start carrying glowing Emerald potion
    player.bubbleTimer = 0;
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
    leftHeld = false;
    rightHeld = false;
  }

  function setState(next) {
    state = next;
    titleOverlay.classList.toggle('hidden', state !== STATE.TITLE);
    pauseOverlay.classList.toggle('hidden', state !== STATE.PAUSED);
    gameOverOverlay.classList.toggle('hidden', state !== STATE.GAMEOVER);
    victoryOverlay.classList.toggle('hidden', state !== STATE.VICTORY);
    const inRun = state === STATE.PLAYING || state === STATE.PAUSED;
    pauseBtn.classList.toggle('hidden', !inRun);
    restartTopBtn.classList.toggle('hidden', !inRun);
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
    if (currentLevel === 1) {
      // Level 1: beginner-friendly stationary obstacles only
      if (Math.random() < 0.52) {
        obstacles.push({
          type: 'bramble',
          x: W + 30,
          y: GROUND_Y,
          w: 44,
          h: 40
        });
      } else {
        obstacles.push({
          type: 'crate',
          x: W + 30,
          y: GROUND_Y,
          w: 46,
          h: 50
        });
      }
      return;
    }

    const roll = Math.random();
    if (currentLevel >= 2) {
      // Level 2+: moving hazards + classic obstacles
      if (roll < 0.24) {
        obstacles.push({
          type: 'fireball',
          x: W + 40,
          y: GROUND_Y - 76,
          baseY: GROUND_Y - 76,
          w: 36,
          h: 36,
          phase: Math.random() * Math.PI * 2
        });
      } else if (roll < 0.48) {
        obstacles.push({
          type: 'barrier',
          x: W + 40,
          y: GROUND_Y,
          w: 34,
          h: 82,
          phase: Math.random() * Math.PI * 2
        });
      } else if (roll < 0.68) {
        obstacles.push({
          type: 'pendulum',
          x: W + 40,
          y: GROUND_Y - 96,
          w: 38,
          h: 38,
          pivotY: GROUND_Y - 210,
          phase: Math.random() * Math.PI * 2
        });
      } else if (roll < 0.84) {
        obstacles.push({
          type: 'crate',
          x: W + 30,
          y: GROUND_Y,
          w: 46,
          h: 52
        });
      } else {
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
      return;
    }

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
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) {
        if (state === STATE.TITLE || state === STATE.GAMEOVER || state === STATE.VICTORY) {
          startGame();
        } else {
          player.jumpBuffer = 0.14;
          triggerJump();
        }
      }
    } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault();
      if (!e.repeat) {
        player.jumpBuffer = 0.14;
        triggerJump();
      }
    } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
      e.preventDefault();
      duckHeld = true;
    } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      e.preventDefault();
      leftHeld = true;
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      e.preventDefault();
      rightHeld = true;
    } else if (e.code === 'KeyM') {
      Sound.toggleMute();
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      togglePause();
    } else if (e.code === 'Enter' && (state === STATE.TITLE || state === STATE.GAMEOVER)) {
      startGame();
    } else if (e.code === 'KeyR') {
      startGame();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowDown' || e.code === 'KeyS') {
      duckHeld = false;
    } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      leftHeld = false;
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      rightHeld = false;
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
  restartTopBtn.addEventListener('click', startGame);
  playAgainBtn.addEventListener('click', startGame);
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

    // Gentle background fantasy music arpeggio
    musicTimer -= dt;
    if (musicTimer <= 0) {
      musicTimer = 0.42;
      Sound.musicNote(musicStep++);
    }

    // Difficulty ramp (Level 1 stays gentle for beginners)
    if (currentLevel === 1) {
      speed = 260;
    } else {
      speed = Math.min(690, 340 + (distance - 120) * 0.24);
    }

    // Countdown timer per level
    levelTimer -= dt;
    if (levelTimer <= 0) {
      levelTimer = 0;
      addFloatingText(player.x, player.y - 102, "TIME'S UP!", '#ff5d7a', 26);
      endGame();
      return;
    }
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
    for (const c of clouds) {
      c.x -= dx * 0.08;
      if (c.x < -140) c.x = W + 120 + Math.random() * 80;
    }
    for (const t of treesFar) {
      t.x -= dx * 0.22;
      if (t.x + t.w < -60) t.x = W + 60 + Math.random() * 60;
    }
    for (const s of potionShops) {
      s.x -= dx * 0.38;
      if (s.x < -220) s.x = W + 240 + Math.random() * 140;
    }
    for (const t of treesNear) {
      t.x -= dx * 0.52;
      if (t.x + t.w < -80) t.x = W + 80 + Math.random() * 70;
    }
    for (const cr of crystals) {
      cr.x -= dx * 0.78;
      if (cr.x < -60) cr.x = W + 70 + Math.random() * 110;
    }
    for (const m of groundMushrooms) {
      m.x -= dx;
      if (m.x < -40) m.x = W + 40 + Math.random() * 90;
    }

    // Smooth horizontal movement (Arrow Left/Right or A/D)
    const moveDir = (rightHeld ? 1 : 0) - (leftHeld ? 1 : 0);
    const maxMoveSpeed = 320;
    const accel = moveDir !== 0 ? 2200 : 1800;
    const targetVx = moveDir * maxMoveSpeed;
    if (player.vx < targetVx) {
      player.vx = Math.min(targetVx, player.vx + accel * dt);
    } else if (player.vx > targetVx) {
      player.vx = Math.max(targetVx, player.vx - accel * dt);
    }
    player.x = Math.max(85, Math.min(W - 140, player.x + player.vx * dt));

    // Player vertical physics with coyote time & jump buffer
    player.ducking = duckHeld && player.grounded;
    if (duckHeld && !player.grounded) {
      player.vy += 1750 * dt; // Fast-fall when holding down mid-air
    }

    if (player.grounded) {
      player.coyoteTimer = 0.11;
    } else {
      player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    }

    if (player.jumpBuffer > 0) {
      player.jumpBuffer = Math.max(0, player.jumpBuffer - dt);
      if (player.coyoteTimer > 0 && player.jumpsLeft > 0) {
        player.jumpBuffer = 0;
        player.coyoteTimer = 0;
        triggerJump();
      }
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

    // Ease squash, stretch, and forward/back tilt smoothly
    player.squashX += (1 - player.squashX) * Math.min(1, dt * 14);
    player.squashY += (1 - player.squashY) * Math.min(1, dt * 14);
    const targetTilt = (player.vx / maxMoveSpeed) * 0.14;
    player.tilt += (targetTilt - player.tilt) * Math.min(1, dt * 12);
    player.runCycle += dt * (speed / 28);

    // Ambient bubbles from the unstable potion satchel
    const activeColor = player.carriedPotion ? player.carriedPotion.color : '#39e0a6';
    player.bubbleTimer -= dt;
    if (player.bubbleTimer <= 0) {
      player.bubbleTimer = (player.stability < 35 ? 0.12 : 0.24) + Math.random() * 0.22;
      particles.push({
        x: player.x - 16 + (Math.random() - 0.5) * 6,
        y: player.y - (player.ducking ? 34 : 52),
        vx: -speed * 0.18 + (Math.random() - 0.5) * 28,
        vy: -55 - Math.random() * 45,
        r: 2 + Math.random() * 2.5,
        color: Math.random() > 0.35 ? activeColor : '#ffe39c',
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8
      });
    }

    // Potion stability mechanic: moving too quickly drains stability
    if (player.carriedPotion) {
      const movingFast = Math.abs(player.vx) > 235;
      const drainMult = currentLevel >= 2 ? 1.35 : 1.0;
      if (movingFast) {
        player.stability = Math.max(0, player.stability - 12 * drainMult * dt);
      } else if (speed > 520) {
        player.stability = Math.max(0, player.stability - 3.6 * drainMult * dt);
      } else {
        player.stability = Math.min(100, player.stability + 2.0 * dt);
      }

      if (player.stability <= 0) {
        shatterCarriedPotion('UNSTABLE!');
        if (lives <= 0) {
          endGame();
          return;
        }
      }
    }

    updateScarf(dt, speed);

    // Delivery milestone post every 150m
    if (distance >= nextDeliveryDist) {
      nextDeliveryDist += 150;
      deliveryPosts.push({ x: W + 80, delivered: false });
    }

    for (let i = deliveryPosts.length - 1; i >= 0; i--) {
      const post = deliveryPosts[i];
      post.x -= dx;
      const inZone = Math.abs(post.x - player.x) <= 36;
      if (!post.delivered && inZone) {
        post.delivered = true;
        deliveriesDone++;
        const highStabBonus = player.carriedPotion && player.stability >= 75 ? 100 : 0;
        const stabilityBonus = player.carriedPotion ? Math.round(player.stability) : 0;
        const bonus = (player.carriedPotion ? 150 : 60) + stabilityBonus + highStabBonus;
        score += bonus;
        deliveryStartDist = distance;
        levelTimer = LEVEL_DURATION;
        if (player.carriedPotion) {
          player.stability = 100;
        } else {
          player.carriedPotion = POTION_TYPES[Math.floor(Math.random() * POTION_TYPES.length)];
          player.stability = 100;
        }
        Sound.delivery();
        if (currentLevel === 1) {
          currentLevel = 2;
          addFloatingText(post.x, GROUND_Y - 140, `LEVEL 1 COMPLETE! +${bonus}`, '#4de0b2', 26);
        } else {
          spawnBurst(post.x, GROUND_Y - 95, '#ffe39c', 26, 200);
          spawnBurst(post.x, GROUND_Y - 95, '#4de0b2', 16, 170);
          triggerVictory();
          return;
        }
        spawnBurst(post.x, GROUND_Y - 95, '#ffe39c', 22, 180);
        spawnBurst(post.x, GROUND_Y - 95, '#4de0b2', 12, 150);
      }
      if (post.x < -120) deliveryPosts.splice(i, 1);
    }

    // Spawn obstacles
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnObstacle();
      if (currentLevel === 1) {
        spawnTimer = 2.0 + Math.random() * 0.65;
      } else {
        const minInterval = Math.max(0.76, 1.55 - distance * 0.0009);
        spawnTimer = minInterval + Math.random() * 0.65;
      }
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

    // Update obstacles with solid collision for crates & moving hazard patterns
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const o = obstacles[i];
      o.x -= dx * (o.type === 'bat' || o.type === 'fireball' ? 1.14 : 1);

      if (o.type === 'fireball') {
        o.y = o.baseY + Math.sin(time * 4.2 + o.phase) * 46;
      } else if (o.type === 'barrier') {
        const lift = (Math.sin(time * 2.8 + o.phase) * 0.5 + 0.5) * 68;
        o.y = GROUND_Y - lift;
      } else if (o.type === 'pendulum') {
        o.swingX = Math.sin(time * 3.0 + o.phase) * 34;
      }

      const ox = o.type === 'pendulum' ? o.x + (o.swingX || 0) : o.x;
      const box = {
        x: ox - o.w * 0.42,
        y: o.y - o.h * 0.9,
        w: o.w * 0.84,
        h: o.h * 0.85
      };

      if (rectsOverlap(playerBox, box)) {
        if (o.type === 'crate') {
          // Solid collision: land on top if falling onto it, otherwise push player away
          const prevBottom = player.y - player.vy * dt;
          if (player.vy >= 0 && prevBottom <= box.y + 14) {
            player.y = box.y;
            player.vy = 0;
            player.grounded = true;
            player.jumpsLeft = 2;
          } else {
            player.x = Math.max(85, box.x - 16);
            if (player.invuln <= 0) {
              damageStability(34, 'BUMP!');
              if (lives <= 0) {
                endGame();
                return;
              }
            }
          }
        } else if (player.invuln <= 0) {
          damageStability(40, 'CRASH!');
          if (lives <= 0) {
            endGame();
            return;
          }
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
        player.carriedPotion = p.type;
        player.stability = Math.min(100, player.stability + 22);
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

  function damageStability(amount, label) {
    combo = 0;
    player.invuln = 1.25;
    player.stability = Math.max(0, player.stability - amount);
    shakeTime = 0.24;
    shakeMag = 8;
    Sound.hit();
    spawnBurst(player.x, player.y - 36, '#ff5d7a', 14, 150);
    addFloatingText(player.x, player.y - 84, label, '#ff7d95', 22);
    if (player.stability <= 0) {
      shatterCarriedPotion('SHATTERED!');
    }
  }

  function shatterCarriedPotion(label) {
    const col = player.carriedPotion ? player.carriedPotion.color : '#ff5d7a';
    lives--;
    player.stability = 100;
    player.invuln = 1.35;
    shakeTime = 0.34;
    shakeMag = 11;
    spawnBurst(player.x - 16, player.y - 46, col, 22, 190);
    addFloatingText(player.x, player.y - 102, label, '#ff7d95', 24);
  }

  function triggerVictory() {
    const finalScore = Math.floor(score);
    if (finalScore > bestScore) {
      bestScore = finalScore;
      localStorage.setItem(BEST_KEY, String(bestScore));
    }
    victoryScoreEl.textContent = finalScore.toLocaleString();
    victoryBestEl.textContent = bestScore.toLocaleString();
    victoryPotionsEl.textContent = String(potionsCollected);
    victoryDeliveriesEl.textContent = String(deliveriesDone);
    Sound.victory();
    setState(STATE.VICTORY);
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
    // Colorful golden-hour (Level 1) or mystical twilight crimson-violet arena (Level 2+)
    const grad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    if (currentLevel >= 2) {
      grad.addColorStop(0, '#19143d');
      grad.addColorStop(0.4, '#442068');
      grad.addColorStop(0.75, '#9d3669');
      grad.addColorStop(1, '#f08a6d');
    } else {
      grad.addColorStop(0, '#2a2d7c');
      grad.addColorStop(0.38, '#5f4b9e');
      grad.addColorStop(0.72, '#c86fa0');
      grad.addColorStop(1, '#ffd093');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, GROUND_Y);

    // Subtle rainbow shimmer arc across the sky
    ctx.save();
    ctx.globalAlpha = 0.14;
    const rbColors = ['#ff7eb6', '#ffd166', '#6ef2d6', '#72b5ff'];
    rbColors.forEach((col, i) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(W * 0.56, GROUND_Y + 40, 420 - i * 11, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
    });
    ctx.restore();

    // Twinkling stars in upper sky
    for (const s of stars) {
      if (s.y > 230) continue;
      const twinkle = 0.4 + 0.6 * Math.sin(time * s.speed + s.phase);
      ctx.fillStyle = `rgba(255, 250, 224, ${twinkle.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Glowing Crescent Moon
    const moonX = 810;
    const moonY = 86;
    const moonGlow = ctx.createRadialGradient(moonX, moonY, 18, moonX, moonY, 88);
    moonGlow.addColorStop(0, 'rgba(255, 240, 178, 0.55)');
    moonGlow.addColorStop(1, 'rgba(255, 240, 178, 0)');
    ctx.fillStyle = moonGlow;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 88, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fff5cc';
    ctx.beginPath();
    ctx.arc(moonX, moonY, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3b3789';
    ctx.beginPath();
    ctx.arc(moonX + 10, moonY - 6, 23, 0, Math.PI * 2);
    ctx.fill();

    // Fluffy colorful clouds
    for (const c of clouds) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.scale, c.scale);
      ctx.fillStyle = 'rgba(255, 230, 236, 0.55)';
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.arc(24, -8, 28, 0, Math.PI * 2);
      ctx.arc(54, 0, 22, 0, Math.PI * 2);
      ctx.arc(26, 8, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Colorful Magical Castle on a distant hilltop
    drawMagicalCastle(230, GROUND_Y - 118);
  }

  function drawMagicalCastle(cx, baseY) {
    ctx.save();
    ctx.translate(cx, baseY);

    // Hill beneath castle
    ctx.fillStyle = '#4e3f7e';
    ctx.beginPath();
    ctx.ellipse(0, 32, 130, 56, 0, Math.PI, 0);
    ctx.fill();

    // Soft magical aura behind the central spire
    const aura = ctx.createRadialGradient(0, -82, 10, 0, -82, 120);
    aura.addColorStop(0, 'rgba(255, 226, 138, 0.42)');
    aura.addColorStop(1, 'rgba(255, 130, 200, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, -82, 120, 0, Math.PI * 2);
    ctx.fill();

    // Main stone walls
    ctx.fillStyle = '#e7d9f2';
    ctx.strokeStyle = '#6c5694';
    ctx.lineWidth = 2;
    ctx.fillRect(-52, -46, 104, 62);
    ctx.strokeRect(-52, -46, 104, 62);

    // Left & right towers
    ctx.fillStyle = '#d7c5eb';
    ctx.fillRect(-74, -76, 26, 92);
    ctx.fillRect(48, -76, 26, 92);
    // Central tall tower
    ctx.fillStyle = '#f2e6fc';
    ctx.fillRect(-20, -104, 40, 120);

    // Colorful pointed roofs
    ctx.fillStyle = '#e84c88';
    drawTriangle(-82, -76, -61, -124, -40, -76);
    drawTriangle(40, -76, 61, -124, 82, -76);
    ctx.fillStyle = '#4a8fe7';
    drawTriangle(-28, -104, 0, -162, 28, -104);

    // Roof trim gold bands
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(-78, -78, 34, 4);
    ctx.fillRect(44, -78, 34, 4);
    ctx.fillRect(-24, -106, 48, 5);

    // Fluttering royal banners
    const wave = Math.sin(time * 5) * 4;
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(0, -162);
    ctx.lineTo(22, -156 + wave);
    ctx.lineTo(0, -149);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#4ef0d0';
    ctx.beginPath();
    ctx.moveTo(-61, -124);
    ctx.lineTo(-46, -120 - wave * 0.6);
    ctx.lineTo(-61, -114);
    ctx.closePath();
    ctx.fill();

    // Glowing golden arch gate & windows
    ctx.fillStyle = '#5c3c7a';
    ctx.beginPath();
    ctx.arc(0, 16, 16, Math.PI, 0);
    ctx.fill();

    ctx.fillStyle = '#ffe28a';
    const winPositions = [
      [-61, -60], [61, -60],
      [-8, -86], [8, -86],
      [-32, -26], [32, -26]
    ];
    for (const [wx, wy] of winPositions) {
      ctx.beginPath();
      ctx.roundRect(wx - 4, wy - 7, 8, 12, [4, 4, 0, 0]);
      ctx.fill();
    }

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

  function drawStorybookTree(x, baseY, w, h, palette, hasLantern) {
    const colors = [
      ['#2d9d78', '#42c997', '#7cf2be'], // Emerald forest
      ['#3b7dd8', '#56a8ff', '#9cd1ff'], // Enchanted teal-blue
      ['#b852a2', '#e072c6', '#ffaee5']  // Blossom violet-pink
    ][palette % 3];

    // Curved wooden trunk
    ctx.fillStyle = '#6b4226';
    ctx.fillRect(x - w * 0.13, baseY - h * 0.48, w * 0.26, h * 0.48);

    // Layered colorful rounded canopy
    ctx.fillStyle = colors[0];
    ctx.beginPath();
    ctx.arc(x - w * 0.22, baseY - h * 0.56, w * 0.34, 0, Math.PI * 2);
    ctx.arc(x + w * 0.22, baseY - h * 0.54, w * 0.32, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = colors[1];
    ctx.beginPath();
    ctx.arc(x, baseY - h * 0.72, w * 0.42, 0, Math.PI * 2);
    ctx.fill();

    // Bright highlight crown
    ctx.fillStyle = colors[2];
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.arc(x - w * 0.1, baseY - h * 0.82, w * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Hanging glowing lantern
    if (hasLantern) {
      const lx = x + w * 0.28;
      const ly = baseY - h * 0.42;
      ctx.strokeStyle = '#3a2210';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lx, baseY - h * 0.55);
      ctx.lineTo(lx, ly);
      ctx.stroke();

      const glow = ctx.createRadialGradient(lx, ly + 4, 2, lx, ly + 4, 30);
      glow.addColorStop(0, 'rgba(255, 224, 122, 0.7)');
      glow.addColorStop(1, 'rgba(255, 224, 122, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lx, ly + 4, 30, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffe999';
      ctx.beginPath();
      ctx.roundRect(lx - 4, ly, 8, 10, 3);
      ctx.fill();
    }
  }

  function drawPotionShop(shop) {
    const x = shop.x;
    const baseY = GROUND_Y;
    ctx.save();
    ctx.translate(x, baseY);

    // Cozy cottage body
    ctx.fillStyle = '#f8e6c8';
    ctx.strokeStyle = '#70492e';
    ctx.lineWidth = 2.5;
    ctx.fillRect(-58, -94, 116, 94);
    ctx.strokeRect(-58, -94, 116, 94);

    // Timber frame beams
    ctx.fillStyle = '#7c4d2f';
    ctx.fillRect(-58, -94, 8, 94);
    ctx.fillRect(50, -94, 8, 94);
    ctx.fillRect(-58, -50, 116, 6);

    // Pointed shingled roof
    ctx.fillStyle = shop.roofColor;
    ctx.beginPath();
    ctx.moveTo(-72, -92);
    ctx.lineTo(0, -148);
    ctx.lineTo(72, -92);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#3b2135';
    ctx.stroke();

    // Cute chimney with puff of purple smoke
    ctx.fillStyle = '#7a6f82';
    ctx.fillRect(28, -142, 16, 30);
    ctx.fillStyle = 'rgba(255, 210, 245, 0.55)';
    const puff = Math.sin(time * 2.5 + x * 0.02) * 5;
    ctx.beginPath();
    ctx.arc(36 + puff, -152, 8, 0, Math.PI * 2);
    ctx.arc(46 + puff * 1.3, -162, 10, 0, Math.PI * 2);
    ctx.fill();

    // Striped awning over shop window
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? shop.awningA : shop.awningB;
      ctx.fillRect(-54 + i * 18, -52, 18, 13);
    }

    // Warm lit shop window
    ctx.fillStyle = '#ffe082';
    ctx.fillRect(-44, -38, 42, 26);
    ctx.strokeStyle = '#70492e';
    ctx.lineWidth = 2;
    ctx.strokeRect(-44, -38, 42, 26);
    // Tiny potion silhouettes inside window
    ctx.fillStyle = '#ff4f79';
    ctx.beginPath();
    ctx.arc(-34, -18, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#45e6c2';
    ctx.beginPath();
    ctx.arc(-22, -18, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5c9eff';
    ctx.beginPath();
    ctx.arc(-11, -18, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Arched wooden door
    ctx.fillStyle = '#6e4226';
    ctx.beginPath();
    ctx.roundRect(12, -46, 28, 46, [14, 14, 0, 0]);
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(33, -22, 3, 0, Math.PI * 2);
    ctx.fill();

    // Hanging potion sign bracket
    ctx.fillStyle = '#3b2416';
    ctx.fillRect(58, -76, 20, 4);
    ctx.fillStyle = '#4de0b2';
    ctx.beginPath();
    ctx.arc(70, -64, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff5cc';
    ctx.fillRect(67, -74, 6, 4);

    ctx.restore();
  }

  function drawGlowingCrystal(cr) {
    const s = cr.scale;
    ctx.save();
    ctx.translate(cr.x, GROUND_Y);

    // Radiant glow
    const gl = ctx.createRadialGradient(0, -18 * s, 3, 0, -18 * s, 44 * s);
    gl.addColorStop(0, cr.color + '88');
    gl.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.arc(0, -18 * s, 44 * s, 0, Math.PI * 2);
    ctx.fill();

    // Faceted crystal cluster
    const drawShard = (ox, h, w, tilt) => {
      ctx.save();
      ctx.translate(ox, 0);
      ctx.rotate(tilt);
      ctx.fillStyle = cr.color;
      ctx.beginPath();
      ctx.moveTo(-w / 2, 0);
      ctx.lineTo(-w * 0.35, -h * 0.72);
      ctx.lineTo(0, -h);
      ctx.lineTo(w * 0.35, -h * 0.72);
      ctx.lineTo(w / 2, 0);
      ctx.closePath();
      ctx.fill();

      // Bright facet highlight
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.moveTo(0, -h);
      ctx.lineTo(w * 0.35, -h * 0.72);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    drawShard(-10 * s, 26 * s, 11 * s, -0.25);
    drawShard(10 * s, 22 * s, 10 * s, 0.28);
    drawShard(0, 38 * s, 14 * s, 0.02);
    ctx.restore();
  }

  function drawParallaxForest() {
    // Distant colorful rolling hills
    ctx.fillStyle = '#5a4d94';
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    for (let x = 0; x <= W; x += 60) {
      const y = GROUND_Y - 82 - Math.sin(x * 0.009 + 0.8) * 32 - Math.cos(x * 0.02) * 14;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, GROUND_Y);
    ctx.closePath();
    ctx.fill();

    // Closer lush teal-green hill
    ctx.fillStyle = '#2d6e66';
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    for (let x = 0; x <= W; x += 50) {
      const y = GROUND_Y - 38 - Math.sin(x * 0.012 + 2.4) * 18;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, GROUND_Y);
    ctx.closePath();
    ctx.fill();

    // Far storybook trees
    for (const t of treesFar) {
      drawStorybookTree(t.x, GROUND_Y - 12, t.w, t.h, t.palette, false);
    }

    // Cozy Potion Shops scrolling in midground
    for (const s of potionShops) {
      drawPotionShop(s);
    }

    // Near colorful trees with glowing lanterns
    for (const t of treesNear) {
      drawStorybookTree(t.x, GROUND_Y, t.w, t.h, t.palette, t.hasLantern);
    }

    // Glowing crystal clusters along the forest edge
    for (const cr of crystals) {
      drawGlowingCrystal(cr);
    }
  }

  function drawGround() {
    // Lush colorful mossy grass border
    ctx.fillStyle = '#38b87c';
    ctx.fillRect(0, GROUND_Y - 2, W, 14);
    ctx.fillStyle = '#227a57';
    ctx.fillRect(0, GROUND_Y + 8, W, 6);

    // Warm storybook cobblestone stone pathway
    const g = ctx.createLinearGradient(0, GROUND_Y + 12, 0, H);
    g.addColorStop(0, '#8e7fa3');
    g.addColorStop(0.55, '#64587d');
    g.addColorStop(1, '#3d3452');
    ctx.fillStyle = g;
    ctx.fillRect(0, GROUND_Y + 12, W, H - GROUND_Y - 12);

    // Scrolling detailed stepping stones
    const offset = (distance * 22.2) % 72;
    for (let x = -offset; x < W + 72; x += 72) {
      // Upper stone row
      ctx.fillStyle = '#b4a5c7';
      ctx.beginPath();
      ctx.roundRect(x + 6, GROUND_Y + 19, 58, 22, 8);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 250, 240, 0.28)';
      ctx.beginPath();
      ctx.roundRect(x + 12, GROUND_Y + 22, 42, 6, 4);
      ctx.fill();

      // Lower offset stone row
      ctx.fillStyle = '#9c8cb3';
      ctx.beginPath();
      ctx.roundRect(x + 36, GROUND_Y + 47, 60, 24, 9);
      ctx.fill();
    }

    // Colorful fantasy mushrooms & tiny wildflowers along the path edge
    for (const m of groundMushrooms) {
      const s = m.scale;
      ctx.fillStyle = '#f5e6cf';
      ctx.fillRect(m.x - 3 * s, GROUND_Y - 9 * s, 6 * s, 10 * s);
      ctx.fillStyle = m.hue;
      ctx.beginPath();
      ctx.arc(m.x, GROUND_Y - 9 * s, 9.5 * s, Math.PI, 0);
      ctx.fill();
      // Cute white mushroom spots
      ctx.fillStyle = '#fff9ee';
      ctx.beginPath();
      ctx.arc(m.x - 3.5 * s, GROUND_Y - 13 * s, 1.8 * s, 0, Math.PI * 2);
      ctx.arc(m.x + 3 * s, GROUND_Y - 11.5 * s, 1.5 * s, 0, Math.PI * 2);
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
    } else if (o.type === 'fireball') {
      ctx.save();
      ctx.translate(o.x, o.y - o.h * 0.45);
      const gl = ctx.createRadialGradient(0, 0, 4, 0, 0, 32);
      gl.addColorStop(0, 'rgba(255, 196, 77, 0.8)');
      gl.addColorStop(0.55, 'rgba(255, 92, 48, 0.45)');
      gl.addColorStop(1, 'rgba(255, 92, 48, 0)');
      ctx.fillStyle = gl;
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ff5733';
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe066';
      ctx.beginPath();
      ctx.arc(-2, -2, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (o.type === 'barrier') {
      ctx.save();
      ctx.translate(o.x, o.y);
      const g = ctx.createLinearGradient(-o.w / 2, -o.h, o.w / 2, 0);
      g.addColorStop(0, '#7b4dff');
      g.addColorStop(1, '#e84cff');
      ctx.fillStyle = g;
      ctx.strokeStyle = '#ffd1ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-o.w / 2, -o.h, o.w, o.h, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillRect(-3, -o.h + 12, 6, o.h - 24);
      ctx.restore();
    } else if (o.type === 'pendulum') {
      const bobX = o.x + (o.swingX || 0);
      const bobY = o.y - o.h * 0.45;
      ctx.save();
      ctx.strokeStyle = '#d4c3e8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(o.x, o.pivotY);
      ctx.lineTo(bobX, bobY);
      ctx.stroke();

      ctx.fillStyle = '#3b2459';
      ctx.strokeStyle = '#ff8a5c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(bobX, bobY, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffcf54';
      ctx.beginPath();
      ctx.arc(bobX, bobY, 7, 0, Math.PI * 2);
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

    // Potion Stability Bar in HUD
    const barX = 28;
    const barY = 56;
    const barW = 110;
    const barH = 10;
    const pct = Math.max(0, Math.min(1, player.stability / 100));
    const stabColor = pct > 0.55 ? '#4de0b2' : pct > 0.25 ? '#ffd166' : '#ff4f79';

    ctx.fillStyle = 'rgba(14, 18, 38, 0.72)';
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 5);
    ctx.fill();

    ctx.fillStyle = stabColor;
    ctx.beginPath();
    ctx.roundRect(barX + 1.5, barY + 1.5, Math.max(0, (barW - 3) * pct), barH - 3, 4);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 240, 220, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 5);
    ctx.stroke();

    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = 'rgba(248, 241, 223, 0.85)';
    ctx.fillText('STABILITY', barX, barY + 13);

    // Level & Remaining Time badge
    ctx.textAlign = 'right';
    ctx.font = '700 14px Georgia, serif';
    ctx.fillStyle = '#ffe39c';
    ctx.fillText(`Level ${currentLevel}`, W - 102, 18);

    const timeLeft = Math.ceil(levelTimer);
    ctx.font = '700 15px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = timeLeft <= 10 ? '#ff5d7a' : '#f8f1df';
    ctx.fillText(`⏱ ${timeLeft}s`, W - 102, 38);

    // Delivery progress bar
    const span = Math.max(1, nextDeliveryDist - deliveryStartDist);
    const prog = Math.max(0, Math.min(1, (distance - deliveryStartDist) / span));
    const pW = 110;
    const pH = 7;
    const pX = W - 102 - pW;
    const pY = 60;
    ctx.fillStyle = 'rgba(14, 18, 38, 0.72)';
    ctx.beginPath();
    ctx.roundRect(pX, pY, pW, pH, 4);
    ctx.fill();
    ctx.fillStyle = '#4de0b2';
    ctx.beginPath();
    ctx.roundRect(pX + 1, pY + 1, Math.max(0, (pW - 2) * prog), pH - 2, 3);
    ctx.fill();
    ctx.font = '600 10px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = 'rgba(248, 241, 223, 0.8)';
    ctx.fillText(`DELIVERY (${deliveriesDone})`, W - 102, pY + 11);

    // Level 1 Tutorial Card
    if (currentLevel === 1 && state === STATE.PLAYING) {
      const boxW = 390;
      const boxH = 54;
      const boxX = (W - boxW) / 2;
      const boxY = 14;
      ctx.fillStyle = 'rgba(15, 19, 42, 0.72)';
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(245, 201, 107, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.font = '700 12px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#ffe39c';
      ctx.fillText('LEVEL 1: TUTORIAL DELIVERY', W / 2, boxY + 10);
      ctx.font = '500 11.5px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = 'rgba(248, 241, 223, 0.92)';
      ctx.fillText('Move carefully • Avoid obstacles • Keep stability high • Reach the delivery point', W / 2, boxY + 30);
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
