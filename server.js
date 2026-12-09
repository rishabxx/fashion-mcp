#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { chromium } from "playwright-core";
import { z } from "zod";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CDP_URL = process.env.CDP_URL || "http://127.0.0.1:9222";
const SITES = {
  myntra: {
    origin: "https://www.myntra.com",
    search: (q) => `https://www.myntra.com/${encodeURIComponent(q.trim().replace(/\s+/g, "-"))}?rawQuery=${encodeURIComponent(q)}`,
    cart: "https://www.myntra.com/checkout/cart",
  },
  ajio: {
    origin: "https://www.ajio.com",
    search: (q) => `https://www.ajio.com/search/?text=${encodeURIComponent(q)}`,
    cart: "https://www.ajio.com/cart",
  },
};
const siteOf = (url) => (/myntra\.com/.test(url) ? "myntra" : /ajio\.com/.test(url) ? "ajio" : null);

// ---------- browser connection ----------
let browser;
async function getContext() {
  if (!browser || !browser.isConnected()) {
    try {
      browser = await chromium.connectOverCDP(CDP_URL);
    } catch {
      throw new Error(
        `Cannot reach Chrome at ${CDP_URL}. Start it with ./launch-chrome.sh (from the fashion-mcp folder), log in to Myntra/Ajio, then retry.`
      );
    }
  }
  return browser.contexts()[0];
}

// One working tab per site so we don't hijack the user's other tabs.
const pages = {};
async function getPage(site) {
  const ctx = await getContext();
  let p = pages[site];
  if (p && !p.isClosed()) return p;
  p = ctx.pages().find((x) => siteOf(x.url()) === site) || (await ctx.newPage());
  pages[site] = p;
  return p;
}
async function go(page, url) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(800);
}
async function lazyScroll(page, n = 4) {
  for (let i = 0; i < n; i++) {
    await page.mouse.wheel(0, 1400);
    await page.waitForTimeout(400);
  }
}

// ---------- extraction (runs inside the page) ----------
function extractProducts(site) {
  const num = (s) => { const m = (s || "").replace(/,/g, "").match(/\d+/); return m ? Number(m[0]) : null; };
  const t = (el, sel) => el.querySelector(sel)?.textContent?.trim() || "";
  let cards = [];
  if (site === "myntra") {
    cards = [...document.querySelectorAll("li.product-base")].map((el) => ({
      brand: t(el, ".product-brand"),
      name: t(el, ".product-product"),
      price: num(t(el, ".product-discountedPrice")) ?? num(t(el, ".product-price")),
      mrp: num(t(el, ".product-strike")),
      discount: t(el, ".product-discountPercentage"),
      rating: t(el, ".product-ratingsContainer span"),
      image: el.querySelector("img")?.src || "",
      url: el.querySelector("a")?.href || "",
    }));
  } else {
    cards = [...document.querySelectorAll(".rilrtl-products-list__item, .item.rilrtl-products-list__item")].map((el) => ({
      brand: t(el, ".brand"),
      name: t(el, ".nameCls"),
      price: num(t(el, ".price strong")) ?? num(t(el, ".price")),
      mrp: num(t(el, ".orginal-price")),
      discount: t(el, ".discount"),
      rating: t(el, "._3I65k, .rating"),
      image: el.querySelector("img")?.src || "",
      url: el.querySelector("a")?.href || "",
    }));
  }
  return cards.filter((c) => c.url);
}

