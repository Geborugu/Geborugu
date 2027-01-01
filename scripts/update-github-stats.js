const fs = require("fs");
const path = require("path");

const GRAPHQL_QUERY = `query($login: String!) {
  user(login: $login) {
    createdAt
    followers {
      totalCount
    }
    repositories(privacy: PUBLIC, isFork: false, first: 100) {
      totalCount
      nodes {
        name
        stargazerCount
        forkCount
        languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      totalRepositoryContributions
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
          }
        }
      }
    }
  }
}`;

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatNumber(n) {
  return Number(n || 0).toLocaleString("en-US");
}

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b >= 1024 * 1024) {
    return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (b >= 1024) {
    const kb = b / 1024;
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  }
  return `${b} B`;
}

function formatShortDate(isoDate) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const parts = String(isoDate).split("-");
  if (parts.length !== 3) return String(isoDate);
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  return `${months[m] || ""} ${d}`;
}

function parseInputArg() {
  const args = process.argv.slice(2);
  const idx = args.indexOf("--input");
  if (idx !== -1 && args[idx + 1]) {
    return args[idx + 1];
  }
  return null;
}

async function fetchGraphQLData() {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const username = process.env.GITHUB_USERNAME || "Geborugu";

  if (!token) {
    throw new Error("GITHUB_TOKEN or GH_TOKEN must be set (or pass --input <file.json>).");
  }

  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "Geborugu-Profile-Dashboard"
    },
    body: JSON.stringify({
      query: GRAPHQL_QUERY,
      variables: { login: username }
    })
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub GraphQL API returned ${res.status}: ${body}`);
  }

  const json = await res.json();
  if (json.errors && json.errors.length > 0) {
    throw new Error(`GitHub GraphQL errors: ${JSON.stringify(json.errors)}`);
  }
  return json;
}

function computeStats(payload) {
  const user = payload && payload.data && payload.data.user;
  if (!user) {
    throw new Error("Unexpected GraphQL response: missing data.user");
  }

  const repos = user.repositories || { totalCount: 0, nodes: [] };
  const contrib = user.contributionsCollection || {};
  const calendar = contrib.contributionCalendar || { totalContributions: 0, weeks: [] };

  let totalStars = 0;
  const langMap = new Map();

  for (const repo of repos.nodes || []) {
    totalStars += Number(repo.stargazerCount || 0);
    const edges = (repo.languages && repo.languages.edges) || [];
    for (const edge of edges) {
      const size = Number(edge.size || 0);
      const node = edge.node || {};
      const name = node.name || "Other";
      const color = node.color || "#8b949e";
      if (size <= 0) continue;
      if (!langMap.has(name)) {
        langMap.set(name, { name, color, size: 0 });
      }
      langMap.get(name).size += size;
    }
  }

  const sortedLangs = Array.from(langMap.values()).sort((a, b) => b.size - a.size);
  const totalBytes = sortedLangs.reduce((sum, l) => sum + l.size, 0);

  let topLangs = sortedLangs.slice(0, 5);
  if (sortedLangs.length > 5) {
    const otherSize = sortedLangs.slice(5).reduce((sum, l) => sum + l.size, 0);
    topLangs.push({ name: "Other", color: "#8b949e", size: otherSize });
  }

  const weeks = calendar.weeks || [];
  let peakDay = 0;
  let activeDays = 0;

  for (const week of weeks) {
    for (const day of week.contributionDays || []) {
      const count = Number(day.contributionCount || 0);
      if (count > 0) activeDays += 1;
      if (count > peakDay) peakDay = count;
    }
  }

  const last16Weeks = weeks.slice(-16).map((w) => {
    const days = w.contributionDays || [];
    const total = days.reduce((sum, d) => sum + Number(d.contributionCount || 0), 0);
    const startDate = days[0] ? days[0].date : "";
    const endDate = days[days.length - 1] ? days[days.length - 1].date : startDate;
    return { total, startDate, endDate };
  });

  const sum16w = last16Weeks.reduce((sum, w) => sum + w.total, 0);
  const peakWeek = last16Weeks.reduce((m, w) => Math.max(m, w.total), 0);
  const activeWeeks = last16Weeks.filter((w) => w.total > 0).length;

  return {
    totalContributions: Number(calendar.totalContributions || 0),
    totalCommits: Number(contrib.totalCommitContributions || 0),
    publicRepos: Number(repos.totalCount || 0),
    totalStars,
    peakDay,
    activeDays,
    totalBytes,
    languages: topLangs,
    last16Weeks,
    sum16w,
    peakWeek,
    activeWeeks,
    updatedDate: new Date().toISOString().slice(0, 10)
  };
}

function renderGithubStatsSvg(stats) {
  const kpis = [
    { label: "Contributions (12m)", value: formatNumber(stats.totalContributions), color: "#38bdf8" },
    { label: "Commits (12m)", value: formatNumber(stats.totalCommits), color: "#a371f7" },
    { label: "Public Repos", value: formatNumber(stats.publicRepos), color: "#2dd4bf" },
    { label: "Stars Earned", value: formatNumber(stats.totalStars), color: "#f0883e" },
    { label: "Peak Day", value: formatNumber(stats.peakDay), color: "#3fb950" },
    { label: "Active Days", value: formatNumber(stats.activeDays), color: "#79c0ff" }
  ];

  const kpiSvg = kpis
    .map((kpi, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 32 + col * 190;
      const y = 64 + row * 45;
      return `    <g transform="translate(${x}, ${y})">
      <rect x="0" y="0" width="178" height="38" rx="8" fill="#161b22" stroke="#262c36" stroke-width="1"/>
      <circle cx="13" cy="19" r="3.5" fill="${escapeXml(kpi.color)}"/>
      <text x="25" y="16" class="sans" font-size="10.5" fill="#8b949e">${escapeXml(kpi.label)}</text>
      <text x="25" y="31" class="mono" font-size="14" font-weight="700" fill="#f0f6fc">${escapeXml(kpi.value)}</text>
    </g>`;
    })
    .join("\n");

  const barWidth = 368;
  let barSegments = "";
  if (stats.totalBytes > 0 && stats.languages.length > 0) {
    let cursorX = 0;
    barSegments = stats.languages
      .map((lang, idx) => {
        const isLast = idx === stats.languages.length - 1;
        const w = isLast
          ? Math.max(0, barWidth - cursorX)
          : Math.max(2, (lang.size / stats.totalBytes) * barWidth);
        const seg = `      <rect x="${cursorX.toFixed(1)}" y="0" width="${w.toFixed(1)}" height="12" fill="${escapeXml(lang.color)}"/>`;
        cursorX += w;
        return seg;
      })
      .join("\n");
  } else {
    barSegments = `      <rect x="0" y="0" width="${barWidth}" height="12" fill="#30363d"/>`;
  }

  let legendSvg = "";
  if (stats.languages.length > 0 && stats.totalBytes > 0) {
    legendSvg = stats.languages
      .map((lang, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const x = 450 + col * 190;
        const y = 104 + row * 31;
        const pct = ((lang.size / stats.totalBytes) * 100).toFixed(1);
        return `    <g transform="translate(${x}, ${y})">
      <circle cx="5" cy="7" r="4.5" fill="${escapeXml(lang.color)}"/>
      <text x="16" y="10" class="sans" font-size="12" font-weight="600" fill="#e6edf3">${escapeXml(lang.name)}</text>
      <text x="16" y="23" class="mono" font-size="10.5" fill="#8b949e">${pct}% · ${escapeXml(formatBytes(lang.size))}</text>
    </g>`;
      })
      .join("\n");
  } else {
    legendSvg = `    <text x="450" y="114" class="sans" font-size="12" fill="#8b949e">No public language data yet.</text>`;
  }

  const totalBytesLabel = stats.totalBytes > 0 ? `${formatBytes(stats.totalBytes)} public code` : "Public repositories";

  return `<svg width="850" height="230" viewBox="0 0 850 230" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GitHub Overview and Language Breakdown">
  <defs>
    <linearGradient id="gh-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0d1117"/>
      <stop offset="100%" stop-color="#111827"/>
    </linearGradient>
    <linearGradient id="gh-top" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="50%" stop-color="#2dd4bf"/>
      <stop offset="100%" stop-color="#a371f7"/>
    </linearGradient>
    <clipPath id="gh-clip">
      <rect x="0.5" y="0.5" width="849" height="229" rx="14"/>
    </clipPath>
    <clipPath id="lang-bar-clip">
      <rect x="0" y="0" width="${barWidth}" height="12" rx="6"/>
    </clipPath>
  </defs>

  <style>
    .sans { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif; }
    .mono { font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  </style>

  <g clip-path="url(#gh-clip)">
    <rect x="0" y="0" width="850" height="230" fill="url(#gh-bg)"/>
    <rect x="0" y="0" width="850" height="2.5" fill="url(#gh-top)"/>

    <!-- Left panel header -->
    <text x="32" y="30" class="mono" font-size="10.5" font-weight="600" fill="#38bdf8" letter-spacing="1.2">GITHUB METRICS · PAST 12 MONTHS</text>
    <text x="32" y="51" class="sans" font-size="16" font-weight="700" fill="#f0f6fc">GitHub Overview</text>

    <!-- 2x3 KPI Grid -->
${kpiSvg}

    <!-- Vertical Divider -->
    <line x1="425" y1="24" x2="425" y2="192" stroke="#21262d" stroke-width="1"/>

    <!-- Right panel header -->
    <text x="450" y="30" class="mono" font-size="10.5" font-weight="600" fill="#a371f7" letter-spacing="1.2">PUBLIC REPOSITORIES</text>
    <text x="450" y="51" class="sans" font-size="16" font-weight="700" fill="#f0f6fc">Language Breakdown</text>
    <text x="818" y="51" text-anchor="end" class="mono" font-size="10.5" fill="#8b949e">${escapeXml(totalBytesLabel)}</text>

    <!-- Stacked Horizontal Language Bar -->
    <g transform="translate(450, 68)" clip-path="url(#lang-bar-clip)">
      <rect x="0" y="0" width="${barWidth}" height="12" fill="#21262d"/>
${barSegments}
    </g>

    <!-- Language Legend -->
${legendSvg}

    <!-- Footer -->
    <line x1="32" y1="199" x2="818" y2="199" stroke="#21262d" stroke-width="1"/>
    <text x="32" y="216" class="mono" font-size="10" fill="#6e7681">Source: GitHub GraphQL API (public non-fork repositories)</text>
    <text x="818" y="216" text-anchor="end" class="mono" font-size="10" fill="#6e7681">Auto-synced via GitHub Actions · Updated ${escapeXml(stats.updatedDate)}</text>
  </g>

  <rect x="0.5" y="0.5" width="849" height="229" rx="14" fill="none" stroke="#30363d" stroke-width="1"/>
</svg>
`;
}

function buildSmoothPath(points, yBottom) {
  if (points.length === 0) return { line: "", area: "" };
  if (points.length === 1) {
    const p = points[0];
    return {
      line: `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`,
      area: `M ${p.x.toFixed(1)} ${yBottom.toFixed(1)} L ${p.x.toFixed(1)} ${p.y.toFixed(1)} Z`
    };
  }

  let line = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = (p0.x + p1.x) / 2;
    // Cubic Bezier with horizontal tangents guarantees monotonicity & zero overshoot below 0
    line += ` C ${midX.toFixed(1)} ${p0.y.toFixed(1)}, ${midX.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }

  const first = points[0];
  const last = points[points.length - 1];
  const area = `${line} L ${last.x.toFixed(1)} ${yBottom.toFixed(1)} L ${first.x.toFixed(1)} ${yBottom.toFixed(1)} Z`;
  return { line, area };
}

