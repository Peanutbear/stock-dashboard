import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import sharp from "sharp";

const BASE = process.env.DASHBOARD_URL || "http://localhost:3000";
const PREVIEW = process.argv.includes("--preview");
const FONT = "Microsoft YaHei, PingFang SC, sans-serif";
const FEISHU = "https://open.feishu.cn/open-apis";

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function esc(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function yi(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return (value / 1e8).toFixed(digits);
}

function signedYi(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value > 0 ? "+" : ""}${(value / 1e8).toFixed(digits)}`;
}

function truncate(name, max = 11) {
  return name.length > max ? `${name.slice(0, max)}…` : name;
}

function text(x, y, content, size, fill, weight = 400, anchor = "start") {
  return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(content)}</text>`;
}

function card(x, y, w, h) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="#121B2E" stroke="#22304A" stroke-width="1.5"/>`;
}

function kpi(x, y, label, value, sub, tone) {
  return [
    card(x, y, 234, 132),
    text(x + 20, y + 36, label, 19, "#8B9BB4"),
    text(x + 20, y + 82, value, 30, tone, 700),
    text(x + 20, y + 112, sub, 17, "#6E7F99"),
  ].join("");
}

function renderReport(data) {
  const { estimate, flow, items, intradaySignal } = data;
  const W = 1080;
  const H = 1240;
  const M = 48;

  const score = intradaySignal?.score ?? 0;
  const ratio = 0.5;
  const estimatedValue = estimate.institutionValue * ratio;

  const withToday = items
    .filter((item) => item.market === "SH")
    .map((item) => ({ item, today: item.series.at(-1)?.netAmount ?? null }))
    .filter((entry) => entry.today !== null);

  const inflow = [...withToday]
    .filter((entry) => entry.today > 0)
    .sort((a, b) => b.today - a.today)
    .slice(0, 5);
  const outflow = [...withToday]
    .filter((entry) => entry.today < 0)
    .sort((a, b) => a.today - b.today)
    .slice(0, 5);
  const triggered = (intradaySignal?.items ?? [])
    .filter((item) => item.score > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3);

  const colW = (W - M * 2 - 16) / 2;
  const tableY = 360;
  const rowH = 44;

  function table(x, title, color, rows, empty) {
    const parts = [card(x, tableY, colW, 320), text(x + 20, tableY + 38, title, 24, color, 700)];
    parts.push(text(x + 20, tableY + 78, "ETF", 17, "#8B9BB4"));
    parts.push(text(x + colW - 130, tableY + 78, "今日(亿)", 17, "#8B9BB4", 400, "end"));
    parts.push(text(x + colW - 20, tableY + 78, "近5日(亿)", 17, "#8B9BB4", 400, "end"));

    if (rows.length === 0) {
      parts.push(text(x + 20, tableY + 130, empty, 20, "#6E7F99"));
      return parts.join("");
    }

    rows.forEach((row, index) => {
      const y = tableY + 118 + index * rowH;
      parts.push(text(x + 20, y, truncate(row.item.name), 20, "#D6E0EE"));
      parts.push(
        text(
          x + colW - 130,
          y,
          signedYi(row.today),
          20,
          row.today >= 0 ? "#F87171" : "#4ADE80",
          600,
          "end",
        ),
      );
      const net5 = row.item.net5;
      parts.push(
        text(
          x + colW - 20,
          y,
          net5 === null ? "—" : signedYi(net5),
          20,
          net5 !== null && net5 >= 0 ? "#F87171" : "#4ADE80",
          600,
          "end",
        ),
      );
    });
    return parts.join("");
  }

  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="#0B1220"/>
    ${text(M, 68, "宽基 ETF 申赎与国家队持仓日报", 40, "#F1F5F9", 700)}
    ${text(M, 108, `数据日期 ${estimate.asOfDate ?? "—"} · 沪市份额日频 / 深市最新快照`, 19, "#8B9BB4")}
    ${text(W - M, 68, "资金与筹码看板", 20, "#4F9CF9", 600, "end")}
    ${text(W - M, 100, "仅供研究，不构成投资建议", 16, "#5B6B84", 400, "end")}

    ${kpi(M, 150, "估算国家队持仓市值", `${yi(estimatedValue, 2)} 亿`, `假设比例 ${(ratio * 100).toFixed(1)}%`, "#F1F5F9")}
    ${kpi(M + 250, 150, "今日沪市净申购", `${signedYi(flow.todayNet, 2)} 亿`, flow.todayNet >= 0 ? "正值 = 净申购（进场）" : "负值 = 净赎回", flow.todayNet >= 0 ? "#F87171" : "#4ADE80")}
    ${kpi(M + 500, 150, "近20日沪市净申购", `${signedYi(flow.net20, 2)} 亿`, `流入 ${flow.inflowDays20} 天 / 流出 ${flow.outflowDays20} 天`, flow.net20 >= 0 ? "#F87171" : "#4ADE80")}
    ${kpi(M + 750, 150, "宽基 ETF 池规模", `${yi(estimate.totalValue, 0)} 亿`, `${items.length} 只 · 覆盖机构 ${estimate.coveredEtfs} 只`, "#E2E8F0")}

    ${table(M, "申购 TOP5（今日净申购）", "#F87171", inflow, "今日无净申购标的")}
    ${table(M + colW + 16, "赎回 TOP5（今日净赎回）", "#4ADE80", outflow, "今日无净赎回标的")}

    ${card(M, 720, W - M * 2, 250)}
    ${text(M + 20, 758, "ETF 分时密集大单信号", 24, "#F1F5F9", 700)}
    ${text(
      W - M - 20,
      756,
      intradaySignal
        ? `强度 ${(score * 100).toFixed(1)}/100 · 触发 ${intradaySignal.triggeredCount}/${intradaySignal.totalCount} 只 · 触发规模占比 ${(intradaySignal.coveredWeight * 100).toFixed(1)}% · 仅展示`
        : "分时数据不可用",
      18,
      "#8B9BB4",
      400,
      "end",
    )}
    ${text(M + 20, 802, "按 17 只宽基 ETF 当日分时成交额、以最新规模加权；触发 = 分钟成交额 ≥ 3 倍中位数且连续 ≥3 分钟放大。", 17, "#6E7F99")}
    ${
      triggered.length === 0
        ? text(M + 20, 872, "当日未触发密集大单", 20, "#6E7F99")
        : triggered
            .map((item, index) => {
              const y = 858 + index * 42;
              return [
                text(M + 20, y, `· ${truncate(item.name, 16)}`, 20, "#D6E0EE"),
                text(
                  W - M - 20,
                  y,
                  `强度 ${(item.score * 100).toFixed(0)} · 密集 ${item.denseMinutes} 分钟 · 规模 ${yi(item.weight, 0)} 亿`,
                  18,
                  item.score >= 0.67 ? "#F87171" : "#94A3B8",
                  400,
                  "end",
                ),
              ].join("");
            })
            .join("")
    }

    ${text(M, 1042, "口径说明", 20, "#94A3B8", 700)}
    ${text(M, 1080, "1. 沪市 ETF 份额取自交易所日频披露，净申购金额 ≈ 份额变化 × 当日收盘价；深市仅有最新快照，不参与今日排名。", 16, "#6E7F99")}
    ${text(M, 1110, "2. 国家队持仓 = Σ(总份额 × 机构持有比例 × 假设比例) × 收盘价；机构比例为季报口径，假设比例默认 50%。", 16, "#6E7F99")}
    ${text(M, 1140, "3. 分时信号以成交额突增代理大单，非逐笔委托数据；估算值不代表真实持仓，仅供参考。", 16, "#6E7F99")}
  </svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function isUp() {
  try {
    const res = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await isUp()) return true;
  log("本地服务未运行，尝试启动…");
  spawn("cmd", ["/c", "npm run dev"], {
    cwd: process.cwd(),
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  }).unref();
  for (let i = 0; i < 60; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    if (await isUp()) return true;
  }
  return false;
}

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`返回非 JSON：${text.slice(0, 120)}`);
  }
}

async function sendFeishu(png) {
  const appId = (process.env.FEISHU_APP_ID || "").trim();
  const appSecret = (process.env.FEISHU_APP_SECRET || "").trim();
  const chatId = (process.env.FEISHU_CHAT_ID || "").trim();
  if (!appId || !appSecret || !chatId) {
    throw new Error("未配置 FEISHU_APP_ID / FEISHU_APP_SECRET / FEISHU_CHAT_ID");
  }

  const tokenRes = await fetch(`${FEISHU}/auth/v3/tenant_access_token/internal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
    signal: AbortSignal.timeout(15000),
  });
  const tokenJson = await readJson(tokenRes);
  const token = tokenJson.tenant_access_token || tokenJson?.data?.tenant_access_token;
  if (tokenJson.code !== 0 || !token) throw new Error(`飞书鉴权失败：${tokenJson.msg ?? tokenRes.status}`);

  const form = new FormData();
  form.append("image_type", "message");
  form.append("image", new Blob([new Uint8Array(png)], { type: "image/png" }), "daily-report.png");
  const uploadRes = await fetch(`${FEISHU}/im/v1/images`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const uploadJson = await readJson(uploadRes);
  const imageKey = uploadJson?.data?.image_key;
  if (uploadJson.code !== 0 || !imageKey) throw new Error(`飞书图片上传失败：${uploadJson.msg ?? uploadRes.status}`);

  const sendRes = await fetch(`${FEISHU}/im/v1/messages?receive_id_type=chat_id`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      receive_id: chatId,
      msg_type: "image",
      content: JSON.stringify({ image_key: imageKey }),
    }),
    signal: AbortSignal.timeout(15000),
  });
  const sendJson = await readJson(sendRes);
  if (sendJson.code !== 0) throw new Error(`飞书消息发送失败：${sendJson.msg ?? sendRes.status}`);
  return sendJson?.data?.message_id ?? null;
}

async function main() {
  if (!(await ensureServer())) throw new Error("本地服务启动失败");

  const res = await fetch(`${BASE}/api/etf-shares`, { signal: AbortSignal.timeout(180000) });
  const json = await readJson(res);
  if (!json.ok) throw new Error(`数据获取失败：${json.error?.message ?? res.status}`);

  const png = await renderReport(json.data);
  mkdirSync(path.join(process.cwd(), ".data"), { recursive: true });
  const file = path.join(process.cwd(), ".data", "daily-report.png");
  writeFileSync(file, png);
  log(`图片已生成：${file}（${Math.round(png.length / 1024)} KB，数据日期 ${json.data.estimate.asOfDate}）`);

  if (PREVIEW) {
    log("预览模式，未推送飞书");
    return;
  }

  const messageId = await sendFeishu(png);
  log(`已推送飞书，message_id=${messageId ?? "—"}`);
}

main().catch((error) => {
  console.error(new Date().toISOString(), "推送失败：", error.message);
  process.exit(1);
});
