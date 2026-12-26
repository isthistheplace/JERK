# JERK

A website for playing JERK, our family trick-taking card game, each on your own phone.

## How to play on the site

1. One person opens the site, enters a name, picks an avatar and taps **Start a new game**. (Or signs in first, see below.)
2. Everyone else opens the site, enters their name and the 4-letter game code (or taps the shared invite link).
3. The host puts the seats in the order people are sitting and taps **Deal the first hand**.
4. Bid when it's your turn, then tap a highlighted card to play it. The table at the bottom shows every player's bid, tricks taken and score.
5. After each round anyone can tap **Deal round N** to continue. **Scoreboard** shows the full history.

If a phone falls asleep or the page is closed, just open the site again: it rejoins the same game.

## Profiles, photos and stats (optional sign-in)

Signing in is optional. Guests just type a name and pick an emoji. Anyone who taps **Sign in** and creates an account (email + password) gets:

- a saved profile with a photo that everyone at the table sees (an emoji is used if there's no photo),
- a stats panel on the home screen: games, wins, win rate, best score, average score and how often they make their bid. Stats are saved when a game finishes.

People stay signed in on their phone. Each person can only see and change their own profile and stats.

**One-time setup:** in Supabase, go to Authentication → Sign In / Providers → Email and turn **Confirm email** off. Supabase's free email service only reaches members of your Supabase account, so with confirmation on, family members can't create accounts.

## Rules used

- Cards dealt go 1, 2, 3 … up to the most each player can get (52 ÷ players, rounded down), then back down to 1.
- After dealing, the next card is turned up and its suit is trump. If the deck runs out exactly, that round has no trump.
- The player left of the dealer bids first and leads the first trick. Whoever wins a trick leads the next one.
- You must follow suit if you can (the host can turn this off). Aces are high. Any bid is allowed.
- Make your bid exactly: 10 + your bid. Miss it (over or under): 0.
- 2 to 52 players.

## Putting it on GitHub Pages

1. Create a new repository on GitHub (for example `jerk`) and upload everything in this folder (`index.html`, `css/`, `js/`, `.nojekyll`).
2. In the repository go to **Settings → Pages**, set **Source** to **Deploy from a branch**, pick the `main` branch and the `/ (root)` folder, and save.
3. After a minute the site is live at `https://<your-username>.github.io/jerk/`. Share that link with the family.

## Online sync

Games are stored in the free Supabase project **JERK** (table `jerk_games`). Profiles are in `jerk_profiles`, stats in `jerk_results` and photos in the `jerk-photos` storage bucket. The keys in `js/config.js` are the public "publishable" key, which is meant to be in a website. Anyone with the site can create or join games, which is fine for a family game. If you blank out the two values in `js/config.js`, the site runs in local test mode, where games only sync between tabs of one browser.

## Files

- `index.html`: the page
- `css/style.css`: the look, including the shuffle and deal animations
- `js/engine.js`: the game rules (deck, dealing schedule, bidding, tricks, scoring)
- `js/net.js`: syncing game state between phones
- `js/app.js`: the screens
- `js/config.js`: Supabase settings
