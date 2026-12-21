// JERK game engine: pure game logic with no DOM code.
// Works in the browser (window.JerkEngine) and in Node (module.exports).
(function (root) {
  'use strict';

  const SUITS = ['S', 'H', 'D', 'C'];
  const SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const SUIT_NAME = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
  const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]; // 14 = Ace
  const RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

  const DEFAULT_RULES = {
    mustFollowSuit: true,      // must follow the led suit if able
    dealerRestriction: false,  // dealer may not make total bids equal cards dealt
    noUpCardNoTrump: true,     // if the deck runs out, play the round with no trump
  };

  function rankLabel(r) { return RANK_LABEL[r] || String(r); }
  function cardId(c) { return rankLabel(c.rank) + c.suit; }
  function cardLabel(c) { return rankLabel(c.rank) + SUIT_SYMBOL[c.suit]; }

  function newDeck() {
    const deck = [];
    for (const s of SUITS) for (const r of RANKS) deck.push({ suit: s, rank: r });
    return deck;
  }

  function shuffle(arr, rng) {
    rng = rng || Math.random;
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Most cards each player can be dealt. With noUpCardNoTrump, the deck may be
  // dealt out completely (no trump that round); otherwise keep one card for trump.
  function maxCards(numPlayers, rules) {
    rules = Object.assign({}, DEFAULT_RULES, rules);
    const usable = rules.noUpCardNoTrump ? 52 : 51;
    return Math.floor(usable / numPlayers);
  }

  // 1, 2, ... max, ... 2, 1
  function roundSchedule(numPlayers, rules) {
    const m = maxCards(numPlayers, rules);
    const up = [];
    for (let i = 1; i <= m; i++) up.push(i);
    const down = up.slice(0, -1).reverse();
    return up.concat(down);
  }

  function sortHand(hand, trump) {
    const order = SUITS.slice();
    if (trump) { order.splice(order.indexOf(trump), 1); order.unshift(trump); }
    // alternate colors where possible for readability
    return hand.slice().sort((a, b) =>
      order.indexOf(a.suit) - order.indexOf(b.suit) || b.rank - a.rank);
  }

  function newGame(playerNames, rules, rng) {
    if (playerNames.length < 2) throw new Error('Need at least 2 players');
    rules = Object.assign({}, DEFAULT_RULES, rules);
    const n = playerNames.length;
    return {
      rules,
      players: playerNames.map((name) => ({ name })),
      schedule: roundSchedule(n, rules),
      roundIndex: 0,
      dealer: Math.floor((rng || Math.random)() * n),
      scores: new Array(n).fill(0),
      history: [], // [{cards, trump, upCard, dealer, bids, tricks, points}]
      round: null,
      phase: 'setup', // setup -> bidding -> playing -> roundEnd -> gameOver
    };
  }

  function startRound(game, rng) {
    const n = game.players.length;
    const cards = game.schedule[game.roundIndex];
    const deck = shuffle(newDeck(), rng);
    const hands = Array.from({ length: n }, () => []);
    const first = (game.dealer + 1) % n;
    for (let c = 0; c < cards; c++) {
      for (let k = 0; k < n; k++) hands[(first + k) % n].push(deck.pop());
    }
    const upCard = deck.length > 0 ? deck.pop() : null;
    const trump = upCard ? upCard.suit : null;
    game.round = {
      cards,
      upCard,
      trump,
      hands: hands.map((h) => sortHand(h, trump)),
      bids: new Array(n).fill(null),
      tricks: new Array(n).fill(0),
      turn: first,       // whose turn to bid / play
      leader: first,     // who leads the current trick
      trick: [],         // [{player, card}]
      lastTrick: null,   // {plays, winner}
      bidsPlaced: 0,
    };
    game.phase = 'bidding';
    return game;
  }

  // Bids the current player is allowed to make.
  function legalBids(game) {
    const r = game.round;
    const n = game.players.length;
    const all = [];
    for (let b = 0; b <= r.cards; b++) all.push(b);
    const isDealer = r.turn === game.dealer;
    if (game.rules.dealerRestriction && isDealer && r.bidsPlaced === n - 1) {
      const sum = r.bids.reduce((s, b) => s + (b || 0), 0);
      return all.filter((b) => sum + b !== r.cards);
    }
    return all;
  }

  function placeBid(game, bid) {
    if (game.phase !== 'bidding') throw new Error('Not bidding');
    if (!legalBids(game).includes(bid)) throw new Error('Illegal bid');
    const r = game.round;
    r.bids[r.turn] = bid;
    r.bidsPlaced++;
    r.turn = (r.turn + 1) % game.players.length;
    if (r.bidsPlaced === game.players.length) {
      game.phase = 'playing';
      r.turn = r.leader;
    }
    return game;
  }

  // Cards the current player may play.
  function legalPlays(game) {
    const r = game.round;
    const hand = r.hands[r.turn];
    if (!game.rules.mustFollowSuit || r.trick.length === 0) return hand.slice();
    const led = r.trick[0].card.suit;
    const follow = hand.filter((c) => c.suit === led);
    return follow.length ? follow : hand.slice();
  }

  // Index into plays of the winning play.
  function trickWinner(plays, trump) {
    const led = plays[0].card.suit;
    let best = 0;
    for (let i = 1; i < plays.length; i++) {
      const c = plays[i].card, b = plays[best].card;
      const cTrump = trump && c.suit === trump, bTrump = trump && b.suit === trump;
      if (cTrump && !bTrump) best = i;
      else if (cTrump === bTrump && c.suit === b.suit && c.rank > b.rank) best = i;
      else if (!cTrump && !bTrump && c.suit === led && b.suit !== led) best = i;
    }
    return best;
  }

  function scoreFor(bid, took) { return bid === took ? 10 + bid : 0; }

  // Returns {trickDone, winner, roundDone}
  function playCard(game, card) {
    if (game.phase !== 'playing') throw new Error('Not playing');
    const r = game.round;
    const n = game.players.length;
    const legal = legalPlays(game);
    const idx = legal.findIndex((c) => c.suit === card.suit && c.rank === card.rank);
    if (idx < 0) throw new Error('Illegal play');
    const hand = r.hands[r.turn];
    hand.splice(hand.findIndex((c) => c.suit === card.suit && c.rank === card.rank), 1);
    r.trick.push({ player: r.turn, card });
    const result = { trickDone: false, winner: null, roundDone: false };
    if (r.trick.length < n) {
      r.turn = (r.turn + 1) % n;
      return result;
    }
    const winner = r.trick[trickWinner(r.trick, r.trump)].player;
    r.tricks[winner]++;
    r.lastTrick = { plays: r.trick, winner };
    r.trick = [];
    r.leader = winner;
    r.turn = winner;
    result.trickDone = true;
    result.winner = winner;
    if (r.hands.every((h) => h.length === 0)) {
      endRound(game);
      result.roundDone = true;
    }
    return result;
  }

  function endRound(game) {
    const r = game.round;
    const points = r.bids.map((b, i) => scoreFor(b, r.tricks[i]));
    points.forEach((p, i) => { game.scores[i] += p; });
    game.history.push({
      cards: r.cards, trump: r.trump, upCard: r.upCard, dealer: game.dealer,
      bids: r.bids.slice(), tricks: r.tricks.slice(), points,
    });
    game.phase = game.roundIndex === game.schedule.length - 1 ? 'gameOver' : 'roundEnd';
  }

  function nextRound(game, rng) {
    if (game.phase !== 'roundEnd') throw new Error('Round not over');
    game.roundIndex++;
    game.dealer = (game.dealer + 1) % game.players.length;
    return startRound(game, rng);
  }

  function leaders(game) {
    const top = Math.max(...game.scores);
    return game.scores.map((s, i) => (s === top ? i : -1)).filter((i) => i >= 0);
  }

  // ---------- Bot players ----------
  // A simple card-counting-free strategy: estimate how likely each card is to
  // win a trick, bid the rounded total, then try to take exactly that many.

  // Rough chance that `card` wins a trick, judged from the bot's own hand only.
  function winChance(game, seat, card) {
    const r = game.round;
    const n = game.players.length;
    const hand = r.hands[seat];
    const unseen = 52 - hand.length - (r.upCard ? 1 : 0);
    // Share of the unseen cards that sit in the other players' hands.
    const f = unseen > 0 ? Math.min(1, ((n - 1) * r.cards) / unseen) : 0;
    const held = (s, rank) => hand.some((c) => c.suit === s && c.rank === rank) ||
      (r.upCard && r.upCard.suit === s && r.upCard.rank === rank);
    let higher = 0;
    for (let rank = card.rank + 1; rank <= 14; rank++) if (!held(card.suit, rank)) higher++;
    let p = Math.pow(1 - f, higher);
    if (r.trump && card.suit === r.trump) {
      // Long trump suits win late tricks even with small cards.
      const trumps = hand.filter((c) => c.suit === r.trump).length;
      p = Math.min(1, p + 0.08 * Math.max(0, trumps - 1));
    } else if (r.trump) {
      // Someone may be out of this suit and trump it.
      const inSuit = hand.filter((c) => c.suit === card.suit).length;
      p *= Math.max(0.3, 1 - 0.06 * (n - 1) * Math.max(0, r.cards / 4 + inSuit - 2));
    }
    return p;
  }

  function handStrength(game, seat, hand) {
    const real = game.round.hands[seat];
    game.round.hands[seat] = hand;
    const s = hand.reduce((t, c) => t + winChance(game, seat, c), 0);
    game.round.hands[seat] = real;
    return s;
  }

  function botBid(game) {
    const r = game.round;
    const seat = r.turn;
    const n = game.players.length;
    // Compare this hand with typical hands of the same size (fixed seed, so a
    // bot always bids the same way on the same cards), then expect about a
    // fair share of the tricks plus however much stronger this hand is.
    let seed = 12345;
    const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const pool = newDeck().filter((c) => !(r.upCard && c.suit === r.upCard.suit && c.rank === r.upCard.rank));
    let typical = 0;
    const SAMPLES = 40;
    for (let k = 0; k < SAMPLES; k++) {
      typical += handStrength(game, seat, shuffle(pool, rng).slice(0, r.cards)) / SAMPLES;
    }
    let est = r.cards / n + handStrength(game, seat, r.hands[seat]) - typical;
    est = Math.max(0, Math.min(r.cards, Math.round(est)));
    // Closest legal bid (the dealer rule can forbid one number).
    const legal = legalBids(game);
    return legal.slice().sort((a, b) => Math.abs(a - est) - Math.abs(b - est) || a - b)[0];
  }

  function botPlay(game) {
    const r = game.round;
    const seat = r.turn;
    const n = game.players.length;
    const legal = legalPlays(game);
    if (legal.length === 1) return legal[0];
    const need = r.bids[seat] - r.tricks[seat];
    const isTrump = (c) => !!r.trump && c.suit === r.trump;
    // Weakness order: non-trump before trump, then low rank before high.
    const weak = (a, b) => (isTrump(a) - isTrump(b)) || a.rank - b.rank;
    const lowest = (cs) => cs.slice().sort(weak)[0];
    const highest = (cs) => cs.slice().sort(weak).reverse()[0];

    if (r.trick.length === 0) {
      if (need > 0) {
        // Lead the card most likely to win.
        return legal.slice().sort((a, b) => winChance(game, seat, b) - winChance(game, seat, a) || weak(b, a))[0];
      }
      return lowest(legal);
    }

    const wins = (c) => trickWinner(r.trick.concat({ player: seat, card: c }), r.trump) === r.trick.length;
    const winners = legal.filter(wins);
    const losers = legal.filter((c) => !wins(c));
    const last = r.trick.length === n - 1;
    if (need > 0) {
      if (!winners.length) return lowest(legal);
      if (last) return lowest(winners);
      const led = r.trick[0].card.suit;
      const following = winners.filter((c) => c.suit === led);
      // Still others to play: follow with a strong card, or trump in cheaply.
      return following.length ? highest(following) : lowest(winners);
    }
    // Want no more tricks: duck with the highest card that still loses.
    if (losers.length) return highest(losers);
    return highest(legal);
  }

  const api = {
    SUITS, SUIT_SYMBOL, SUIT_NAME, DEFAULT_RULES,
    rankLabel, cardId, cardLabel, newDeck, shuffle, maxCards, roundSchedule,
    sortHand, newGame, startRound, legalBids, placeBid, legalPlays, trickWinner,
    scoreFor, playCard, nextRound, leaders, botBid, botPlay,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JerkEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
