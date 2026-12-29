/* Крестики-нолики «Ёлка против Снеговика» — вся логика локальная, без сети. */
(function () {
  "use strict";

  const HUMAN = "X"; // 🎄 человек
  const AI = "O";    // ❄️ компьютер
  const MARKS = { X: "🎄", O: "❄️" };
  const LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6]
  ];
  const SCORE_KEY = "ny_ttt_score_v1";

  const $ = (id) => document.getElementById(id);
  const statusEl = $("status");
  const cells = Array.from(document.querySelectorAll(".cell"));
  const levelBtns = Array.from(document.querySelectorAll(".level-btn"));
  const scoreEls = { wins: $("scoreWins"), draws: $("scoreDraws"), losses: $("scoreLosses") };

  const state = {
    board: Array(9).fill(null),
    turn: HUMAN,
    over: false,
    busy: false,
    level: "hard",
    score: { wins: 0, draws: 0, losses: 0 }
  };

  /* ================= Счёт ================= */
  function loadScore() {
    try {
      const raw = localStorage.getItem(SCORE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        state.score = {
          wins: Number(p.wins) || 0,
          draws: Number(p.draws) || 0,
          losses: Number(p.losses) || 0
        };
      }
    } catch (e) { /* игнорируем битые данные */ }
  }
  function saveScore() {
    try { localStorage.setItem(SCORE_KEY, JSON.stringify(state.score)); } catch (e) { /* локальное хранилище недоступно */ }
  }
  function renderScore() {
    scoreEls.wins.textContent = state.score.wins;
    scoreEls.draws.textContent = state.score.draws;
    scoreEls.losses.textContent = state.score.losses;
  }

  /* ================= Поле ================= */
  function setStatus(text, kind) {
    statusEl.textContent = text;
    statusEl.classList.remove("win", "lose", "draw");
    if (kind) statusEl.classList.add(kind);
  }

  function renderCell(i) {
    const cell = cells[i];
    const v = state.board[i];
    if (!v) {
      cell.textContent = "";
      cell.classList.remove("filled", "pop", "win", "lose");
      cell.disabled = state.over || state.busy || state.turn !== HUMAN;
      return;
    }
    const wasEmpty = !cell.classList.contains("filled");
    cell.textContent = MARKS[v];
    cell.classList.add("filled");
    if (wasEmpty) cell.classList.add("pop");
    cell.disabled = true;
  }

  function renderBoard() {
    for (let i = 0; i < 9; i++) renderCell(i);
  }

  function lockBoard() {
    cells.forEach((c) => { c.disabled = true; });
  }

  function getWinner(board) {
    for (const line of LINES) {
      const [a, b, c] = line;
      if (board[a] && board[a] === board[b] && board[a] === board[c]) {
        return { winner: board[a], line };
      }
    }
    return null;
  }

  /* ================= ИИ ================= */
  function minimax(board, turn) {
    const w = getWinner(board);
    if (w) return w.winner === AI ? 1 : -1;
    if (board.every(Boolean)) return 0;

    if (turn === AI) {
      let best = -Infinity;
      for (let i = 0; i < 9; i++) {
        if (board[i]) continue;
        board[i] = AI;
        best = Math.max(best, minimax(board, HUMAN));
        board[i] = null;
      }
      return best;
    } else {
      let best = Infinity;
      for (let i = 0; i < 9; i++) {
        if (board[i]) continue;
        board[i] = HUMAN;
        best = Math.min(best, minimax(board, AI));
        board[i] = null;
      }
      return best;
    }
  }

  function bestMoves(board) {
    let best = -Infinity;
    const moves = [];
    for (let i = 0; i < 9; i++) {
      if (board[i]) continue;
      board[i] = AI;
      const score = minimax(board, HUMAN);
      board[i] = null;
      if (score > best) { best = score; moves.length = 0; moves.push(i); }
      else if (score === best) moves.push(i);
    }
    return moves;
  }

  function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function chooseAiMove() {
    const empties = [];
    for (let i = 0; i < 9; i++) if (!state.board[i]) empties.push(i);
    const optimal = bestMoves(state.board.slice());

    if (state.level === "hard") return pickRandom(optimal);

    const r = Math.random();
    if (state.level === "medium") return r < 0.65 ? pickRandom(optimal) : pickRandom(empties);
    // easy
    return r < 0.2 ? pickRandom(optimal) : pickRandom(empties);
  }

  /* ================= Ход и конец игры ================= */
  function placeMark(i, player) {
    state.board[i] = player;
    renderCell(i);
  }

  function finishGame(result) {
    state.over = true;
    state.busy = false;
    lockBoard();

    if (result === "win") {
      state.score.wins++;
      saveScore(); renderScore();
      const w = getWinner(state.board);
      if (w) w.line.forEach((idx) => cells[idx].classList.add("win"));
      setStatus("🎉 Победа! Ёлка переиграла Снеговика!", "win");
      confettiBurst();
      return;
    }
    if (result === "lose") {
      state.score.losses++;
      saveScore(); renderScore();
      const w = getWinner(state.board);
      if (w) w.line.forEach((idx) => cells[idx].classList.add("lose"));
      setStatus("❄️ Снеговик оказался хитрее. Реванш?", "lose");
      return;
    }
    state.score.draws++;
    saveScore(); renderScore();
    setStatus("🤝 Ничья — дружба победила!", "draw");
  }

  function afterMove() {
    const w = getWinner(state.board);
    if (w) { finishGame(w.winner === HUMAN ? "win" : "lose"); return true; }
    if (state.board.every(Boolean)) { finishGame("draw"); return true; }
    return false;
  }

  function humanMove(i) {
    if (state.over || state.busy || state.turn !== HUMAN || state.board[i]) return;
    placeMark(i, HUMAN);
    state.turn = AI;
    renderBoard();
    if (afterMove()) return;

    state.busy = true;
    setStatus("Снеговик думает… ❄️");
    cells.forEach((c) => { c.disabled = true; });

    const delay = 380 + Math.random() * 420;
    setTimeout(() => {
      const move = chooseAiMove();
      state.busy = false;
      state.turn = HUMAN;
      placeMark(move, AI);
      state.turn = HUMAN;
      if (afterMove()) return;
      setStatus("Твой ход — ставь ёлочку 🎄");
      renderBoard();
    }, delay);
  }

  /* ================= Новая игра / уровни ================= */
  function newGame() {
    state.board = Array(9).fill(null);
    state.turn = HUMAN;
    state.over = false;
    state.busy = false;
    cells.forEach((c) => {
      c.textContent = "";
      c.className = "cell";
      c.disabled = false;
    });
    setStatus("Твой ход — ставь ёлочку 🎄");
    renderBoard();
  }

  cells.forEach((cell) => {
    cell.addEventListener("click", () => humanMove(Number(cell.dataset.i)));
  });

  $("newGameBtn").addEventListener("click", newGame);
  $("resetScoreBtn").addEventListener("click", () => {
    state.score = { wins: 0, draws: 0, losses: 0 };
    saveScore(); renderScore();
    setStatus("Счёт обнулён. Начинаем всё сначала! 🎄");
  });

  levelBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.level = btn.dataset.level;
      levelBtns.forEach((b) => b.classList.toggle("active", b === btn));
      newGame();
      const names = { hard: "Сложно", medium: "Средне", easy: "Легко" };
      setStatus("Уровень «" + names[state.level] + "». Твой ход — ставь ёлочку 🎄");
    });
  });

  /* ================= Снег ================= */
  (function snow() {
    const c = document.getElementById("snow"), ctx = c.getContext("2d");
    let flakes = [], w, h;
    function resize() {
      w = c.width = innerWidth; h = c.height = innerHeight;
      flakes = Array.from({ length: Math.min(90, Math.floor(w / 14)) }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        r: 1 + Math.random() * 2.6, s: 0.35 + Math.random() * 0.9, d: Math.random() * Math.PI * 2
      }));
    }
    addEventListener("resize", resize); resize();
    (function loop() {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "rgba(230,240,255,.7)";
      flakes.forEach((f) => {
        f.y += f.s; f.d += 0.012; f.x += Math.sin(f.d) * 0.4;
        if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      });
      requestAnimationFrame(loop);
    })();
  })();

  /* ================= Конфетти ================= */
  function confettiBurst() {
    const c = document.getElementById("confetti"), ctx = c.getContext("2d");
    c.width = innerWidth; c.height = innerHeight;
    const colors = ["#ffd166", "#ff5d73", "#7bf1a8", "#bfe3ff", "#f4a938"];
    const parts = Array.from({ length: 130 }, () => ({
      x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.4,
      w: 6 + Math.random() * 7, h: 8 + Math.random() * 10,
      vx: (Math.random() - 0.5) * 2.2, vy: 2 + Math.random() * 3.4,
      rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.22,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));
    let frames = 0;
    (function loop() {
      ctx.clearRect(0, 0, c.width, c.height);
      parts.forEach((p) => {
        p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      frames++;
      if (frames < 260) requestAnimationFrame(loop);
      else ctx.clearRect(0, 0, c.width, c.height);
    })();
  }

  /* ================= Init ================= */
  loadScore();
  renderScore();
  renderBoard();
})();
