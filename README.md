# JERK

A website for playing JERK, our family trick-taking card game, each on your own phone.

## How to play on the site

1. One person opens the site, enters a name, picks an avatar and taps **Start a new game**. (Or signs in first, see below.)
2. Everyone else opens the site, enters their name and the 4-letter game code (or taps the shared invite link).
3. The host puts the seats in the order people are sitting, picks the number of rounds (and the bot difficulty, if there are bots) and taps **Deal the first hand**.
4. Bid when it's your turn, then tap a highlighted card to play it. The table at the bottom shows every player's bid, tricks taken and score.
5. After each round anyone can tap **Deal round N** to continue. **Scoreboard** shows the full history.

### Playing with bots

In the lobby the host can tap **Add a bot player** to fill a seat with a computer player (tap it again for more). Bots sit in the seat order like everyone else, so the arrows move them and ✕ removes them. During the game a bot bids and plays on its own after a short pause: it bids how many tricks its hand looks good for, then tries to take exactly that many.

The host picks one **Bot difficulty** for all the bots in the game:

- **Easy**: half the time its bid is one trick off its own estimate, and about one card in three it plays any legal card without thinking.
- **Normal**: judges each card's chance of winning a trick from its own hand, bids the rounded total, then plays to take exactly that many.
- **Hard**: remembers every card played this round and which players have shown they are out of a suit. Before each bid and each card it deals the cards it hasn't seen out to the other players many different ways, plays the round out in its head, and picks the bid or card that works out most often. It makes its bid far more often than Normal.

No bot ever looks at another player's hand or the deck: besides its own cards it only uses what everyone at the table can see (the turned-up card, the bids, how many cards each player holds and the cards played so far). The host's phone makes the bots' moves; if the host's phone is asleep or closed, another phone at the table takes over after a few seconds. You can play with as few as one person and one bot.

If a phone falls asleep or the page is closed, just open the site again: it rejoins the same game.

## Profiles, photos and stats (optional sign-in)

Signing in is optional. Guests just type a name and pick an emoji. Anyone who taps **Sign in** and creates an account (email + password) gets:

- a saved profile with a photo that everyone at the table sees (an emoji is used if there's no photo),
- a stats panel on the home screen: games, wins, win rate, best score, average score and how often they make their bid. Stats are saved when a game finishes.

People stay signed in on their phone. Each person can only see and change their own profile and stats.

**Forgot your password?** on the sign-in screen emails a link that opens the site and asks for a new password.

**One-time setup:** in Supabase, go to Authentication → Sign In / Providers → Email and turn **Confirm email** off. Supabase's free email service only reaches members of your Supabase account, so with confirmation on, family members can't create accounts.

**For password resets to work**, two more one-time settings in Supabase:

1. Authentication → URL Configuration: set **Site URL** to the live site, `https://isthistheplace.github.io/JERK/`. Reset links open there.
2. Authentication → Emails → SMTP Settings: turn on custom SMTP so emails reach people outside your Supabase account. A free Gmail account works: host `smtp.gmail.com`, port `465`, the Gmail address as both username and sender, and a [Google app password](https://myaccount.google.com/apppasswords) (needs 2-Step Verification). Type the app password only into Supabase, never into this repository.

## Rules used

- Cards dealt go 1, 2, 3 … up to the most each player can get (52 ÷ players, rounded down), then back down to 1. That's the **Full game**.
- The host can pick fewer rounds in the lobby. A shorter game keeps the same up-and-back shape with a lower top: 7 rounds deals 1 2 3 4 3 2 1, and an even number plays the top hand twice, so 6 rounds deals 1 2 3 3 2 1.
- After dealing, the next card is turned up and its suit is trump. If the deck runs out exactly, that round has no trump.
- The player left of the dealer bids first and leads the first trick. Whoever wins a trick leads the next one.
- You must follow suit if you can (the host can turn this off). Aces are high. Any bid is allowed.
- Make your bid exactly: 10 + your bid. Miss it (over or under): 0.
- 2 to 52 players.

At the table, the small label on each player's picture is tricks taken / bid. The bars beside the round number show every round's hand size: blue for bids you made, red for ones you missed.

## Putting it on GitHub Pages

1. Create a new repository on GitHub (for example `jerk`) and upload everything in this folder (`index.html`, `css/`, `js/`, `fonts/`, `.nojekyll`).
2. In the repository go to **Settings → Pages**, set **Source** to **Deploy from a branch**, pick the `main` branch and the `/ (root)` folder, and save.
3. After a minute the site is live at `https://<your-username>.github.io/jerk/`. Share that link with the family.

## Online sync

Games are stored in the free Supabase project **JERK** (table `jerk_games`). Each game is one saved record, and the lobby settings (rules, number of rounds, bot difficulty) are saved inside it, so every phone sees the same settings. Profiles are in `jerk_profiles`, stats in `jerk_results` and photos in the `jerk-photos` storage bucket. The keys in `js/config.js` are the public "publishable" key, which is meant to be in a website. Anyone with the site can create or join games, which is fine for a family game. If you blank out the two values in `js/config.js`, the site runs in local test mode, where games only sync between tabs of one browser.

## Files

- `index.html`: the page
- `css/style.css`: the look, including the shuffle and deal animations. When it's your turn, the message above the table and the cards you can play are marked in gold.
- `js/art.js`: the drawings (suits, J/Q/K faces and the Jack mascot)
- `fonts/`: Bowlby One and Rubik, both free under the Open Font License
- `js/engine.js`: the game rules (deck, dealing schedule, bidding, tricks, scoring) and the bot players' strategy at each difficulty
- `js/net.js`: syncing game state between phones
- `js/app.js`: the screens
- `js/config.js`: Supabase settings
