const fs = require("fs");
const path = require("path");

const PUUID = "dE7x4ZwOPBa_45mRFJxlTCXuwOfkvMsh9my9E__CJdtgDtoVHacfr-JH3xG23LDbV9cy-0n08rnvOA";
const API_KEY = process.env.RIOT_API_KEY;
const ASSETS_DIR = path.resolve(__dirname, "assets");
const CACHE_PATH = path.join(ASSETS_DIR, "league-cache.json");
const SVG_PATH = path.join(ASSETS_DIR, "stats.svg");

const DEFAULT_SNAPSHOT = {
  tier: "PLATINUM",
  division: "IV",
  lp: null,
  wins: 123,
  losses: 116,
  queue: "RANKED_SOLO_5x5",
  region: "TR1",
  updatedAt: "2026-10-14",
  source: "snapshot"
};

const TIER_THEMES = {
  IRON: { accent: "#8b949e", soft: "#6e7681" },
  BRONZE: { accent: "#cd7f32", soft: "#a46628" },
  SILVER: { accent: "#9fb0c0", soft: "#7c8d9e" },
  GOLD: { accent: "#e3b341", soft: "#bb8f2c" },
  PLATINUM: { accent: "#2dd4bf", soft: "#14b8a6" },
  EMERALD: { accent: "#34d399", soft: "#10b981" },
  DIAMOND: { accent: "#60a5fa", soft: "#3b82f6" },
  MASTER: { accent: "#c084fc", soft: "#a855f7" },
  GRANDMASTER: { accent: "#f87171", soft: "#ef4444" },
  CHALLENGER: { accent: "#38bdf8", soft: "#fbbf24" },
  UNRANKED: { accent: "#8b949e", soft: "#6e7681" }
};

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function loadCache() {
  try {
    if (fs.existsSync(CACHE_PATH)) {
      return { ...DEFAULT_SNAPSHOT, ...JSON.parse(fs.readFileSync(CACHE_PATH, "utf8")) };
    }
  } catch (err) {
    console.warn(`::warning::Could not parse league-cache.json (${err.message}); using default snapshot.`);
  }
  return { ...DEFAULT_SNAPSHOT };
}