function renderActivitySvg(stats) {
  const weeks = stats.last16Weeks;
  const xStart = 58;
  const xEnd = 810;
  const yTop = 68;
  const yBottom = 176;
  const plotW = xEnd - xStart;
  const plotH = yBottom - yTop;

  const yMax = Math.max(4, Math.ceil((stats.peakWeek || 0) / 4) * 4);
  const yMid = Math.round(yMax / 2);

  const count = weeks.length;
  const points = weeks.map((w, idx) => {
    const ratioX = count > 1 ? idx / (count - 1) : 0.5;
    const x = xStart + ratioX * plotW;
    const y = yBottom - (w.total / yMax) * plotH;
    return { x, y, total: w.total, startDate: w.startDate, endDate: w.endDate, idx };
  });

  const { line, area } = buildSmoothPath(points, yBottom);

  const gridLines = [
    { val: yMax, y: yTop },
    { val: yMid, y: yTop + plotH / 2 },
    { val: 0, y: yBottom }
  ]
    .map(
      (g) => `    <line x1="${xStart}" y1="${g.y.toFixed(1)}" x2="${xEnd}" y2="${g.y.toFixed(1)}" stroke="#21262d" stroke-width="1" ${g.val === 0 ? "" : 'stroke-dasharray="4 4"'}/>
    <text x="${xStart - 10}" y="${(g.y + 4).toFixed(1)}" text-anchor="end" class="mono" font-size="10.5" fill="#6e7681">${g.val}</text>`
    )
    .join("\n");

  const markers = points
    .map((p) => {
      if (p.total > 0) {
        const labelY = Math.max(yTop - 10, p.y - 10);
        return `    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="6" fill="#38bdf8" fill-opacity="0.18"/>
    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.8" fill="#0d1117" stroke="#38bdf8" stroke-width="2"/>
    <text x="${p.x.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" class="mono" font-size="10.5" font-weight="600" fill="#e6edf3">${p.total}</text>`;
      }
      return `    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2" fill="#30363d"/>`;
    })
    .join("\n");

  const xLabels = points
    .filter((_, idx) => idx === 0 || idx === count - 1 || idx % 3 === 0)
    .map((p) => {
      const anchor = p.idx === 0 ? "start" : p.idx === count - 1 ? "end" : "middle";
      const dateStr = p.idx === count - 1 ? p.endDate || p.startDate : p.startDate;
      return `    <text x="${p.x.toFixed(1)}" y="198" text-anchor="${anchor}" class="mono" font-size="10" fill="#6e7681">${escapeXml(formatShortDate(dateStr))}</text>`;
    })
    .join("\n");

  const summary = `${formatNumber(stats.sum16w)} contributions · ${formatNumber(stats.peakWeek)} peak wk · ${stats.activeWeeks} active ${stats.activeWeeks === 1 ? "wk" : "wks"}`;

  return `<svg width="850" height="225" viewBox="0 0 850 225" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="16-Week Contribution Activity Graph">
  <defs>
    <linearGradient id="act-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0d1117"/>
      <stop offset="100%" stop-color="#111827"/>
    </linearGradient>
    <linearGradient id="act-area" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="act-line" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#a371f7"/>
      <stop offset="50%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#2dd4bf"/>
    </linearGradient>
    <clipPath id="act-clip">
      <rect x="0.5" y="0.5" width="849" height="224" rx="14"/>
    </clipPath>
  </defs>

  <style>
    .sans { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif; }
    .mono { font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  </style>

  <g clip-path="url(#act-clip)">
    <rect x="0" y="0" width="850" height="225" fill="url(#act-bg)"/>
    <rect x="0" y="0" width="850" height="2.5" fill="url(#act-line)"/>

    <!-- Header -->
    <text x="32" y="34" class="sans" font-size="16" font-weight="700" fill="#f0f6fc">Contribution Activity</text>
    <g transform="translate(208, 19)">
      <rect x="0" y="0" width="96" height="20" rx="10" fill="#38bdf8" fill-opacity="0.14" stroke="#38bdf8" stroke-opacity="0.4" stroke-width="1"/>
      <text x="48" y="13.5" text-anchor="middle" class="mono" font-size="9.5" font-weight="600" fill="#79c0ff">Last 16 Weeks</text>
    </g>
    <text x="818" y="34" text-anchor="end" class="mono" font-size="11" fill="#8b949e">${escapeXml(summary)}</text>

    <!-- Grid & Y-axis -->
${gridLines}

    <!-- Area & Smooth Line -->
    <path d="${area}" fill="url(#act-area)"/>
    <path d="${line}" fill="none" stroke="url(#act-line)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>

    <!-- Data Markers & Value Labels -->
${markers}

    <!-- X-axis Labels -->
${xLabels}
  </g>

  <rect x="0.5" y="0.5" width="849" height="224" rx="14" fill="none" stroke="#30363d" stroke-width="1"/>
</svg>
`;
}

async function main() {
  const inputPath = parseInputArg();
  let payload;

  if (inputPath) {
    const raw = fs.readFileSync(path.resolve(inputPath), "utf8");
    payload = JSON.parse(raw);
  } else {
    payload = await fetchGraphQLData();
  }

  const stats = computeStats(payload);
  const assetsDir = path.resolve(__dirname, "..", "assets");
  fs.mkdirSync(assetsDir, { recursive: true });

  const statsOut = path.join(assetsDir, "github-stats.svg");
  const activityOut = path.join(assetsDir, "activity.svg");

  fs.writeFileSync(statsOut, renderGithubStatsSvg(stats), "utf8");
  fs.writeFileSync(activityOut, renderActivitySvg(stats), "utf8");

  console.log(`Generated ${statsOut}`);
  console.log(`Generated ${activityOut}`);
  console.log(
    `Stats: ${stats.totalContributions} contributions, ${stats.totalCommits} commits, ${stats.publicRepos} public repos, ${stats.languages.length} language entries`
  );
}

main().catch((err) => {
  console.error("Failed to update GitHub stats:", err.message || err);
  process.exitCode = 1;
});
