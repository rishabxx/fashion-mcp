# 👗 fashion-mcp

**An AI personal stylist for Claude.** It searches **Myntra** and **Ajio**, compares products, looks at the photos, and fills your cart. It does this inside *your own* logged-in Chrome. It **never checks out or pays**.

> "Find an olive linen shirt and a brown henley under ₹2,500 and add the best ones in size M."

Claude acts as a stylist: it asks about your skin tone, height, build, budget and occasion, suggests complete outfits, finds real products, and checks them against your budget.

---

## Contents
- [Quick start](#quick-start-3-steps)
- [Install in Claude Code](#install-in-claude-code)
- [Install in Claude Desktop](#install-in-claude-desktop)
- [Tools](#tools)
- [Example prompts](#example-prompts)
- [Configuration](#configuration)
- [How it works](#how-it-works)
- [Privacy and safety](#privacy-and-safety)
- [Troubleshooting](#troubleshooting)
- [Disclaimer](#disclaimer)

---

## Quick start (3 steps)

**Requirements:** Node.js 18+, Google Chrome, macOS/Linux (Windows: see [Configuration](#configuration)).

### 1. Add the server to Claude

**Claude Code** (one command):
```bash
claude mcp add fashion -- npx -y github:rishabxx/fashion-mcp
```

**Claude Desktop**: add this to `claude_desktop_config.json`, then restart the app:
```json
{
  "mcpServers": {
    "fashion": {
      "command": "npx",
      "args": ["-y", "github:rishabxx/fashion-mcp"]
    }
  }
}
```

### 2. Start the helper Chrome window
Chrome blocks remote debugging on your default profile, so this uses a separate profile just for shopping:

```bash
git clone https://github.com/rishabxx/fashion-mcp
cd fashion-mcp && ./launch-chrome.sh
```

A Chrome window opens on Myntra and Ajio. **Log in to both once.** The login is saved in the profile, so you don't repeat it. **Keep this window open** while you shop with Claude.

### 3. Ask Claude
```
Use browser_status to check the connection
```
You should see `"connected": true`. Then ask for outfits.

---

## Install in Claude Code

**As a plugin (marketplace):**
```
/plugin marketplace add rishabxx/fashion-mcp
/plugin install fashion-mcp@fashion-mcp-marketplace
```

**As a plain MCP server:**
```bash
claude mcp add fashion -- npx -y github:rishabxx/fashion-mcp
```

Check it with `claude mcp list`. It should show `fashion` as connected.

## Install in Claude Desktop

Edit the config file, then fully quit and reopen Claude:

| OS | Path |
|---|---|
| macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Windows | `%APPDATA%\Claude\claude_desktop_config.json` |

Use the JSON snippet from [Quick start](#quick-start-3-steps).

**Running from a local clone instead of npx:**
```bash
git clone https://github.com/rishabxx/fashion-mcp
cd fashion-mcp && npm install
```
```json
{ "mcpServers": { "fashion": { "command": "node", "args": ["/absolute/path/to/fashion-mcp/server.js"] } } }
```

---

## Tools

| Tool | What it does |
|---|---|
| `browser_status` | Checks the Chrome connection and whether you look signed in to each site |
| `search_products` | Searches Myntra or Ajio and returns cards with brand, price, MRP, discount, rating, image and URL |
| `browse_url` | Opens any Myntra/Ajio listing, brand or category URL and returns its product cards |
| `get_product_details` | Returns title, price, available sizes, description and images for a product |
| `screenshot` | Captures the current tab so Claude can judge colour, fit and styling visually |
| `add_to_cart` | Adds an item in a chosen size (**does not check out**) |
| `view_cart` | Reads back your cart so you can verify it |
| `get_style_profile` / `save_style_profile` | Remembers your skin tone, undertone, height, build, sizes, budget and dislikes |

The server also ships a built-in **stylist playbook** (colour by undertone, fit by height and build, India-aware occasion dressing) so Claude styles with reasoning, not just keyword search.

## Example prompts

- *"Style me for a Diwali dinner. Budget ₹6,000, I'm 5'8", medium build, wheatish skin."*
- *"Search men's olive linen shirts on both sites and compare the top 5."*
- *"Open the top two, look at the photos, and tell me which one actually looks olive."*
- *"Add the Ajio one in size L and show me my cart."*

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `CDP_URL` | `http://127.0.0.1:9222` | Where the server connects to Chrome |
| `CDP_PORT` | `9222` | Port used by `launch-chrome.sh` |
| `FASHION_CHROME_PROFILE` | `~/.fashion-mcp-chrome` | Chrome profile dir for the helper window |
| `STYLE_PROFILE` | `~/.fashion-mcp-profile.json` | Where your style profile is saved |

Pass them in your MCP config with an `"env": { ... }` block.

**Linux/Windows:** `launch-chrome.sh` targets the macOS Chrome path. Start Chrome yourself instead:
```bash
google-chrome --remote-debugging-port=9222 --user-data-dir="$HOME/.fashion-mcp-chrome" https://www.myntra.com https://www.ajio.com
```
```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="$env:USERPROFILE\.fashion-mcp-chrome" https://www.myntra.com https://www.ajio.com
```

## How it works

```
Claude  <--MCP/stdio-->  fashion-mcp (Node)  <--Chrome DevTools Protocol-->  your Chrome (logged in)  -->  Myntra / Ajio
```

There are no scraping APIs, no stored passwords and no third-party servers. The server drives a real Chrome window that you are already logged in to, using `playwright-core`.

## Privacy and safety

- **Runs entirely on your machine.** Nothing is sent anywhere except to Myntra/Ajio through your own browser.
- **Your logins stay in the helper Chrome profile** (`~/.fashion-mcp-chrome`). This repo never reads or stores credentials.
- **Cart only.** There is no checkout or payment code. You always complete the purchase yourself.
- Your style profile is a small JSON file in your home directory. Delete it any time.
- The debugging port is bound to `127.0.0.1`. Don't expose it to a network.

## Troubleshooting

| Problem | Fix |
|---|---|
| `Cannot reach Chrome at http://127.0.0.1:9222` | Run `./launch-chrome.sh` and keep the window open. Make sure no other Chrome is using that profile. |
| Chrome opens but the port isn't open | Quit every Chrome window first, then relaunch with the script. |
| `login: unknown` | Log in manually in the helper window. This status is only a heuristic, so use `screenshot` to confirm. |
| Search returns no or odd results | Site layouts change. Try a more specific query or the other site, and open an issue if it persists. |
| `add_to_cart` fails | Check the size label matches the site exactly (`M`, `32`, `UK 9`), and that you're logged in. |
| Tools don't show up in Claude | Restart Claude and run `claude mcp list` (Code) to check the server is connected. |

CSS selectors for Myntra/Ajio are best-effort and may need updating when the sites change. PRs are welcome.

## Development

```bash
git clone https://github.com/rishabxx/fashion-mcp && cd fashion-mcp
npm install
./launch-chrome.sh      # in one terminal
npm start               # speaks MCP over stdio
```

## Disclaimer

This is an **unofficial, independent** project. It is not affiliated with, endorsed by, or sponsored by Myntra, Ajio, Google or Anthropic. Automating a website may be restricted by that site's terms of service. It is meant for **personal use with your own account**. You are responsible for how you use it. Don't use it for bulk scraping, resale or abuse.

## License

[MIT](./LICENSE)
