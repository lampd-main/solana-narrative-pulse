# Demo video script (target 2:30, hard limit 3:00)

Record the live site at 1080p. Speak slowly. Show the screen, not your face.

**0:00–0:20 — The question**
"Solana has many narratives: AI agents, DePIN, RWA, memes. Prices alone don't tell you which narrative is actually taking share of the Solana token market, or whether there is real liquidity behind it. Solana Narrative Pulse answers that, using CoinGecko API data."

**0:20–0:55 — The main chart**
Show the share-change bar chart on 7 days. Hover the top bar.
"Each bar is the change in a sector's share of Solana token market cap. Blue gained share, red lost share. The tooltip shows share before and after, the return versus SOL, and how many coins in the sector actually rose."
Switch to 30 days. "Same view over 30 days."

**0:55–1:30 — Liquidity check**
Scroll to the table. Point at DEX liquidity, Depth and the flags.
"For each sector we take the top tokens with a Solana mint and pull their onchain DEX pools from CoinGecko's onchain API on the Solana network. Depth is DEX liquidity per ten thousand dollars of market cap. When a sector beats SOL on thinner-than-median liquidity, it gets a warning flag."

**1:30–1:50 — Native vs bridged**
Click "All on Solana". "This switch adds bridged tokens. You can see whether a move comes from Solana-native tokens or from assets bridged in."

**1:50–2:10 — Notes and history**
Show the notes. "The notes are written only from these numbers, no AI text." Show the history chart and pick a sector. "A GitHub Action refreshes the data every six hours, so the history grows over time."

**2:10–2:30 — Build and reuse**
Show the README and embed.html. "It's a static site with no backend. The data files are public JSON, and the embed card can go into any article or newsletter. Code is open source, MIT licensed. Thanks."
