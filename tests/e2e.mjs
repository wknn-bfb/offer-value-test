// 端到端测试：node tests/e2e.mjs
// 依赖：Node 22+（内置 WebSocket/fetch）、本机 Chrome 或 Edge。无需 npm 依赖。
// 可用 TEST_URL=https://... 对线上地址运行同一套测试。
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = path.join(root, "tests", "screenshots");
mkdirSync(shots, { recursive: true });
const url = process.env.TEST_URL || pathToFileURL(path.join(root, "index.html")).href;
const browser = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(existsSync);
const port = 9333;
const profile = path.join(process.env.TEMP || "/tmp", "offer-e2e-profile");
const proc = spawn(browser, [`--remote-debugging-port=${port}`, "--headless=new", "--disable-gpu", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.find((t) => t.type === "page")) break; } catch {}
  await sleep(200);
}
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
const pageErrors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === "Runtime.exceptionThrown") pageErrors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
  return r.result.result.value;
};
const results = []; let failed = 0;
const check = (name, ok, extra = "") => { results.push(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`); if (!ok) failed++; console.log(results.at(-1)); };
const KEEP_SHOTS = new Set(["m390-intro.png", "m390-quiz.png", "m390-result-top.png", "m390-result-bottom.png", "m390-image-modal.png", "v320-quiz.png", "v320-result.png", "v768-quiz.png", "card-sample.png", "card-tie3.png"]);
const shot = async (name) => {
  if (!process.env.KEEP_ALL_SHOTS && !KEEP_SHOTS.has(name)) return;
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  writeFileSync(path.join(shots, name), Buffer.from(r.result.data, "base64"));
};
const setViewport = async (w, h, mobile = true) => {
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile });
  await send("Emulation.setTouchEmulationEnabled", { enabled: mobile });
};
const load = async () => {
  await ev(`window.__reloading = true; 1`).catch(() => {});
  await send("Page.navigate", { url });
  for (let i = 0; i < 100; i++) {
    await sleep(150);
    const ready = await ev(`!window.__reloading && document.readyState === 'complete' && typeof DIMENSIONS !== 'undefined'`).catch(() => false);
    if (ready) { await sleep(350); return; }
  }
  throw new Error(`Page load timeout: ${url}`);
};
const click = (sel, i = 0) => ev(`document.querySelectorAll(${JSON.stringify(sel)})[${i}].click(); 1`);
const overflow = () => ev(`document.documentElement.scrollWidth - window.innerWidth`);
// 逐题作答。前 7 题选择后依赖“自动进入下一题”，最后一题手动点“生成”。
async function answerAll(letters, start = 0) {
  for (let i = start; i < 8; i++) {
    await ev(`document.querySelectorAll('.option')[${"ABCDE".indexOf(letters[i])}].click(); 1`);
    if (i < 7) await sleep(450); else await click("#nextBtn");
  }
}

await send("Page.enable"); await send("Runtime.enable");

// ---------- 1. 全组合评分逻辑（5^8 = 390625） ----------
await setViewport(390, 844);
await load();
const logic = await ev(`(() => {
  const keys = Object.keys(DIMENSIONS); const bad = [];
  let total = 0, ties2 = 0, ties3p = 0, secEmpty = 0;
  const ids = QUESTIONS.map(q => q.id), opts = ["A","B","C","D","E"];
  const idx = new Array(8).fill(0);
  for (let n = 0; n < 390625; n++) {
    let x = n; for (let i = 0; i < 8; i++) { idx[i] = x % 5; x = (x / 5) | 0; }
    state.answers = {}; ids.forEach((q, i) => state.answers[q] = opts[idx[i]]);
    const r = calculateResult(); total++;
    const sum = keys.reduce((s, k) => s + r.counts[k], 0);
    const pctSum = keys.reduce((s, k) => s + r.percentages[k], 0);
    const max = Math.max(...keys.map(k => r.counts[k]));
    if (sum !== 8 || Math.abs(pctSum - 100) > 1e-9) bad.push(["sum", n]);
    if (!r.mainKeys.every(k => r.counts[k] === max) || r.mainKeys.length !== keys.filter(k => r.counts[k] === max).length) bad.push(["main", n]);
    if (r.sorted.some((k, i) => i && r.counts[r.sorted[i-1]] < r.counts[k])) bad.push(["sort", n]);
    if (r.mainKeys.length === 2) ties2++; else if (r.mainKeys.length > 2) ties3p++;
    if (!r.secondaryKeys.length) secEmpty++;
    if (bad.length > 5) break;
  }
  state.answers = {};
  return { total, bad, ties2, ties3p, secEmpty };
})()`);
check("全部 390625 种答案组合：计数合计为 8、占比合计 100%、排序正确、并列正确", logic.bad.length === 0 && logic.total === 390625, JSON.stringify(logic));
writeFileSync(path.join(root, "tests", "logic-summary.json"), JSON.stringify(logic, null, 2));

// ---------- 2. 手工路径 ----------
await load();
check("入口页显示、开始按钮存在", await ev(`document.getElementById('introScreen').classList.contains('active') && !!document.getElementById('startBtn')`));
check("统计代码已配置且在线上协议自动注入 hm.js", await ev(`Array.isArray(window._hmt) && (location.protocol.startsWith('http') ? !![...document.scripts].find(s => s.src.includes('hm.baidu.com/hm.js?a45a8b97ff5c03806d41832a97eff166')) : true)`));
await shot("m390-intro.png");
await click("#startBtn"); await sleep(500);
check("进入第 1 题，下一题按钮初始为禁用", await ev(`document.getElementById('nextBtn').disabled && document.getElementById('questionNumber').textContent.includes('01 / 08')`));
await shot("m390-quiz.png");
await ev(`document.querySelectorAll('.option')[2].click(); 1`);
check("选择后选项高亮且下一题可用", await ev(`!document.getElementById('nextBtn').disabled && document.querySelectorAll('.option.selected').length === 1`));
await sleep(450);
check("选择后自动进入第 2 题", await ev(`document.getElementById('questionNumber').textContent.includes('02 / 08')`));
await click("#prevBtn"); await sleep(50);
check("上一题返回并保留第 1 题答案", await ev(`document.getElementById('questionNumber').textContent.includes('01 / 08') && document.querySelectorAll('.option')[2].classList.contains('selected')`));
await ev(`document.querySelectorAll('.option')[0].click(); 1`);
check("修改答案后仍只有一个选中项", await ev(`document.querySelectorAll('.option.selected').length === 1 && state.answers.Q01 === 'A'`));
await click("#nextBtn"); await sleep(450); // 手动点击与自动跳转同时发生，不应重复跳题
check("手动点下一题与自动跳转不会重复跳题（应停在第 2 题）", await ev(`document.getElementById('questionNumber').textContent.includes('02 / 08')`));
await answerAll("ADBABBDE", 1);
await sleep(900);
check("答完 8 题自动进入结果页", await ev(`document.getElementById('resultScreen').classList.contains('active')`));
const expectedCounts = await ev(`(() => { const a = "ADBABBDE"; const c = {wealth:0,freedom:0,growth:0,stability:0,life:0}; QUESTIONS.forEach((q,i) => c[SCORE_MAP[q.id][a[i]]]++); return c; })()`);
const actualCounts = await ev(`currentResult.counts`);
check("已知答案序列 ADBABBDE 的计数与评分映射一致", JSON.stringify(expectedCounts) === JSON.stringify(actualCounts), JSON.stringify(actualCounts));
const rows = await ev(`[...document.querySelectorAll('.dimension-percent')].map(e => e.textContent).join(',')`);
const barWidths = await ev(`[...document.querySelectorAll('.dimension-fill')].map(e => e.style.width).join(',')`);
check("结果页五个维度都展示百分比与真实比例进度条", rows.split(",").length === 5 && barWidths.split(",").length === 5, rows + " | " + barWidths);
check("手机宽度 390 无横向溢出（结果页）", (await overflow()) <= 0, String(await overflow()));
await ev(`window.scrollTo(0,0)`); await sleep(200); await shot("m390-result-top.png");
await ev(`window.scrollTo(0, document.body.scrollHeight)`); await sleep(300); await shot("m390-result-bottom.png");

// ---------- 3. 分享图片 / 弹层 / 分享兜底 ----------
const canvasInfo = await ev(`(() => { const c = drawResultCanvas(); const d = c.toDataURL('image/png'); return {w:c.width,h:c.height,len:d.length}; })()`);
check("PNG 卡片可生成", canvasInfo.w === 1080 && canvasInfo.len > 20000, JSON.stringify(canvasInfo));
writeFileSync(path.join(shots, "card-sample.png"), Buffer.from((await ev(`drawResultCanvas().toDataURL('image/png')`)).split(",")[1], "base64"));
check("分享文字包含排序结果", (await ev(`buildShareText()`)).includes("%"));
await click("#saveBtn"); await sleep(400);
check("点击保存图片：弹层显示图片并提示长按保存", await ev(`document.getElementById('imageModal').classList.contains('show') && document.getElementById('modalImg').src.startsWith('data:image/png') && document.getElementById('modalImg').naturalWidth === 1080`));
await shot("m390-image-modal.png");
await click("#modalClose"); await sleep(50);
check("关闭图片弹层", await ev(`!document.getElementById('imageModal').classList.contains('show')`));
await ev(`Object.defineProperty(navigator, 'share', {value: undefined, configurable: true}); Object.defineProperty(navigator, 'clipboard', {value: {writeText: () => Promise.reject(new Error('denied'))}, configurable: true}); document.execCommand = () => false; 1`);
await click("#shareBtn"); await sleep(300);
check("分享：share/clipboard/execCommand 全部不可用时弹出文字兜底", await ev(`document.getElementById('textModal').classList.contains('show') && document.getElementById('modalText').value.includes('%')`));
await click("#textClose");
await ev(`Object.defineProperty(navigator, 'clipboard', {value: {writeText: () => Promise.resolve()}, configurable: true}); 1`);
await click("#shareBtn"); await sleep(300);
check("分享：clipboard 可用时提示已复制", (await ev(`document.getElementById('toast').textContent`)).includes("已复制"));

// ---------- 4. 重新测试 ----------
await click("#restartBtn"); await sleep(100);
check("重新测试：回到第 1 题且答案已清空", await ev(`document.getElementById('quizScreen').classList.contains('active') && Object.keys(state.answers).length === 0 && document.getElementById('questionNumber').textContent.includes('01 / 08')`));

// ---------- 5. 并列场景 ----------
await load(); await click("#startBtn");
await answerAll("AAAAAAAA"); await sleep(900);
check("极端路径（全选 A）生成结果页不报错", await ev(`document.getElementById('resultScreen').classList.contains('active')`));
await load(); await click("#startBtn");
const pick = await ev(`QUESTIONS.map((q,i) => { const want = i < 4 ? 'growth' : 'freedom'; return Object.entries(SCORE_MAP[q.id]).find(([o,k]) => k === want)[0]; }).join('')`);
await answerAll(pick); await sleep(900);
const tie2 = await ev(`document.getElementById('resultHero').innerText`);
check("2 项并列：标题含“×”且并列文案出现", tie2.includes("×") && tie2.includes("并列"), tie2.replace(/\n/g, " | "));
check("并列时两个维度百分比均为 50%", (await ev(`[...document.querySelectorAll('.dimension-percent')].map(e=>e.textContent).join(',')`)).startsWith("50%,50%"));
await shot("m390-result-tie2.png");
// 五项接近全并列的情形（2,2,2,1,1）
await load(); await click("#startBtn");
const want = ["growth","freedom","wealth","life","stability","wealth","growth","freedom"];
await answerAll(await ev(`QUESTIONS.map((q,i) => Object.entries(SCORE_MAP[q.id]).find(([o,k]) => k === ${JSON.stringify(want)}[i])[0]).join('')`)); await sleep(900);
check("三项并列：显示“多项价值并列主导”", (await ev(`document.getElementById('resultHero').innerText`)).includes("多项价值并列主导"));
const cardUrl = await ev(`drawResultCanvas().toDataURL('image/png')`);
writeFileSync(path.join(shots, "card-tie3.png"), Buffer.from(cardUrl.split(",")[1], "base64"));

// ---------- 5b. 退出测试（两次点击确认） ----------
await load(); await click("#startBtn"); await sleep(100);
await click("#exitBtn");
check("退出：第一次点击只提示确认，不退出", await ev(`document.getElementById('quizScreen').classList.contains('active') && document.getElementById('exitBtn').textContent.includes('再点一次')`));
await click("#exitBtn");
check("退出：第二次点击回到入口页", await ev(`document.getElementById('introScreen').classList.contains('active')`));

// ---------- 6. 多尺寸适配 ----------
const sizes = [[320, 568, true], [360, 640, true], [375, 667, true], [390, 844, true], [414, 896, true], [768, 1024, true], [1280, 800, false]];
for (const [w, h, mobile] of sizes) {
  await setViewport(w, h, mobile); await load();
  const o1 = await overflow(); await shot(`v${w}-intro.png`);
  await click("#startBtn"); await sleep(500);
  const o2 = await overflow(); await shot(`v${w}-quiz.png`);
  const optionsVisible = await ev(`(() => { const r = document.querySelectorAll('.option')[0].getBoundingClientRect(); return r.top < window.innerHeight - 40; })()`);
  const btnOK = await ev(`document.getElementById('nextBtn').getBoundingClientRect().height >= 44`);
  await answerAll("ABCDEABC"); await sleep(800);
  const o3 = await overflow(); await shot(`v${w}-result.png`);
  check(`视口 ${w}×${h}：无横向溢出、第 1 个选项首屏可见、按钮高度 ≥ 44px`, o1 <= 0 && o2 <= 0 && o3 <= 0 && btnOK && optionsVisible, `溢出 ${o1},${o2},${o3}；首选项可见=${optionsVisible}`);
}

check("整个测试过程中页面无未捕获 JS 异常", pageErrors.length === 0, pageErrors.slice(0, 2).join(" | "));
writeFileSync(path.join(root, "tests", "e2e-output.txt"), `测试目标：${url}\n` + results.join("\n") + `\n\n失败数：${failed}\n`, "utf8");
console.log(failed ? `\n${failed} 项失败` : "\n全部通过");
ws.close(); proc.kill();
process.exit(failed ? 1 : 0);