function saveCache(data) {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  fs.writeFileSync(CACHE_PATH, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function queueLabel(queue) {
  if (queue === "RANKED_FLEX_SR") return "RANKED FLEX";
  return "RANKED SOLO/DUO";
}

function generateSvg(data) {
  const tier = String(data.tier || "UNRANKED").toUpperCase();
  const division = data.division ? String(data.division).toUpperCase() : "";
  const theme = TIER_THEMES[tier] || TIER_THEMES.UNRANKED;

  const wins = Math.max(0, Number(data.wins || 0));
  const losses = Math.max(0, Number(data.losses || 0));
  const total = wins + losses;
  const winRate = total > 0 ? (wins / total) * 100 : 0;
  const winRateText = `${winRate.toFixed(1)}%`;
  const winRateColor = total === 0 ? "#8b949e" : winRate >= 50 ? "#2dd4bf" : "#f0883e";

  const rankTitle = division && !["MASTER", "GRANDMASTER", "CHALLENGER", "UNRANKED"].includes(tier)
    ? `${tier} ${division}`
    : tier;
  const crestLabel = division && !["MASTER", "GRANDMASTER", "CHALLENGER", "UNRANKED"].includes(tier)
    ? division
    : tier.slice(0, 1);

  const hasLp = data.lp !== null && data.lp !== undefined && !Number.isNaN(Number(data.lp));
  const lpBadgeX = 114 + Math.max(120, rankTitle.length * 16.2) + 12;
  const lpBadge = hasLp
    ? `    <g transform="translate(${Math.min(lpBadgeX, 345).toFixed(0)}, 66)">
      <rect x="0" y="0" width="70" height="24" rx="12" fill="${escapeXml(theme.accent)}" fill-opacity="0.15" stroke="${escapeXml(theme.accent)}" stroke-opacity="0.5" stroke-width="1"/>
      <text x="35" y="16" text-anchor="middle" class="mono" font-size="11.5" font-weight="700" fill="${escapeXml(theme.accent)}">${Number(data.lp)} LP</text>
    </g>`
    : "";

  const barWidth = 352;
  let barContent;
  if (total > 0) {
    const gap = wins > 0 && losses > 0 ? 2 : 0;
    const usable = barWidth - gap;
    const winW = (wins / total) * usable;
    const lossW = (losses / total) * usable;
    barContent = `      <rect x="0" y="0" width="${winW.toFixed(1)}" height="12" fill="#2dd4bf"/>
      <rect x="${(winW + gap).toFixed(1)}" y="0" width="${Math.max(0, lossW).toFixed(1)}" height="12" fill="#f85149"/>`;
  } else {
    barContent = `      <rect x="0" y="0" width="${barWidth}" height="12" fill="#30363d"/>`;
  }

  const footerText = data.source === "live"
    ? `Live via Riot API · ${data.updatedAt || ""}`
    : "Last synced snapshot · Refresh RIOT_API_KEY to live-sync";

  const svgContent = `<svg width="850" height="165" viewBox="0 0 850 165" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="League of Legends Ranked Stats: ${escapeXml(rankTitle)}">
  <defs>
    <linearGradient id="lol-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0d1117"/>
      <stop offset="100%" stop-color="#111827"/>
    </linearGradient>
    <linearGradient id="lol-top" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${escapeXml(theme.accent)}"/>
      <stop offset="65%" stop-color="${escapeXml(theme.soft)}" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="${escapeXml(theme.accent)}" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="lol-glow" cx="8%" cy="50%" r="36%">
      <stop offset="0%" stop-color="${escapeXml(theme.accent)}" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="${escapeXml(theme.accent)}" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="lol-clip">
      <rect x="0.5" y="0.5" width="849" height="164" rx="14"/>
    </clipPath>
    <clipPath id="wl-bar-clip">
      <rect x="0" y="0" width="${barWidth}" height="12" rx="6"/>
    </clipPath>
  </defs>

  <style>
    .sans { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif; }
    .mono { font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  </style>

  <g clip-path="url(#lol-clip)">
    <rect x="0" y="0" width="850" height="165" fill="url(#lol-bg)"/>
    <rect x="0" y="0" width="850" height="165" fill="url(#lol-glow)"/>
    <rect x="0" y="0" width="850" height="3" fill="url(#lol-top)"/>
    <rect x="0" y="24" width="4" height="117" rx="2" fill="${escapeXml(theme.accent)}"/>

    <!-- Rank Crest (56x56) -->
    <g transform="translate(66, 82)">
      <polygon points="0,-29 24,-15 24,10 0,29 -24,10 -24,-15"
               fill="${escapeXml(theme.accent)}" fill-opacity="0.12" stroke="${escapeXml(theme.accent)}" stroke-width="1.8"/>
      <polygon points="0,-21 17,-10.5 17,7 0,21 -17,7 -17,-10.5"
               fill="#0d1117" fill-opacity="0.7" stroke="${escapeXml(theme.accent)}" stroke-opacity="0.55" stroke-width="1"/>
      <text x="0" y="5" text-anchor="middle" class="sans" font-size="14" font-weight="800" fill="${escapeXml(theme.accent)}" letter-spacing="0.6">${escapeXml(crestLabel)}</text>
    </g>

    <!-- Left Rank Details -->
    <text x="114" y="52" class="mono" font-size="10.5" font-weight="600" fill="${escapeXml(theme.accent)}" letter-spacing="1.2">LEAGUE OF LEGENDS · ${escapeXml(data.region || "TR1")} · ${escapeXml(queueLabel(data.queue))}</text>
    <text x="114" y="88" class="sans" font-size="28" font-weight="800" fill="#f0f6fc" letter-spacing="-0.4">${escapeXml(rankTitle)}</text>
${lpBadge}
    <text x="114" y="114" class="sans" font-size="12.5" fill="#8b949e">${total} Ranked Games Played</text>

    <!-- Vertical Divider -->
    <line x1="435" y1="28" x2="435" y2="137" stroke="#21262d" stroke-width="1"/>

    <!-- Right Win Rate & Split Bar -->
    <text x="462" y="58" class="sans" font-size="13" font-weight="500" fill="#9ca3af">Win Rate</text>
    <text x="814" y="58" text-anchor="end" class="mono" font-size="24" font-weight="700" fill="${winRateColor}">${winRateText}</text>

    <g transform="translate(462, 74)" clip-path="url(#wl-bar-clip)">
      <rect x="0" y="0" width="${barWidth}" height="12" fill="#21262d"/>
${barContent}
    </g>

    <text x="462" y="108" class="sans" font-size="13" font-weight="700" fill="#2dd4bf">${wins} Wins</text>
    <text x="814" y="108" text-anchor="end" class="sans" font-size="13" font-weight="700" fill="#f85149">${losses} Losses</text>

    <!-- Footer -->
    <text x="814" y="142" text-anchor="end" class="mono" font-size="10" fill="#6e7681">${escapeXml(footerText)}</text>
  </g>

  <rect x="0.5" y="0.5" width="849" height="164" rx="14" fill="none" stroke="#30363d" stroke-width="1"/>
</svg>
`;

  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  fs.writeFileSync(SVG_PATH, svgContent, "utf8");
  console.log("SVG stats updated successfully at", SVG_PATH);
}

async function fetchRiotStats() {
  const accountUrl = `https://tr1.api.riotgames.com/lol/league/v4/entries/by-puuid/${PUUID}`;
  const accountRes = await fetch(accountUrl, {
    headers: { "X-Riot-Token": API_KEY }
  });

  if (accountRes.status === 401 || accountRes.status === 403) {
    return { expired: true, status: accountRes.status };
  }

  const text = await accountRes.text();
  let accountData;
  try {
    accountData = JSON.parse(text);
  } catch (err) {
    throw new Error(`Failed to parse Riot response: ${err.message}. Raw response: ${text}`);
  }

  if (!accountRes.ok) {
    throw new Error(`Riot API returned ${accountRes.status}: ${JSON.stringify(accountData)}`);
  }

  if (!Array.isArray(accountData) || accountData.length === 0) {
    throw new Error(`Unexpected Riot API response shape: expected non-empty array, got ${JSON.stringify(accountData)}`);
  }

  const soloEntry = accountData.find((e) => e.queueType === "RANKED_SOLO_5x5");
  const entry = soloEntry || accountData[0];

  return {
    expired: false,
    data: {
      tier: String(entry.tier || "UNRANKED").toUpperCase(),
      division: entry.rank ? String(entry.rank).toUpperCase() : "",
      lp: typeof entry.leaguePoints === "number" ? entry.leaguePoints : null,
      wins: entry.wins ?? 0,
      losses: entry.losses ?? 0,
      queue: entry.queueType || "RANKED_SOLO_5x5",
      region: "TR1",
      updatedAt: new Date().toISOString().slice(0, 10),
      source: "live"
    }
  };
}

async function main() {
  if (process.argv.includes("--render-snapshot")) {
    const cached = loadCache();
    generateSvg(cached);
    return;
  }

  if (!API_KEY) {
    console.warn("::warning::RIOT_API_KEY is missing or expired; preserving existing assets/stats.svg.");
    return;
  }

  try {
    const result = await fetchRiotStats();
    if (result.expired) {
      console.warn("::warning::RIOT_API_KEY is missing or expired; preserving existing assets/stats.svg.");
      return;
    }
    saveCache(result.data);
    generateSvg(result.data);
  } catch (err) {
    console.error("Failed to update League stats:", err.message || err);
    process.exitCode = 1;
  }
}

main();