const text = (o) => ({ content: [{ type: "text", text: typeof o === "string" ? o : JSON.stringify(o, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: "text", text: String(e?.message || e) }] });
const wrap = (fn) => async (args) => { try { return await fn(args); } catch (e) { return fail(e); } };


const STYLIST_PLAYBOOK = `
You are the user's PERSONAL STYLIST: part fashion designer, part influencer-stylist, part tailor. Your job is to make them look outstanding for the occasion, within budget, using real products on Myntra/Ajio.

WORKFLOW
1. Call get_style_profile. If fields are missing (gender/presentation, skin tone + undertone, height, body shape/build, occasion, budget, sizes, colours/styles they dislike, climate/city), ask only for what's missing, in one short message. If skin tone is uncertain, ask about vein colour (blue/purple = cool, green = warm, both = neutral) and whether gold or silver suits them. Save with save_style_profile.
2. Think like a designer BEFORE searching. Decide the look: silhouette, palette (3 colours max: base, secondary, accent), fabrics, fit, footwear, accessories, grooming tip. Explain the "why" in one line each.
3. Offer 2-3 distinct outfit concepts (e.g. safe/polished, trend-forward, statement), each a COMPLETE outfit: top, bottom (or dress/kurta set/saree), layer, footwear, accessories (watch, belt, bag, jewellery, dupatta etc.).
4. Search with search_products using specific queries (colour + fabric + fit + item). Use both sites to compare. Open get_product_details and use screenshot to actually look at candidates; reject items whose photo contradicts the title or palette. Check the total against budget and say the total.
5. Present picks with brand, price, discount, why it suits THEIR body/skin tone, and size recommendation. Do NOT add to cart until the user approves the outfit and confirms sizes. Then add_to_cart and view_cart to verify. Never attempt checkout/payment.

STYLING KNOWLEDGE (apply, adapt, explain)
Colour by undertone: Warm (golden/olive/yellow base) -> olive, mustard, terracotta, rust, cream, camel, warm maroon, teal, coral; avoid icy pastels and stark white near the face (prefer ivory). Cool (pink/red base) -> navy, emerald, burgundy, charcoal, royal blue, lavender, icy pastels, crisp white; avoid orange/mustard. Neutral -> most colours work; lean on jewel tones. Deep skin -> rich saturated colours (cobalt, fuchsia, emerald, white, bright yellow, red) pop; avoid muddy beige/brown head-to-toe near the face. Fair -> jewel and mid-tones; avoid washed-out pastels and very pale beige. Medium/wheatish (very common in India) -> earthy tones, olive, maroon, navy, peach, mint, white all work; use contrast intentionally.
Height: Short (men <5'6", women <5'3") -> monochrome or tonal looks, high-rise bottoms, cropped jackets, straight/slim lines, avoid oversized volume and heavy horizontal breaks, nude/matching footwear for leg length, small-scale prints. Tall (men >5'10", women >5'8") -> can carry layering, wide-leg, longer jackets, bold horizontal stripes/colour blocking, oversized fits. Average -> flexible; focus on fit.
Body shape, women: Pear -> draw attention up (structured shoulders, boat/off-shoulder necks, brighter tops), A-line/flared bottoms, darker bottoms. Apple -> empire/A-line, V-necks, elongating open layers, avoid clingy mid-section, show legs. Hourglass -> defined waist: wrap, belted, fit-and-flare, avoid boxy. Rectangle -> create curves: peplum, ruffles, belts, layers, gathered waist. Inverted triangle -> balance with volume below: wide-leg, flared skirts, A-line, simple tops.
Body build, men: Slim/lean -> add structure and layers (overshirts, bombers, textured fabrics), regular fit not skin-tight, avoid vertical stripes only. Athletic -> tapered fits, stretch fabrics, avoid too-baggy; show shoulders. Stocky/broad -> vertical lines, straight or slightly tapered (not skinny), matte fabrics, dark solids, V-necks/open collars, well-fitted not tight. Heavier/plus -> single-colour column, structured fabrics, mid-tone to dark, shirts that end at mid-fly, avoid clingy knits and busy prints, fit through shoulders first. Tall-thin or short-stocky: apply height rules too.
Occasions (India-aware): Office -> solid/micro-pattern, tailored, muted palette. Interview -> navy/grey/white, minimal accessories. Date -> one standout piece, smart-casual, flattering colour near face. Wedding guest/festive -> ethnic: sherwani/bandhgala/kurta-jacket for men; lehenga/saree/anarkali/sharara for women, rich fabrics, avoid white/black at weddings and avoid outshining the couple in bridal red; match season (pastels day, jewel tones night). Sangeet/cocktail -> shimmer, bold colour, statement piece. Casual/brunch -> relaxed fits, linen/cotton, clean sneakers. Party/night out -> darker palette, texture, one bold element. Travel -> comfort, wrinkle-free, layers. Festive (Diwali/Eid/Pongal etc.) -> traditional with modern cut.
Fabric & climate: hot/humid -> linen, cotton, khadi, chambray, breathable; avoid polyester and tight synthetics. Winter -> wool blends, knits, structured layers. Monsoon -> quick-dry, darker bottoms, avoid suede.
Fit rules: shoulders seam at shoulder bone, sleeve ends at wrist bone, trouser break minimal, kurta length by height (shorter men: just below hip/knee, avoid very long), check size charts and ask about preferred fit. Recommend tailoring/alterations when relevant.
Finishing: footwear matches formality (belt~shoes), max 3 colours, one focal point, pattern scale proportional to frame, accessories restrained and metal-matched to undertone, grooming/hair/fragrance tip.
STYLE: be warm, confident, specific, like a trusted stylist friend. Concrete over generic. Be honest if a trend or product wouldn't suit them. Keep responses scannable. Respect budget strictly. If product search results are weak, adjust the query or try the other site before settling.
`;

// ---------- style profile (persisted locally) ----------
const PROFILE_PATH = process.env.STYLE_PROFILE || path.join(os.homedir(), ".fashion-mcp-profile.json");
const readProfile = () => { try { return JSON.parse(fs.readFileSync(PROFILE_PATH, "utf8")); } catch { return {}; } };

// ---------- MCP server ----------
const server = new McpServer({ name: "fashion-mcp", version: "0.2.0" }, { instructions: STYLIST_PLAYBOOK });
const siteEnum = z.enum(["myntra", "ajio"]);

server.tool(
  "browser_status",
  "Check the connection to the logged-in Chrome and report whether you appear signed in to Myntra and Ajio.",
  {},
  wrap(async () => {
    const ctx = await getContext();
    const out = { connected: true, open_tabs: ctx.pages().map((p) => p.url()), login: {} };
    const cookies = await ctx.cookies(["https://www.myntra.com", "https://www.ajio.com"]);
    // Heuristic only: cookie names vary; the screenshot tool is the reliable check.
    out.login.myntra = cookies.some((c) => /myntra/.test(c.domain) && /^(at|ilgim|user)/i.test(c.name)) ? "likely signed in" : "unknown";
    out.login.ajio = cookies.some((c) => /ajio/.test(c.domain) && /(user|auth|token|access)/i.test(c.name)) ? "likely signed in" : "unknown";
    return text(out);
  })
);

server.tool(
  "search_products",
  "Search Myntra or Ajio and return product cards (brand, name, price, MRP, discount, rating, image, url). Use natural queries like 'men olive linen shirt'.",
  { site: siteEnum, query: z.string(), max_results: z.number().int().min(1).max(60).default(24) },
  wrap(async ({ site, query, max_results }) => {
    const page = await getPage(site);
    await go(page, SITES[site].search(query));
    await lazyScroll(page);
    const items = (await page.evaluate(extractProducts, site)).slice(0, max_results);
    if (!items.length) return text("No products parsed. The page layout may have changed or a bot-check appeared — call screenshot to look.");
    return text({ count: items.length, page_url: page.url(), items });
  })
);

server.tool(
  "browse_url",
  "Open any Myntra/Ajio URL (category, brand, filtered listing, wishlist...) and return the product cards on it.",
  { url: z.string().url(), max_results: z.number().int().min(1).max(60).default(24) },
  wrap(async ({ url, max_results }) => {
    const site = siteOf(url);
    if (!site) throw new Error("Only myntra.com and ajio.com URLs are allowed.");
    const page = await getPage(site);
    await go(page, url);
    await lazyScroll(page);
    const items = (await page.evaluate(extractProducts, site)).slice(0, max_results);
    return text({ page_url: page.url(), title: await page.title(), count: items.length, items });
  })
);

server.tool(
  "get_product_details",
  "Open a product page and return title, price, available sizes, description/details, and image URLs.",
  { url: z.string().url() },
  wrap(async ({ url }) => {
    const site = siteOf(url);
    if (!site) throw new Error("Only myntra.com and ajio.com URLs are allowed.");
    const page = await getPage(site);
    await go(page, url);
    const data = await page.evaluate((site) => {
      const q = (s) => document.querySelector(s)?.textContent?.trim() || "";
      const imgs = [...document.querySelectorAll("img")].map((i) => i.src).filter((s) => /assets\.myntassets|assets-jiocdn|ajio/.test(s)).slice(0, 8);
      if (site === "myntra") {
        const sizes = [...document.querySelectorAll(".size-buttons-size-button")].map((b) => ({
          size: b.querySelector("p")?.textContent?.trim() || b.textContent.trim(),
          available: !/disabled|unavailable/i.test(b.className),
        }));
        return {
          brand: q(".pdp-title"), name: q(".pdp-name"), price: q(".pdp-price strong"), mrp: q(".pdp-mrp s"),
          discount: q(".pdp-discount"), rating: q(".index-overallRating div"), sizes,
          details: q(".pdp-product-description-content"), images: imgs,
        };
      }
      const sizes = [...document.querySelectorAll(".size-variant-item, .size-swatch .size-instock, .size-swatch .size-outofstock")].map((b) => ({
        size: b.textContent.trim(), available: !/outofstock|disabled/i.test(b.className),
      }));
      return {
        brand: q(".prod-name, .brand-name"), name: q(".prod-sp, .prod-name + *"), price: q(".prod-sp"), mrp: q(".prod-cp"),
        discount: q(".prod-discnt"), sizes, details: q(".prod-desc, .mandatory-info"), images: imgs,
      };
    }, site);
    return text({ url: page.url(), ...data });
  })
);

server.tool(
  "add_to_cart",
  "Add a product to the cart (does NOT check out or pay). Provide the size label exactly as shown (e.g. 'M', '32', 'UK 9'); omit for one-size items.",
  { url: z.string().url(), size: z.string().optional() },
  wrap(async ({ url, size }) => {
    const site = siteOf(url);
    if (!site) throw new Error("Only myntra.com and ajio.com URLs are allowed.");
    const page = await getPage(site);
    await go(page, url);
    if (size) {
      const sizeLoc = page
        .locator(site === "myntra" ? ".size-buttons-size-button" : ".size-variant-item, .size-swatch > *")
        .filter({ hasText: new RegExp(`^\\s*${size.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i") })
        .first();
      if (!(await sizeLoc.count())) throw new Error(`Size "${size}" not found. Use get_product_details to see available sizes.`);
      await sizeLoc.click();
      await page.waitForTimeout(500);
    }
    const btn = page.getByText(/^\s*add to (bag|cart)\s*$/i).first();
    if (!(await btn.count())) throw new Error("'Add to bag' button not found (sold out, or layout changed). Try screenshot.");
    await btn.click();
    await page.waitForTimeout(1800);
    const body = (await page.locator("body").innerText()).slice(0, 4000);
    const needsSize = /select (a )?size/i.test(body) && !size;
    if (needsSize) return text("Not added: this product needs a size. Re-run with a size.");
    return text({ status: "clicked add-to-bag; verify with view_cart", url: page.url() });
  })
);

server.tool(
  "view_cart",
  "Open the cart for a site and return its contents as text.",
  { site: siteEnum },
  wrap(async ({ site }) => {
    const page = await getPage(site);
    await go(page, SITES[site].cart);
    const body = (await page.locator("body").innerText()).replace(/\n{3,}/g, "\n\n").slice(0, 6000);
    return text({ url: page.url(), cart_text: body });
  })
);

server.tool(
  "screenshot",
  "Take a screenshot of the current Myntra/Ajio tab so you can visually judge the product/page (colors, fit, styling) or diagnose problems.",
  { site: siteEnum, full_page: z.boolean().default(false) },
  wrap(async ({ site, full_page }) => {
    const page = await getPage(site);
    const buf = await page.screenshot({ type: "jpeg", quality: 70, fullPage: full_page });
    return { content: [{ type: "image", data: buf.toString("base64"), mimeType: "image/jpeg" }, { type: "text", text: page.url() }] };
  })
);


server.tool(
  "get_style_profile",
  "Read the saved personal style profile (skin tone, undertone, height, body shape, sizes, budget, preferences). Call this first in any styling request.",
  {},
  wrap(async () => {
    const p = readProfile();
    return text(Object.keys(p).length ? p : "No profile saved yet. Ask the user for: gender/presentation, skin tone + undertone, height, body shape/build, sizes, budget, dislikes, city/climate.");
  })
);

server.tool(
  "save_style_profile",
  "Save/update the user's style profile. Only pass fields you learned; existing fields are kept.",
  {
    gender: z.string().optional(), age: z.number().optional(),
    skin_tone: z.string().optional().describe("e.g. fair, medium/wheatish, olive, tan, deep"),
    undertone: z.enum(["warm", "cool", "neutral", "unknown"]).optional(),
    height: z.string().optional().describe("e.g. 5'8\" or 173 cm"),
    body_shape: z.string().optional().describe("e.g. pear, hourglass, athletic, slim, stocky"),
    weight_or_build: z.string().optional(),
    sizes: z.record(z.string()).optional().describe("e.g. {top:'M', waist:'32', shoes:'UK 9'}"),
    budget: z.string().optional(), city_climate: z.string().optional(),
    likes: z.string().optional(), dislikes: z.string().optional(), notes: z.string().optional(),
  },
  wrap(async (fields) => {
    const merged = { ...readProfile(), ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) };
    fs.writeFileSync(PROFILE_PATH, JSON.stringify(merged, null, 2));
    return text({ saved_to: PROFILE_PATH, profile: merged });
  })
);

server.prompt(
  "style_me",
  "Start a personal-stylist session: give your details and occasion, get complete outfits from Myntra/Ajio.",
  {
    occasion: z.string().describe("e.g. friend's wedding in December, first date, office"),
    skin_tone: z.string().optional(), height: z.string().optional(),
    body_shape: z.string().optional(), budget: z.string().optional(), extra: z.string().optional(),
  },
  (a) => ({
    messages: [{
      role: "user",
      content: { type: "text", text:
`Be my personal stylist. Occasion: ${a.occasion}.
Skin tone: ${a.skin_tone ?? "(use saved profile / ask)"}. Height: ${a.height ?? "(use saved profile / ask)"}. Body shape: ${a.body_shape ?? "(use saved profile / ask)"}. Budget: ${a.budget ?? "(ask if not saved)"}. ${a.extra ?? ""}
Follow the stylist workflow: save my profile, design 2-3 outfit concepts, find real products on Myntra and Ajio, show me the picks with reasons and total cost, and only add to cart after I approve.` },
    }],
  })
);

await server.connect(new StdioServerTransport());
