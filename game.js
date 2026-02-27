'use strict';
// ============================================================
//  SHEDHEAD (SHITHEAD) CARD GAME
//  Special rules:
//    2  = Reset   — can be played on anything; pile value resets
//    7  = Lower   — next card must be strictly lower than 7
//    8  = Invisible — transparent; effective top ignores 8s
//   10  = Burn    — burns (discards) the pile; play again
//  4-of-a-kind at top of pile also burns it; play again
// ============================================================

// ----- Constants -----
const SUITS       = ['clubs', 'diamonds', 'hearts', 'spades'];
const SUIT_SYM    = { clubs: '♣', diamonds: '♦', hearts: '♥', spades: '♠' };
const RANK_LABEL  = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const RED_SUITS   = new Set(['hearts', 'diamonds']);

const RANK_RESET = 2;
const RANK_SEVEN = 7;
const RANK_INVIS = 8;
const RANK_BURN  = 10;

// ----- Deck helpers -----
let _nextId = 0;
function createDeck() {
  _nextId = 0;
  const deck = [];
  for (const suit of SUITS) {
    for (let rank = 2; rank <= 14; rank++) {
      deck.push({ id: _nextId++, suit, rank });
    }
  }
  return deck;
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function rankStr(rank) {
  return rank <= 10 ? String(rank) : RANK_LABEL[rank];
}

function cardLabel(card) {
  return rankStr(card.rank) + SUIT_SYM[card.suit];
}

// ----- Game State -----
let G = null;

// Config used on the start screen (persists across games)
let startCfg = [
  { name: 'Player 1', isAI: false },
  { name: 'Player 2', isAI: true  },
];

function startNewGame(configs) {
  _nextId = 0;
  const deck = shuffle(createDeck());
  let di = 0;

  const players = configs.map((cfg, i) => {
    const faceDown = deck.slice(di, di + 3); di += 3;
    const hand     = deck.slice(di, di + 6); di += 6;
    return {
      id:       i,
      name:     cfg.name.trim() || `Player ${i + 1}`,
      isAI:     cfg.isAI,
      faceDown,
      faceUp:   [],
      hand,
      finished: false,
    };
  });

  G = {
    players,
    drawPile:    deck.slice(di),
    pile:        [],
    currentIdx:  0,
    sevenActive: false,
    phase:       'setup',   // 'setup' | 'handoff' | 'play' | 'gameover'
    setupIdx:    0,
    selectedIds: new Set(),
    message:     '',
    log:         [],
    winner:      null,
    shithead:    null,
  };

  advanceSetup();
  render();
}

// ----- Setup phase -----
function advanceSetup() {
  // Auto-configure AI players
  while (G.setupIdx < G.players.length && G.players[G.setupIdx].isAI) {
    aiSetupFaceUp(G.players[G.setupIdx]);
    G.setupIdx++;
  }

  if (G.setupIdx >= G.players.length) {
    // All players configured — begin game
    G.phase = G.players[G.currentIdx].isAI ? 'play' : 'handoff';
  }
  // else stay in 'setup' for the current human player
}

function aiSetupFaceUp(player) {
  // Score cards: prefer burn (10), reset (2), invisible (8), then by rank descending
  const sorted = [...player.hand].sort((a, b) => scoreCard(b) - scoreCard(a));
  player.faceUp = sorted.slice(0, 3);
  player.hand   = sorted.slice(3);
}

function scoreCard(card) {
  if (card.rank === RANK_BURN)  return 100;
  if (card.rank === RANK_RESET) return 90;
  if (card.rank === RANK_INVIS) return 60;
  if (card.rank === RANK_SEVEN) return 55;
  return card.rank;
}

function humanConfirmSetup() {
  if (G.selectedIds.size !== 3) {
    G.message = 'Select exactly 3 cards to place face-up';
    render();
    return;
  }
  const player = G.players[G.setupIdx];
  const ids = [...G.selectedIds];
  player.faceUp = [];
  for (const id of ids) {
    const idx = player.hand.findIndex(c => c.id === id);
    if (idx !== -1) player.faceUp.push(player.hand.splice(idx, 1)[0]);
  }
  G.selectedIds = new Set();
  G.message = '';
  G.setupIdx++;
  advanceSetup();
  render();
}

// ----- Core game logic -----

/** Top card of pile ignoring 8s */
function effectiveTop() {
  for (let i = G.pile.length - 1; i >= 0; i--) {
    if (G.pile[i].rank !== RANK_INVIS) return G.pile[i];
  }
  return null;
}

function sevenIsActive() {
  const top = effectiveTop();
  return top !== null && top.rank === RANK_SEVEN;
}

function canPlayCard(card) {
  // Special cards always playable
  if (card.rank === RANK_RESET) return true;
  if (card.rank === RANK_BURN)  return true;
  if (card.rank === RANK_INVIS) return true;

  if (sevenIsActive()) {
    // Must be strictly lower than 7
    return card.rank < RANK_SEVEN;
  }

  const top = effectiveTop();
  if (!top) return true;                  // Empty pile
  if (top.rank === RANK_RESET) return true; // After 2 anything is valid
  return card.rank >= top.rank;
}

function canPlaySet(cards) {
  if (cards.length === 0) return false;
  const r = cards[0].rank;
  if (!cards.every(c => c.rank === r)) return false;
  return canPlayCard(cards[0]);
}

function playerSource(player) {
  if (player.hand.length     > 0) return 'hand';
  if (player.faceUp.length   > 0) return 'faceUp';
  if (player.faceDown.length > 0) return 'faceDown';
  return null;
}

function sourceArray(player) {
  const s = playerSource(player);
  if (s === 'hand')     return player.hand;
  if (s === 'faceUp')   return player.faceUp;
  if (s === 'faceDown') return player.faceDown;
  return [];
}

function hasAnyValidPlay(player) {
  const s = playerSource(player);
  if (!s || s === 'faceDown') return true; // face-down: always attempt
  return sourceArray(player).some(c => canPlayCard(c));
}

// Main play action
function doPlay(cardIds) {
  const player = G.players[G.currentIdx];
  const src    = playerSource(player);
  if (!src) return;

  const arr   = sourceArray(player);
  const cards = cardIds.map(id => arr.find(c => c.id === id)).filter(Boolean);
  if (cards.length === 0) return;

  // Validate for non-blind plays
  if (src !== 'faceDown' && !canPlaySet(cards)) {
    G.message = "You can't play those cards!";
    render();
    return;
  }

  // Remove from source
  for (const card of cards) {
    const idx = arr.findIndex(c => c.id === card.id);
    arr.splice(idx, 1);
  }

  // Add to pile
  G.pile.push(...cards);
  G.selectedIds = new Set();

  // Draw up to 3 from deck when playing from hand
  if (src === 'hand') {
    while (player.hand.length < 3 && G.drawPile.length > 0) {
      player.hand.push(G.drawPile.pop());
    }
  }

  // Blind play fail: card(s) invalid — pick up pile
  if (src === 'faceDown' && !canPlaySet(cards)) {
    G.message = `Blind card ${cards.map(cardLabel).join(', ')} is invalid — picking up the pile!`;
    addLog(`${player.name} flipped ${cards.map(cardLabel).join(', ')} — invalid, picks up!`);
    doPickUp(/* advanceTurn= */ true);
    return;
  }

  addLog(`${player.name} played ${cards.map(cardLabel).join(', ')}`);
  G.message = '';

  // Check burn
  if (checkAndBurn()) {
    addLog('🔥 Pile burned!');
    G.message = `🔥 BURN! ${player.name} cleared the pile — play again!`;
    if (isPlayerDone(player)) {
      finishPlayer(player);
      if (checkGameOver()) return;
      advanceTurn();
    }
    // Same player plays again (unless just finished)
    render();
    return;
  }

  G.sevenActive = sevenIsActive();

  // Player done?
  if (isPlayerDone(player)) {
    finishPlayer(player);
    if (checkGameOver()) return;
    advanceTurn();
    render();
    return;
  }

  advanceTurn();
  render();
}

function checkAndBurn() {
  if (G.pile.length === 0) return false;

  const top = G.pile[G.pile.length - 1];
  if (top.rank === RANK_BURN) {
    G.pile = [];
    G.sevenActive = false;
    return true;
  }

  // Four-of-a-kind at top
  let count = 0;
  const r = top.rank;
  for (let i = G.pile.length - 1; i >= 0; i--) {
    if (G.pile[i].rank === r) count++;
    else break;
  }
  if (count >= 4) {
    G.pile = [];
    G.sevenActive = false;
    return true;
  }

  return false;
}

function doPickUp(advance = true) {
  const player = G.players[G.currentIdx];
  player.hand.push(...G.pile);
  G.pile = [];
  G.sevenActive = false;
  G.selectedIds = new Set();
  addLog(`${player.name} picked up the pile`);
  if (advance) advanceTurn();
  render();
}

function isPlayerDone(player) {
  return player.hand.length === 0 && player.faceUp.length === 0 && player.faceDown.length === 0;
}

function finishPlayer(player) {
  player.finished = true;
  addLog(`${player.name} finished! 🎉`);
  if (!G.winner) G.winner = player;
}

function checkGameOver() {
  const active = G.players.filter(p => !p.finished);
  if (active.length <= 1) {
    G.phase = 'gameover';
    if (active.length === 1) {
      G.shithead = active[0];
      active[0].isShithead = true;
      addLog(`${active[0].name} is the Shithead! 💩`);
    }
    render();
    return true;
  }
  return false;
}

function advanceTurn() {
  const n = G.players.length;
  let next = (G.currentIdx + 1) % n;
  for (let i = 0; i < n; i++) {
    if (!G.players[next].finished) break;
    next = (next + 1) % n;
  }
  G.currentIdx = next;
  G.message = '';
  if (!G.players[next].isAI) {
    G.phase = 'handoff';
  }
}

function addLog(msg) {
  G.log.unshift(msg);
  if (G.log.length > 30) G.log.pop();
}

// ----- AI -----
function runAI() {
  const player = G.players[G.currentIdx];
  if (!player.isAI) return;

  setTimeout(() => {
    if (!G || G.phase !== 'play') return;
    const src = playerSource(player);
    if (!src) return;

    if (src === 'faceDown') {
      const card = player.faceDown[Math.floor(Math.random() * player.faceDown.length)];
      doPlay([card.id]);
      return;
    }

    const arr      = sourceArray(player);
    const playable = arr.filter(c => canPlayCard(c));

    if (playable.length === 0) {
      G.message = `${player.name} has no valid play and picks up the pile`;
      doPickUp(true);
      return;
    }

    const ids = aiChoose(arr, playable);
    doPlay(ids);
  }, 700);
}

function aiChoose(allCards, playable) {
  const byRank = {};
  for (const c of playable) {
    (byRank[c.rank] = byRank[c.rank] || []).push(c);
  }

  // Try to complete a burn (4-of-a-kind)
  if (G.pile.length > 0) {
    const topRank = G.pile[G.pile.length - 1].rank;
    if (byRank[topRank]) {
      let topCount = 0;
      for (let i = G.pile.length - 1; i >= 0 && G.pile[i].rank === topRank; i--) topCount++;
      const all = allCards.filter(c => c.rank === topRank);
      if (topCount + all.length >= 4) return all.map(c => c.id);
    }
  }

  // Use 10 on a big pile
  if (G.pile.length >= 5 && byRank[RANK_BURN]) {
    return allCards.filter(c => c.rank === RANK_BURN).map(c => c.id);
  }

  // Seven active: play highest card < 7
  if (sevenIsActive()) {
    const valid = Object.keys(byRank).map(Number)
      .filter(r => r < RANK_SEVEN && r !== RANK_RESET && r !== RANK_BURN)
      .sort((a, b) => b - a);
    if (valid.length > 0) {
      return allCards.filter(c => c.rank === valid[0]).map(c => c.id);
    }
    // Fall back to playable specials
    for (const sr of [RANK_BURN, RANK_INVIS, RANK_RESET]) {
      if (byRank[sr]) return allCards.filter(c => c.rank === sr).map(c => c.id);
    }
  }

  // Play lowest non-reset card (save 2s for stuck situations)
  const ranks = Object.keys(byRank).map(Number).sort((a, b) => a - b);
  const nonReset = ranks.filter(r => r !== RANK_RESET);
  const target = nonReset.length > 0 ? nonReset[0] : ranks[0];
  // Play all copies of that rank
  return allCards.filter(c => c.rank === target).map(c => c.id);
}

// ----- Selection -----
function toggleSelect(cardId) {
  if (G.phase === 'setup') {
    if (G.selectedIds.has(cardId)) {
      G.selectedIds.delete(cardId);
    } else if (G.selectedIds.size < 3) {
      G.selectedIds.add(cardId);
    }
    render();
    return;
  }

  if (G.phase !== 'play') return;

  const player = G.players[G.currentIdx];
  const src    = playerSource(player);
  const arr    = sourceArray(player);

  if (src === 'faceDown') {
    // Select exactly one face-down card
    G.selectedIds = new Set([cardId]);
    render();
    return;
  }

  if (G.selectedIds.has(cardId)) {
    G.selectedIds.delete(cardId);
  } else {
    // Must be same rank as already-selected
    if (G.selectedIds.size > 0) {
      const existingId = [...G.selectedIds][0];
      const existing   = arr.find(c => c.id === existingId);
      const newCard    = arr.find(c => c.id === cardId);
      if (existing && newCard && existing.rank !== newCard.rank) {
        G.selectedIds = new Set([cardId]);
      } else {
        G.selectedIds.add(cardId);
      }
    } else {
      G.selectedIds.add(cardId);
    }
  }
  render();
}

// ----- Rendering -----
function render() {
  const app = document.getElementById('app');

  if (!G) {
    app.innerHTML = renderStart();
  } else if (G.phase === 'setup') {
    app.innerHTML = renderSetup();
  } else if (G.phase === 'handoff') {
    app.innerHTML = renderHandoff();
  } else if (G.phase === 'play') {
    app.innerHTML = renderPlay();
    if (G.players[G.currentIdx].isAI) runAI();
  } else if (G.phase === 'gameover') {
    app.innerHTML = renderGameOver();
  }

  bindEvents();
}

// Start screen
function renderStart() {
  const rows = startCfg.map((p, i) => `
    <div class="player-config-row">
      <input class="name-input" type="text" value="${esc(p.name)}"
             data-pidx="${i}" placeholder="Player ${i + 1}">
      <label class="ai-toggle">
        <input type="checkbox" ${p.isAI ? 'checked' : ''} data-aidx="${i}">
        <span>AI</span>
      </label>
      ${startCfg.length > 2
        ? `<button class="icon-btn" data-remove="${i}">✕</button>`
        : ''}
    </div>`).join('');

  return `
    <div class="screen start-screen">
      <h1 class="game-title">SHEDHEAD</h1>
      <p class="subtitle">Also known as Shithead</p>

      <div class="rules-box">
        <h3>Special Cards</h3>
        <div class="rules-grid">
          <span class="card-badge special">2</span><span>Reset — play on anything</span>
          <span class="card-badge special">7</span><span>Next card must be lower</span>
          <span class="card-badge special">8</span><span>Invisible — pile unchanged</span>
          <span class="card-badge special">10</span><span>Burns the pile, play again</span>
          <span class="card-badge special">4×</span><span>Four of a kind burns pile</span>
        </div>
      </div>

      <div class="player-setup">
        <h3>Players (2–4)</h3>
        ${rows}
        ${startCfg.length < 4
          ? `<button class="btn-secondary add-player">+ Add Player</button>`
          : ''}
      </div>

      <button class="btn-primary" id="startBtn">Start Game</button>
    </div>`;
}

// Setup screen (human selects 3 face-up cards)
function renderSetup() {
  const player  = G.players[G.setupIdx];
  const selSize = G.selectedIds.size;

  return `
    <div class="screen setup-screen">
      <div class="setup-header">
        <h2>${esc(player.name)}: Choose 3 Face-Up Cards</h2>
        <p>Select 3 cards to place face-up. Your opponents can see these!</p>
        <p class="hint">Tip: Keep 10s, 2s and high cards face-up.</p>
      </div>

      ${G.message ? `<div class="message error">${esc(G.message)}</div>` : ''}

      <div class="selected-count">${selSize} / 3 selected</div>

      <div class="card-row setup-cards">
        ${player.hand.map(c => cardHtml(c, G.selectedIds.has(c.id), true)).join('')}
      </div>

      <button class="btn-primary${selSize === 3 ? '' : ' disabled'}" id="confirmSetup">
        Confirm Selection
      </button>
    </div>`;
}

// Handoff screen between turns
function renderHandoff() {
  const player = G.players[G.currentIdx];
  return `
    <div class="screen handoff-screen">
      <div class="handoff-content">
        <div class="handoff-icon">🃏</div>
        <h2>Pass the phone to</h2>
        <h1 class="player-name-large">${esc(player.name)}</h1>
        <p>Don't show other players!</p>
        <button class="btn-primary" id="readyBtn">I'm Ready</button>
      </div>
    </div>`;
}

// Main play screen
function renderPlay() {
  const player  = G.players[G.currentIdx];
  const src     = playerSource(player);
  const sevenOn = sevenIsActive();

  // Other players
  const othersHtml = G.players
    .filter((_, i) => i !== G.currentIdx)
    .map(p => `
      <div class="other-player${p.finished ? ' finished' : ''}">
        <span class="other-name">${esc(p.name)}</span>
        <span class="other-cards">
          ${p.faceDown.length ? `<span class="card-count">↓${p.faceDown.length}</span>` : ''}
          ${p.faceUp.length   ? `<span class="card-count">↑${p.faceUp.length}</span>`   : ''}
          ${p.hand.length     ? `<span class="card-count">✋${p.hand.length}</span>`    : ''}
          ${p.finished        ? `<span class="badge done">Done</span>`                  : ''}
        </span>
      </div>`).join('');

  // Pile (show top 3 cards)
  const pileDisplay = G.pile.slice(-3).reverse();
  const pileHtml = pileDisplay.length
    ? pileDisplay.map(c => cardHtml(c, false, false)).join('')
    : `<div class="empty-pile">Empty pile — anything goes</div>`;

  // Current player's cards
  const fdActive  = src === 'faceDown';
  const fuActive  = src === 'faceUp';
  const hndActive = src === 'hand';

  const fdHtml = player.faceDown.map(c =>
    faceDownHtml(c, G.selectedIds.has(c.id), !fdActive)).join('');

  const fuHtml = player.faceUp.map(c => {
    const dimmed   = fuActive && !canPlayCard(c);
    const selClass = fuActive;
    return cardHtml(c, G.selectedIds.has(c.id), selClass, dimmed);
  }).join('');

  const handHtml = player.hand.map(c => {
    const dimmed   = hndActive && !canPlayCard(c);
    const selClass = hndActive;
    return cardHtml(c, G.selectedIds.has(c.id), selClass, dimmed);
  }).join('');

  // Buttons
  const hasSel    = G.selectedIds.size > 0;
  const selCards  = [...G.selectedIds].map(id => sourceArray(player).find(c => c.id === id)).filter(Boolean);
  const validSel  = canPlaySet(selCards);
  const canPickup = G.pile.length > 0 && src !== 'faceDown';
  const noValid   = !hasAnyValidPlay(player) && src !== 'faceDown';

  const playLabel = src === 'faceDown'
    ? (hasSel ? 'Flip Card!' : 'Tap a face-down card')
    : (validSel ? `Play ${G.selectedIds.size > 1 ? '(' + G.selectedIds.size + ')' : ''}` : 'Select cards to play');

  const playDisabled = src === 'faceDown' ? !hasSel : !validSel;

  const msgClass = G.message.includes('BURN') ? 'burn'
                 : G.message.includes('invalid') || G.message.includes("can't") ? 'error'
                 : 'info';

  return `
    <div class="screen play-screen">
      <div class="game-header">
        <span class="turn-info">${esc(player.name)}'s Turn</span>
        <span class="deck-info">${G.drawPile.length ? `Deck: ${G.drawPile.length}` : 'Deck empty'}</span>
      </div>

      ${G.message ? `<div class="message ${msgClass}">${esc(G.message)}</div>` : ''}

      <div class="other-players">${othersHtml}</div>

      ${sevenOn ? `<div class="seven-banner">⚠ Seven played — next card must be LOWER than 7</div>` : ''}

      <div class="pile-area">
        <div class="pile-label">Pile (${G.pile.length} cards)</div>
        <div class="pile-cards">${pileHtml}</div>
      </div>

      <div class="player-area">
        <div class="player-label">Your Cards</div>

        ${player.faceDown.length ? `
          <div class="zone-label">Face Down${fdActive ? ' ← play from here' : ''}</div>
          <div class="card-row face-down-row">${fdHtml}</div>` : ''}

        ${player.faceUp.length ? `
          <div class="zone-label">Face Up${fuActive ? ' ← play from here' : ''}</div>
          <div class="card-row">${fuHtml}</div>` : ''}

        ${player.hand.length ? `
          <div class="zone-label">Hand${hndActive ? ' ← play from here' : ''}</div>
          <div class="card-row hand-row">${handHtml}</div>` : ''}
      </div>

      <div class="action-buttons">
        ${canPickup
          ? `<button class="btn-secondary${noValid ? '' : ''}" id="pickupBtn">
               Pick Up${noValid ? ' (no valid play)' : ''} (${G.pile.length})
             </button>`
          : ''}
        <button class="btn-primary${playDisabled ? ' disabled' : ''}" id="playBtn">
          ${playLabel}
        </button>
      </div>
    </div>`;
}

// Game over screen
function renderGameOver() {
  const sorted = [...G.players].sort((a, b) => {
    if (a.isShithead) return 1;
    if (b.isShithead) return -1;
    if (a === G.winner) return -1;
    if (b === G.winner) return 1;
    // Both finished: earlier finisher wins
    return 0;
  });

  const rankHtml = sorted.map((p, i) => `
    <div class="ranking-row${p.isShithead ? ' shithead-row' : i === 0 ? ' winner-row' : ''}">
      <span class="rank-num">${i + 1}</span>
      <span class="rank-name">${esc(p.name)}</span>
      <span class="rank-label">${p.isShithead ? '💩 SHITHEAD' : i === 0 ? '🏆 Winner' : '✓ Finished'}</span>
    </div>`).join('');

  return `
    <div class="screen gameover-screen">
      <h1>${G.winner ? `🏆 ${esc(G.winner.name)} Wins!` : 'Game Over'}</h1>
      ${G.shithead ? `<h2 class="shithead-title">💩 ${esc(G.shithead.name)} is the SHITHEAD</h2>` : ''}

      <div class="rankings">${rankHtml}</div>

      <div class="log-box">
        <h3>Game Log</h3>
        <div class="log-entries">
          ${G.log.map(l => `<div class="log-entry">${esc(l)}</div>`).join('')}
        </div>
      </div>

      <button class="btn-primary" id="newGameBtn">Play Again</button>
    </div>`;
}

// ----- Card HTML helpers -----
function cardHtml(card, selected, selectable, dimmed) {
  const isRed   = RED_SUITS.has(card.suit);
  const special = [RANK_RESET, RANK_SEVEN, RANK_INVIS, RANK_BURN].includes(card.rank);
  const cls = [
    'card',
    isRed ? 'red' : 'black',
    selected   ? 'selected'   : '',
    special    ? 'special'    : '',
    dimmed     ? 'dimmed'     : '',
    selectable ? 'selectable' : '',
  ].filter(Boolean).join(' ');

  const rk   = rankStr(card.rank);
  const suit = SUIT_SYM[card.suit];

  return `
    <div class="${cls}" data-cid="${card.id}">
      <div class="card-top">${rk}<small>${suit}</small></div>
      <div class="card-center">${suit}</div>
      <div class="card-bot">${rk}<small>${suit}</small></div>
    </div>`;
}

function faceDownHtml(card, selected, inactive) {
  const cls = [
    'card face-down',
    selected ? 'selected'  : '',
    inactive ? 'inactive'  : 'selectable',
  ].filter(Boolean).join(' ');

  return `
    <div class="${cls}" data-cid="${card.id}">
      <div class="card-back-inner">🂠</div>
    </div>`;
}

// ----- Event binding -----
function bindEvents() {
  // Start screen
  on('startBtn', 'click', handleStart);
  on('confirmSetup', 'click', () => {
    const btn = document.getElementById('confirmSetup');
    if (btn && !btn.classList.contains('disabled')) humanConfirmSetup();
  });
  on('readyBtn', 'click', () => { G.phase = 'play'; render(); });
  on('playBtn', 'click', () => {
    const btn = document.getElementById('playBtn');
    if (btn && !btn.classList.contains('disabled') && G.selectedIds.size > 0) {
      doPlay([...G.selectedIds]);
    }
  });
  on('pickupBtn', 'click', () => {
    G.message = '';
    doPickUp(true);
  });
  on('newGameBtn', 'click', () => { G = null; render(); });

  // Dynamic player config buttons
  const addBtn = document.querySelector('.add-player');
  if (addBtn) addBtn.addEventListener('click', () => {
    if (startCfg.length < 4) {
      startCfg.push({ name: `Player ${startCfg.length + 1}`, isAI: true });
      render();
    }
  });

  document.querySelectorAll('[data-remove]').forEach(btn => {
    btn.addEventListener('click', e => {
      const i = parseInt(e.currentTarget.dataset.remove);
      startCfg.splice(i, 1);
      render();
    });
  });

  document.querySelectorAll('.name-input').forEach(inp => {
    inp.addEventListener('input', e => {
      const i = parseInt(e.target.dataset.pidx);
      startCfg[i].name = e.target.value;
    });
  });

  document.querySelectorAll('input[data-aidx]').forEach(cb => {
    cb.addEventListener('change', e => {
      const i = parseInt(e.target.dataset.aidx);
      startCfg[i].isAI = e.target.checked;
    });
  });

  // Card clicks (selectable cards have class 'selectable')
  document.querySelectorAll('.selectable').forEach(el => {
    el.addEventListener('click', e => {
      const id = parseInt(e.currentTarget.dataset.cid);
      toggleSelect(id);
    });
  });
}

function on(id, event, handler) {
  const el = document.getElementById(id);
  if (el) el.addEventListener(event, handler);
}

function handleStart() {
  const configs = startCfg.map(p => ({
    name: p.name.trim() || 'Player',
    isAI: p.isAI,
  }));
  if (configs.length < 2) return;
  startNewGame(configs);
}

// ----- Utility -----
function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ----- Boot -----
render();
