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
    rounds: 0,                 // how many rounds to play; 0 = the full game
  };

  const BOT_LEVELS = ['easy', 'normal', 'hard'];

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

  // Rounds in a full game: 1, 2, ... max, ... 2, 1
  function fullRoundCount(numPlayers, rules) {
    return 2 * maxCards(numPlayers, rules) - 1;
  }

  // 1, 2, ... max, ... 2, 1. A shorter game (rules.rounds) keeps the same
  // up-and-down shape with a lower peak: 7 rounds is 1 2 3 4 3 2 1, and an
  // even count plays the peak twice, so 6 rounds is 1 2 3 3 2 1.
  function roundSchedule(numPlayers, rules) {
    rules = Object.assign({}, DEFAULT_RULES, rules);
    const full = fullRoundCount(numPlayers, rules);
    const want = Math.floor(Number(rules.rounds) || 0);
    const total = want >= 1 && want < full ? want : full;
    const peak = Math.ceil(total / 2);
    const up = [];
    for (let i = 1; i <= peak; i++) up.push(i);
    const down = (total % 2 ? up.slice(0, -1) : up.slice()).reverse();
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
      played: [],        // every card played this round: [{player, card, led}]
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
    if (!r.played) r.played = []; // rounds saved before this field existed
    r.played.push({ player: r.turn, card, led: r.trick[0].card.suit });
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
  // Three levels, chosen by the host in the lobby:
  //   easy:   bids loosely (often one off its own estimate) and now and then
  //           plays a random legal card.
  //   normal: estimates how likely each card is to win a trick from its own
  //           hand only, bids the rounded total, then tries to take exactly
  //           that many.
  //   hard:   remembers every card played this round and which players have
  //           shown they are out of a suit. Before each bid and play it deals the
  //           cards it hasn't seen out to the other players many different
  //           ways, plays the rest of the round out in its head for each
  //           choice it could make, and picks the one that makes its bid most
  //           often.
  // No level ever looks at another player's hand or the deck. The only things
  // a bot reads besides its own hand are what everyone at the table can see:
  // the turned-up card, the bids, how many cards each player holds, and the
  // cards played so far.

  function levelOf(level) { return BOT_LEVELS.includes(level) ? level : 'normal'; }

  // What a hard bot remembers about this round, from cards played face up.
  function memory(game, seat) {
    const r = game.round;
    const n = game.players.length;
    const played = r.played || [];
    const voids = Array.from({ length: n }, () => ({}));
    const playedBy = new Array(n).fill(0);
    for (const pl of played) {
      playedBy[pl.player]++;
      if (game.rules.mustFollowSuit && pl.card.suit !== pl.led) voids[pl.player][pl.led] = true;
    }
    // Cards the others still hold, counted (not looked at).
    let othersLeft = 0;
    for (let i = 0; i < n; i++) if (i !== seat) othersLeft += r.cards - playedBy[i];
    return { played: played.map((p) => p.card), voids, othersLeft };
  }

  // Rough chance that `card` wins a trick. Normal bots judge from their own
  // hand only; with `mem` (hard bots) the cards already played count too.
  function winChance(game, seat, card, mem) {
    const r = game.round;
    const n = game.players.length;
    const hand = r.hands[seat];
    const gone = mem ? mem.played : [];
    const unseen = 52 - hand.length - (r.upCard ? 1 : 0) - gone.length;
    // Share of the unseen cards that sit in the other players' hands.
    const inOthers = mem ? mem.othersLeft : (n - 1) * r.cards;
    const f = unseen > 0 ? Math.min(1, inOthers / unseen) : 0;
    const held = (s, rank) => hand.some((c) => c.suit === s && c.rank === rank) ||
      (r.upCard && r.upCard.suit === s && r.upCard.rank === rank) ||
      gone.some((c) => c.suit === s && c.rank === rank);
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
      if (mem) {
        const suitGone = gone.filter((c) => c.suit === card.suit).length;
        const trumpsOut = 13 - hand.filter((c) => c.suit === r.trump).length -
          gone.filter((c) => c.suit === r.trump).length - (r.upCard && r.upCard.suit === r.trump ? 1 : 0);
        // An opponent who has shown they are out of this suit and may still
        // hold trump is the main danger.
        const ruffer = mem.voids.some((v, i) => i !== seat && v[card.suit] && !v[r.trump]);
        if (trumpsOut <= 0) { /* no trump left out there: no risk */ }
        else if (ruffer) p *= 0.3;
        else p *= Math.max(0.3, 1 - 0.06 * (n - 1) * Math.max(0, r.cards / 4 + inSuit + suitGone / n - 2));
      } else {
        p *= Math.max(0.3, 1 - 0.06 * (n - 1) * Math.max(0, r.cards / 4 + inSuit - 2));
      }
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

  // Normal bid: compare this hand with typical hands of the same size (fixed
  // seed, so a bot always bids the same way on the same cards), then expect
  // about a fair share of the tricks plus however much stronger this hand is.
  function typicalStrength(game, seat) {
    const r = game.round;
    let seed = 12345;
    const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const pool = newDeck().filter((c) => !(r.upCard && c.suit === r.upCard.suit && c.rank === r.upCard.rank));
    let typical = 0;
    const SAMPLES = 40;
    for (let k = 0; k < SAMPLES; k++) {
      typical += handStrength(game, seat, shuffle(pool, rng).slice(0, r.cards)) / SAMPLES;
    }
    return typical;
  }

  function estimateBid(game, seat, typical) {
    const r = game.round;
    if (seat === undefined) seat = r.turn;
    if (typical === undefined) typical = typicalStrength(game, seat);
    return r.cards / game.players.length + handStrength(game, seat, r.hands[seat]) - typical;
  }

  // Closest legal bid to `est` (the dealer rule can forbid one number).
  function nearestLegalBid(game, est) {
    est = Math.max(0, Math.min(game.round.cards, est));
    return legalBids(game).slice().sort((a, b) => Math.abs(a - est) - Math.abs(b - est) || a - b)[0];
  }

  function botBid(game, level, rng) {
    level = levelOf(level);
    rng = rng || Math.random;
    const r = game.round;
    let est = Math.round(estimateBid(game));
    if (level === 'easy') {
      // Sloppy counting: half the time it is one trick off, either way.
      const roll = rng();
      if (roll < 0.25) est -= 1;
      else if (roll < 0.5) est += 1;
    }
    const bid = nearestLegalBid(game, est);
    return level === 'hard' ? lookaheadBid(game, bid, rng) : bid;
  }

  // Hard bid: try the normal bid and the numbers either side of it. For each
  // of many guessed deals of the cards it can't see, the other players bid
  // the normal way on their guessed hands, everyone plays the round out, and
  // the bot keeps the bid it makes most often.
  function lookaheadBid(game, start, rng) {
    const r = game.round;
    const seat = r.turn;
    const n = game.players.length;
    const legal = legalBids(game);
    const options = [start - 1, start, start + 1].filter((b) => legal.includes(b));
    if (options.length < 2) return start;
    const mem = memory(game, seat);
    const typical = typicalStrength(game, seat);
    const made = new Array(options.length).fill(0);
    const SAMPLES = 30;
    const MAX_MS = 250;
    const t0 = Date.now();
    for (let k = 0; k < SAMPLES; k++) {
      if (k >= 8 && Date.now() - t0 > MAX_MS) break;
      const hands = guessHands(game, seat, mem, rng);
      if (!hands) break;
      const g = sandbox(game, hands);
      g.phase = 'bidding';
      const bids = r.bids.slice();
      for (let i = 0; i < n; i++) {
        if (i === seat || bids[i] !== null) continue;
        bids[i] = Math.max(0, Math.min(r.cards, Math.round(estimateBid(g, i, typical))));
      }
      options.forEach((b, oi) => {
        const p = sandbox(game, hands);
        p.round.bids = bids.slice();
        p.round.bids[seat] = b;
        p.round.turn = r.leader;
        while (p.phase === 'playing') {
          const l = legalPlays(p);
          playCard(p, l.length === 1 ? l[0] : heuristicPlay(p, l));
        }
        if (p.history[0].tricks[seat] === b) made[oi]++;
      });
    }
    let best = options.indexOf(start);
    for (let i = 0; i < options.length; i++) if (made[i] > made[best]) best = i;
    return options[best];
  }

  function botPlay(game, level, rng) {
    level = levelOf(level);
    rng = rng || Math.random;
    const legal = legalPlays(game);
    if (legal.length === 1) return legal[0];
    // Easy bots lose track now and then and play any legal card.
    if (level === 'easy' && rng() < 0.3) return legal[Math.floor(rng() * legal.length)];
    if (level === 'hard') return lookaheadPlay(game, legal, rng);
    return heuristicPlay(game, legal);
  }

  // The normal strategy. With `mem`, card chances use what has been played.
  function heuristicPlay(game, legal, mem) {
    const r = game.round;
    const seat = r.turn;
    const n = game.players.length;
    const chance = (c) => winChance(game, seat, c, mem);
    const need = r.bids[seat] - r.tricks[seat];
    const isTrump = (c) => !!r.trump && c.suit === r.trump;
    // Weakness order: non-trump before trump, then low rank before high.
    const weak = (a, b) => (isTrump(a) - isTrump(b)) || a.rank - b.rank;
    const lowest = (cs) => cs.slice().sort(weak)[0];
    const highest = (cs) => cs.slice().sort(weak).reverse()[0];

    if (r.trick.length === 0) {
      if (need > 0) {
        // Lead the card most likely to win (a hard bot spends the cheapest
        // card it knows can't lose, if it has one).
        if (mem) {
          const sure = legal.filter((c) => chance(c) >= 0.999);
          if (sure.length) return lowest(sure);
        }
        return legal.slice().sort((a, b) => chance(b) - chance(a) || weak(b, a))[0];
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
      if (mem && following.length) {
        // Hard: the cheapest card that no one still to play can beat.
        const sure = following.filter((c) => chance(c) >= 0.999);
        if (sure.length) return lowest(sure);
      }
      // Still others to play: follow with a strong card, or trump in cheaply.
      return following.length ? highest(following) : lowest(winners);
    }
    // Want no more tricks: duck with the highest card that still loses.
    if (losers.length) return highest(losers);
    return highest(legal);
  }

  // Deal the cards this bot hasn't seen to the other players at random,
  // giving each the right number of cards and nothing in a suit they have
  // shown they are out of; the rest stay in the undealt deck. Returns full
  // hands for every seat (its own hand is its real one), or null if no such
  // deal turned up.
  function guessHands(game, seat, mem, rng) {
    const r = game.round;
    const n = game.players.length;
    const seen = new Set(r.hands[seat].map(cardId));
    if (r.upCard) seen.add(cardId(r.upCard));
    for (const c of mem.played) seen.add(cardId(c));
    const unseen = newDeck().filter((c) => !seen.has(cardId(c)));
    // Holders 0..n-1 are the players; holder n is the undealt deck.
    const need = new Array(n + 1).fill(0);
    for (let i = 0; i < n; i++) if (i !== seat) need[i] = r.cards;
    for (const pl of r.played || []) if (pl.player !== seat) need[pl.player]--;
    need[n] = unseen.length - need.reduce((t, x) => t + x, 0);
    if (need[n] < 0) return null;
    const restricted = (c) => mem.voids.filter((v) => v[c.suit]).length;
    for (let attempt = 0; attempt < 20; attempt++) {
      const hands = Array.from({ length: n + 1 }, () => []);
      const left = need.slice();
      // Hand out cards in the most restricted suits first.
      const deck = shuffle(unseen, rng).sort((x, y) => restricted(y) - restricted(x));
      let ok = true;
      for (const c of deck) {
        let room = 0;
        for (let i = 0; i <= n; i++) if (left[i] > 0 && (i === n || !mem.voids[i][c.suit])) room += left[i];
        if (!room) { ok = false; break; }
        // Pick a holder with chance in proportion to how many cards it still takes.
        let x = rng() * room;
        for (let i = 0; i <= n; i++) {
          if (!(left[i] > 0 && (i === n || !mem.voids[i][c.suit]))) continue;
          x -= left[i];
          if (x < 0) { hands[i].push(c); left[i]--; break; }
        }
      }
      if (ok) {
        hands.length = n;
        hands[seat] = r.hands[seat].slice();
        return hands;
      }
    }
    return null;
  }

  // A private copy of the round for playing it out in the bot's head.
  function sandbox(game, hands) {
    const r = game.round;
    return {
      rules: game.rules,
      players: game.players,
      schedule: [r.cards],
      roundIndex: 0,
      dealer: game.dealer,
      scores: new Array(game.players.length).fill(0),
      history: [],
      phase: 'playing',
      round: Object.assign({}, r, {
        hands: hands.map((h) => h.slice()),
        tricks: r.tricks.slice(),
        trick: r.trick.slice(),
        played: (r.played || []).slice(),
      }),
    };
  }

  function lookaheadPlay(game, legal, rng) {
    const r = game.round;
    const seat = r.turn;
    const mem = memory(game, seat);
    const fallback = heuristicPlay(game, legal, mem);
    // Already over its bid: nothing left to plan for.
    if (r.tricks[seat] > r.bids[seat]) return fallback;
    const SAMPLES = 24;
    const MAX_MS = 250; // keep phones responsive on big hands
    const t0 = Date.now();
    const made = new Array(legal.length).fill(0);
    let samples = 0;
    for (let k = 0; k < SAMPLES; k++) {
      if (k >= 6 && Date.now() - t0 > MAX_MS) break;
      const hands = guessHands(game, seat, mem, rng);
      if (!hands) break;
      samples++;
      legal.forEach((card, ci) => {
        const g = sandbox(game, hands);
        playCard(g, card);
        // Everyone (this bot included) plays the rest out with the normal strategy.
        while (g.phase === 'playing') {
          const l = legalPlays(g);
          playCard(g, l.length === 1 ? l[0] : heuristicPlay(g, l));
        }
        if (g.history[0].tricks[seat] === r.bids[seat]) made[ci]++;
      });
    }
    if (!samples) return fallback;
    const fb = legal.findIndex((c) => c.suit === fallback.suit && c.rank === fallback.rank);
    let best = fb;
    for (let i = 0; i < legal.length; i++) if (made[i] > made[best]) best = i;
    return legal[best];
  }

  const api = {
    SUITS, SUIT_SYMBOL, SUIT_NAME, DEFAULT_RULES, BOT_LEVELS,
    rankLabel, cardId, cardLabel, newDeck, shuffle, maxCards, fullRoundCount, roundSchedule,
    sortHand, newGame, startRound, legalBids, placeBid, legalPlays, trickWinner,
    scoreFor, playCard, nextRound, leaders, botBid, botPlay,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JerkEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
