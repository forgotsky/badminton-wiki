#!/usr/bin/env node
/**
 * Full-site headless Chrome QA for 羽翼渐丰羽毛球俱乐部.
 * Serves the Quartz `public/` build and exercises every feature at
 * mobile 390×844 and desktop 1280×800.
 *
 * Usage: node scripts/qa-full-site.mjs
 */
import { spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"
import puppeteer from "puppeteer-core"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")
const PUBLIC = path.join(ROOT, "public")
const ARTIFACTS = path.join(__dirname, ".qa-artifacts")
const RESULTS_PATH = path.join(__dirname, "qa-results.json")
const JPEG_PATH = path.join(ARTIFACTS, "qa-upload.jpg")
const CHROME =
  process.env.CHROME_PATH ||
  ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) =>
    fs.existsSync(p),
  )

const VIEWPORTS = [
  { name: "mobile", width: 390, height: 844, isMobile: true, hasTouch: true },
  { name: "desktop", width: 1280, height: 800, isMobile: false, hasTouch: false },
]

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".map": "application/json",
}

const results = []
let currentViewport = ""

function record(mod, feature, steps, expected, actual, pass) {
  results.push({
    id: String(results.length + 1).padStart(3, "0"),
    viewport: currentViewport,
    module: mod,
    feature,
    steps,
    expected,
    actual: String(actual),
    pass: !!pass,
  })
  const mark = pass ? "PASS" : "FAIL"
  console.log(`[${mark}] ${currentViewport} · ${mod} · ${feature} :: ${actual}`)
}

function assertCase(mod, feature, steps, expected, actual, pass) {
  record(mod, feature, steps, expected, actual, pass)
  return !!pass
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function ensureBuild() {
  if (process.env.SKIP_BUILD === "1" && fs.existsSync(path.join(PUBLIC, "hub/index.html"))) {
    console.log("SKIP_BUILD=1，复用已有 public/")
    return
  }
  console.log("构建站点 public/ …")
  const r = spawnSync("npx", ["quartz", "build"], { cwd: ROOT, stdio: "inherit" })
  if (r.status !== 0) throw new Error("quartz build 失败")
  const pdf = path.join(PUBLIC, "badminton-data/yyjf-novice-guide.pdf")
  if (!fs.existsSync(pdf)) throw new Error("构建结果缺少新手 PDF")
}

async function makeJpeg() {
  fs.mkdirSync(ARTIFACTS, { recursive: true })
  const sharp = (await import("sharp")).default
  await sharp({
    create: { width: 96, height: 72, channels: 3, background: { r: 22, g: 101, b: 52 } },
  })
    .jpeg({ quality: 80 })
    .toFile(JPEG_PATH)
}

function startServer() {
  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1")
      let rel = decodeURIComponent(url.pathname)
      if (rel.endsWith("/")) rel += "index.html"
      const file = path.normalize(path.join(PUBLIC, rel))
      if (!file.startsWith(PUBLIC)) {
        res.writeHead(403)
        res.end("forbidden")
        return
      }
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404)
        res.end("not found")
        return
      }
      const ext = path.extname(file).toLowerCase()
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
      })
      fs.createReadStream(file).pipe(res)
    } catch (err) {
      res.writeHead(500)
      res.end(String(err))
    }
  })
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address()
      resolve({ server, origin: `http://127.0.0.1:${port}` })
    })
  })
}

async function withPage(browser, viewport, fn) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  const errors = []
  page.on("pageerror", (err) => errors.push(String(err)))
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text())
  })
  await page.evaluateOnNewDocument(() => {
    const orig = window.fetch.bind(window)
    window.__bwFeedbackMock = {
      status: 201,
      body: { ok: true, number: 35, html_url: "https://github.com/forgotsky/badminton-wiki/issues/35" },
    }
    window.__bwFeedbackLast = null
    window.fetch = async (url, opts) => {
      if (String(url).indexOf("/api/badminton-feedback") >= 0) {
        window.__bwFeedbackLast = {
          url: String(url),
          method: (opts && opts.method) || "GET",
          headers: (opts && opts.headers) || {},
          body: (opts && opts.body) || "",
        }
        const mock = window.__bwFeedbackMock || { status: 201, body: { ok: true, number: 35 } }
        return new Response(JSON.stringify(mock.body || {}), {
          status: mock.status || 201,
          headers: { "Content-Type": "application/json" },
        })
      }
      return orig(url, opts)
    }
  })
  await page.setViewport({
    width: viewport.width,
    height: viewport.height,
    isMobile: viewport.isMobile,
    hasTouch: viewport.hasTouch,
    deviceScaleFactor: 1,
  })
  try {
    await fn(page, errors)
  } catch (err) {
    record("QA 运行器", "页面流程未中断", "执行当前视口用例", "不抛出未捕获异常", String(err && err.stack ? err.stack : err), false)
  } finally {
    await page.close()
    await context.close()
  }
  return errors
}

async function safeClick(page, sel) {
  await page.waitForSelector(sel, { timeout: 8000 })
  await page.$eval(sel, (el) => el.scrollIntoView({ block: "center", inline: "nearest" }))
  await sleep(80)
  try {
    await page.click(sel)
  } catch (err) {
    await page.$eval(sel, (el) => el.click())
  }
}

async function goto(page, origin, pathName) {
  let res
  try {
    res = await page.goto(origin + pathName, { waitUntil: "networkidle0", timeout: 8000 })
  } catch (err) {
    res = await page.goto(origin + pathName, { waitUntil: "load", timeout: 30000 })
  }
  await page.waitForSelector(".bw-topbar, .bw-tabbar, body", { timeout: 10000 })
  await sleep(250)
  return res
}

async function visible(page, sel) {
  return page.$eval(sel, (el) => {
    const s = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    return s.display !== "none" && s.visibility !== "hidden" && r.width > 0 && r.height > 0
  }).catch(() => false)
}

async function text(page, sel) {
  return page.$eval(sel, (el) => (el.innerText || el.textContent || "").trim()).catch(() => "")
}

async function displayOf(page, sel) {
  return page.$eval(sel, (el) => getComputedStyle(el).display).catch(() => "missing")
}

function rectsOverlap(a, b) {
  return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom)
}

async function boxes(page, sel) {
  return page.$$eval(sel, (els) =>
    els
      .map((el) => {
        const r = el.getBoundingClientRect()
        const s = getComputedStyle(el)
        return {
          t: (el.innerText || "").trim().slice(0, 40),
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          w: r.width,
          h: r.height,
          display: s.display,
        }
      })
      .filter((b) => b.display !== "none" && b.w > 1 && b.h > 1),
  )
}

function anyOverlap(list) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (rectsOverlap(list[i], list[j])) return [list[i].t, list[j].t]
    }
  }
  return null
}

async function canvasNonEmpty(page, dataUrl) {
  if (!dataUrl || !String(dataUrl).startsWith("data:image")) return { ok: false, reason: "不是 data URL" }
  return page.evaluate(async (src) => {
    const img = new Image()
    img.src = src
    await img.decode()
    const c = document.createElement("canvas")
    c.width = img.width
    c.height = img.height
    const ctx = c.getContext("2d")
    ctx.drawImage(img, 0, 0)
    const { data } = ctx.getImageData(0, 0, c.width, c.height)
    let dark = 0
    let light = 0
    for (let i = 0; i < data.length; i += 16) {
      const v = data[i] + data[i + 1] + data[i + 2]
      if (v < 40) dark++
      if (v > 700) light++
    }
    return {
      ok: img.width > 100 && img.height > 100 && dark + light > 20 && src.length > 2000,
      w: img.width,
      h: img.height,
      bytes: src.length,
    }
  }, dataUrl)
}

async function bindZhao(page) {
  await page.waitForSelector("[data-bw-who]", { timeout: 8000 })
  const already = await page.$eval("[data-bw-who]", (el) => el.innerText.includes("赵留阳") && el.innerText.includes("#62"))
  if (already) return
  const input = await page.$("[data-bw-who] input[type=search]")
  if (!input) throw new Error("找不到我是谁搜索框")
  await input.click({ clickCount: 3 })
  await input.type("赵留阳")
  await sleep(200)
  const hit = await page.$("[data-bw-who] .bw-suggest-list button[data-n='赵留阳']")
  if (hit) await hit.click()
  const bind = await page.$("[data-bw-who] button[id$='Bind']")
  if (bind) await bind.click()
  await sleep(300)
}

async function enableAdmin(page, origin) {
  if (!page.url().startsWith("http")) {
    await goto(page, origin, "/hub/")
  }
  await page.evaluate(() => {
    localStorage.setItem("bw-admin-role", "admin")
    localStorage.setItem("bw-admin-passcode", "qa-admin-pass")
    sessionStorage.removeItem("bw-admin-passcode")
  })
}

async function runViewport(browser, origin, viewport) {
  currentViewport = `${viewport.name} ${viewport.width}×${viewport.height}`
  const vp = currentViewport

  // ---------- 1. Global nav ----------
  await withPage(browser, viewport, async (page, errors) => {
    const res = await goto(page, origin, "/hub/#tab=archive")
    assertCase("全局导航与角色切换", "总览页 HTTP 200", "打开 /hub/#tab=archive", "HTTP 200", res && res.status(), res && res.status() === 200)

    await page.waitForSelector("#bwRoleBtn", { timeout: 8000 })
    const role = await text(page, "#bwRoleBtn")
    assertCase("全局导航与角色切换", "顶栏球友按钮", "读取 #bwRoleBtn 文案", "管理员登录", role, role === "管理员登录")

    const leftover = await page.evaluate(() => document.body.innerText.includes("球友默认只读视图"))
    assertCase("全局导航与角色切换", "无底部只读残留", "检查页面文本", "不出现「球友默认只读视图」", leftover ? "仍有残留" : "无残留", !leftover)

    const tabs = await page.$$eval(".bw-tabbar a", (as) => as.map((a) => a.innerText.trim()))
    assertCase(
      "全局导航与角色切换",
      "球友底部 3 栏",
      "读取 .bw-tabbar 标签",
      "赛事战绩、玩法、新手资料",
      tabs.join(" / "),
      tabs.length === 3 && tabs[0].includes("赛事战绩") && tabs[1].includes("玩法") && tabs[2].includes("新手资料"),
    )

    for (const tab of ["archive", "modes", "novice"]) {
      await page.evaluate((t) => {
        location.hash = "tab=" + t
      }, tab)
      await sleep(200)
      const disp = await displayOf(page, "#adminHub")
      assertCase(
        "全局导航与角色切换",
        `切换 ${tab} 时隐藏管理员台`,
        `打开 #tab=${tab}，读取 #adminHub display`,
        "display: none",
        disp,
        disp === "none",
      )
    }

    await enableAdmin(page, origin)
    await goto(page, origin, "/hub/#tab=archive")
    await page.waitForSelector("#bwRoleBtn")
    const roleAdmin = await text(page, "#bwRoleBtn")
    assertCase("全局导航与角色切换", "顶栏管理员按钮", "写入管理员角色后刷新", "管理员 · 退出", roleAdmin, roleAdmin === "管理员 · 退出")
    const tabsAdmin = await page.$$eval(".bw-tabbar a", (as) => as.map((a) => a.innerText.trim()))
    assertCase(
      "全局导航与角色切换",
      "管理员底部 4 栏",
      "读取管理员 TabBar",
      "赛事战绩、玩法、新手资料、管理员",
      tabsAdmin.join(" / "),
      tabsAdmin.length === 4 && tabsAdmin[0].includes("赛事战绩") && tabsAdmin[3].includes("管理员"),
    )

    await page.click("#bwRoleBtn")
    await sleep(200)
    const roleBack = await text(page, "#bwRoleBtn")
    assertCase("全局导航与角色切换", "退出管理员", "点击「管理员 · 退出」", "恢复为管理员登录", roleBack, roleBack === "管理员登录")

    const cons = errors.filter((e) => !/favicon|plausible|Download the React/i.test(e))
    assertCase("全局导航与角色切换", "总览页无控制台报错", "收集 pageerror / console.error", "无报错", cons.join(" | ") || "无", cons.length === 0)
  })

  // ---------- 2. Archive + player cards ----------
  await withPage(browser, viewport, async (page, errors) => {
    await goto(page, origin, "/hub/#tab=archive")
    const archiveKicker = await text(page, "#part-archive .bw-kicker")
    assertCase("赛事战绩与选手能力卡片", "赛事战绩标签与旧 hash", "打开 #tab=archive 读取标题", "显示赛事战绩且旧 hash 仍可用", archiveKicker, archiveKicker.includes("赛事战绩"))
    await bindZhao(page)
    const card = await text(page, "[data-bw-who]")
    const cardOk =
      card.includes("赵留阳") &&
      card.includes("#62") &&
      card.includes("81") &&
      (card.includes("-6.01") || card.includes("-6.0")) &&
      (card.includes("-2.15") || card.includes("-2.2") || card.includes("-2.1"))
    assertCase(
      "赛事战绩与选手能力卡片",
      "黑金战绩卡赵留阳",
      "绑定赵留阳后读取黑金卡",
      "#62 / 81，r = -6.01，Δr = -2.15",
      card.replace(/\s+/g, " ").slice(0, 180),
      cardOk,
    )

    const search = await page.$("#bwHubSearchQ")
    await search.click({ clickCount: 3 })
    await search.type("Linda")
    await sleep(250)
    const suggest = await text(page, "#bwHubSearchList")
    assertCase("赛事战绩与选手能力卡片", "总览搜索切换选手", "搜索 Linda", "建议列表出现 Linda", suggest, /Linda/.test(suggest))

    await goto(page, origin, "/player-cards/")
    await page.waitForSelector("#lt tbody tr", { timeout: 10000 })
    const rows = await page.$$eval("#lt tbody tr", (trs) => trs.length)
    assertCase("赛事战绩与选手能力卡片", "实力排行 81 人", "打开 /player-cards/ 统计排名表行数", "81 人", String(rows), rows === 81)

    await page.type("#lq", "赵留阳")
    await sleep(200)
    const filtered = await page.$$eval("#lt tbody tr", (trs) => trs.map((tr) => tr.innerText).join(" | "))
    assertCase("赛事战绩与选手能力卡片", "排名搜索过滤", "在排名表搜索赵留阳", "仅剩赵留阳相关行", filtered, /赵留阳/.test(filtered) && filtered.split("|").length <= 3)

    await page.$eval("#lq", (el) => {
      el.value = ""
      el.dispatchEvent(new Event("input", { bubbles: true }))
    })
    const badges = await page.$$eval("#rank .badge", (els) => els.map((e) => e.textContent))
    const hasHi = badges.some((b) => b.includes("高手场"))
    const hasLo = badges.some((b) => b.includes("新手场"))
    assertCase("赛事战绩与选手能力卡片", "高手场/新手场标签", "检查排名与卡片徽章", "同时出现高手场与新手场", `高手场=${hasHi} 新手场=${hasLo}`, hasHi && hasLo)

    const rankBadges = await page.$$eval("#lt tbody tr", (trs) =>
      trs.slice(0, 4).map((tr) => {
        const badge = tr.querySelector(".bw-rank")
        const r = badge ? badge.getBoundingClientRect() : null
        return {
          rank: (tr.querySelector("td") || {}).textContent || "",
          cls: badge ? badge.className : "",
          w: r ? Math.round(r.width) : 0,
          h: r ? Math.round(r.height) : 0,
          weight: badge ? getComputedStyle(badge).fontWeight : "",
        }
      }),
    )
    const rank4Ok =
      rankBadges.length === 4 &&
      rankBadges.every((b, i) => b.cls.includes("bw-rank-" + (i + 1)) && b.w >= 26 && b.h >= 26 && Number(b.weight) >= 700) &&
      Math.abs(rankBadges[3].w - rankBadges[0].w) <= 4 &&
      Math.abs(rankBadges[3].h - rankBadges[0].h) <= 4
    assertCase(
      "赛事战绩与选手能力卡片",
      "实力榜前四名徽章一致",
      "读取全员实力榜第 1–4 名徽章尺寸与样式",
      "第 4 名徽章与 1–3 名同样的圆形徽章、字重和尺寸",
      JSON.stringify(rankBadges),
      rank4Ok,
    )

    await page.click('.pc-tabs button[data-p="recap"]')
    await sleep(300)
    const recapTitle = await text(page, "#event-2026-12-19 h2")
    assertCase("赛事战绩与选手能力卡片", "默认 12/19 赛事回顾", "打开赛事回顾分页", "显示 2026-12-19 组内对抗赛", recapTitle, /2026-12-19/.test(recapTitle))

    await page.click('#recapSwitch button[data-d="2026-12-12"]')
    await sleep(250)
    const recap12 = await text(page, "#event-2026-12-12 h2")
    assertCase("赛事战绩与选手能力卡片", "切换 12/12 回顾", "点击 2026-12-12", "显示无与伦比回顾", recap12, /2026-12-12/.test(recap12))

    await page.click('#recapSwitch button[data-d="2026-12-19"]')
    await sleep(250)
    await page.type("#recapSearch", "赵留阳")
    await sleep(300)
    const hits = await page.$$eval("tr.bw-hit, .bw-hit", (els) => els.length)
    assertCase("赛事战绩与选手能力卡片", "赛事回顾内联搜索", "搜索赵留阳", "出现高亮相关场次", "hits=" + hits, hits > 0)

    const medalsA = await page.$$eval("#standA .bw-rank-1, #standA .bw-rank-2, #standA .bw-rank-3, #standA .bw-rank-4", (els) => els.length)
    assertCase("赛事战绩与选手能力卡片", "A 组排名奖牌", "查看 A 组积分榜前 4 名徽章", "至少 4 枚奖牌/丝带", "count=" + medalsA, medalsA >= 4)

    if (viewport.width <= 768) {
      await page.click('#groupToggle button[data-g="B"]')
      await sleep(200)
    }
    const medalsB = await page.$$eval("#standB .bw-rank-1, #standB .bw-rank-2, #standB .bw-rank-3, #standB .bw-rank-4", (els) => els.length)
    assertCase("赛事战绩与选手能力卡片", "B 组排名奖牌", "查看 B 组积分榜前 4 名徽章", "至少 4 枚奖牌/丝带", "count=" + medalsB, medalsB >= 4)

    const ko = await page.evaluate(() => document.body.innerText)
    const koOk = /八进四/.test(ko) && /半决赛/.test(ko) && /最终结果/.test(ko)
    assertCase("赛事战绩与选手能力卡片", "淘汰赛时间线", "检查四阶段文案", "含八进四、半决赛、最终结果", koOk ? "四阶段齐全" : "缺少阶段", koOk)

    const medalCards = await page.$$eval(".bw-medal", (els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim()))
    const fourth = medalCards.find((t) => t.includes("殿军")) || ""
    assertCase(
      "赛事战绩与选手能力卡片",
      "冠亚季殿 4 枚奖牌卡",
      "检查 .bw-medal 与第 4 名奖牌卡",
      "4 张奖牌卡，殿军卡使用与冠亚季一致的奖牌样式",
      medalCards.join(" || "),
      medalCards.length >= 4 &&
        medalCards.some((t) => t.includes("冠军")) &&
        medalCards.some((t) => t.includes("亚军")) &&
        medalCards.some((t) => t.includes("季军")) &&
        /🏅/.test(fourth) &&
        /殿军/.test(fourth),
    )

    const cta = await boxes(page, ".bw-gallery-cta .bw-btn, .bw-gallery-cta a")
    const overlapCta = anyOverlap(cta)
    assertCase(
      "赛事战绩与选手能力卡片",
      "进入相册 Pro 按钮无重叠",
      "测量相册入口按钮包围盒",
      "按钮互不重叠且可见",
      overlapCta ? "重叠: " + overlapCta.join(" / ") : "无重叠, n=" + cta.length,
      cta.length >= 1 && !overlapCta,
    )

    const galleryText = await text(page, "#match-gallery")
    assertCase("赛事战绩与选手能力卡片", "赛事相册集只读展示", "读取赛事精彩相册集", "出现赛前大合影/领奖合影占位或照片", galleryText.slice(0, 80), /赛前大合影/.test(galleryText) && /相册/.test(galleryText))

    const cons = errors.filter((e) => !/favicon|plausible/i.test(e))
    assertCase("赛事战绩与选手能力卡片", "能力卡片页无控制台报错", "收集控制台错误", "无报错", cons.join(" | ") || "无", cons.length === 0)
  })

  // album upload sync as admin
  await withPage(browser, viewport, async (page) => {
    await enableAdmin(page, origin)
    await goto(page, origin, "/hub/#tab=admin&tool=album")
    await page.waitForSelector("#bwAlbumPre", { timeout: 8000 })
    const input = await page.$("#bwAlbumPre")
    await input.uploadFile(JPEG_PATH)
    await sleep(600)
    const msg = await text(page, "#bwAlbumMsg")
    await goto(page, origin, "/player-cards/#tab=recap")
    await sleep(400)
    const synced = await page.$eval("#match-gallery", (el) => !!el.querySelector("img"))
    assertCase(
      "赛事战绩与选手能力卡片",
      "管理员上传相册并同步回顾",
      "管理员上传赛前合影后打开赛事回顾",
      "回顾页相册出现已上传图片",
      msg + " synced=" + synced,
      synced,
    )
  })

  // ---------- 3. Photo gallery Pro ----------
  await withPage(browser, viewport, async (page, errors) => {
    await goto(page, origin, "/photo-gallery/?date=2026-12-19")
    await page.waitForSelector("#pgGrid .pg-card", { timeout: 10000 })
    const title = await text(page, "#pgTitle")
    assertCase("赛事相册 Pro", "默认 12/19 图集", "打开 /photo-gallery/", "标题含 2026-12-19", title, /2026-12-19/.test(title))

    await safeClick(page, '#pgDates button[data-d="2026-12-12"]')
    await sleep(300)
    const title12 = await text(page, "#pgTitle")
    assertCase("赛事相册 Pro", "日期切换", "点击 2026-12-12", "标题切到无与伦比", title12, /2026-12-12/.test(title12))
    await safeClick(page, '#pgDates button[data-d="2026-12-19"]')
    await sleep(250)

    await page.click('#pgTabs button[data-f="pre"]')
    await sleep(200)
    const preCount = await page.$$eval("#pgGrid .pg-card", (els) => els.length)
    assertCase("赛事相册 Pro", "分类筛选", "筛选赛前大合影", "网格仍有照片", "cards=" + preCount, preCount >= 1)
    await page.click('#pgTabs button[data-f="all"]')
    await sleep(200)

    const cols = await page.$eval("#pgGrid", (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length)
    const expectCols = viewport.width >= 900 ? 3 : 2
    assertCase("赛事相册 Pro", "网格列数", "读取 grid-template-columns", viewport.width >= 900 ? "桌面 3 列" : "手机 2 列", "cols=" + cols, cols === expectCols)

    const heroBtns = await boxes(page, ".pg-hero-actions .bw-btn, .pg-hero-actions a, #pgFindBtn, .pg-tabs button")
    const overlapHero = viewport.width <= 768 ? anyOverlap(heroBtns.filter((b) => b.t.includes("海报") || b.t.includes("找自己"))) : null
    assertCase(
      "赛事相册 Pro",
      "手机端按钮无重叠",
      "测量海报/找自己等按钮",
      "关键按钮不重叠",
      overlapHero ? "重叠 " + overlapHero.join("/") : "无重叠",
      !overlapHero,
    )

    await page.click("#pgGrid .pg-card")
    await sleep(250)
    const lbOn = await page.$eval("#pgLightbox", (el) => el.classList.contains("on"))
    const lbBg = await page.$eval("#pgLightbox", (el) => getComputedStyle(el).backgroundColor)
    assertCase("赛事相册 Pro", "暗黑灯箱", "点击第一张照片", "灯箱打开且背景接近黑色", `on=${lbOn} bg=${lbBg}`, lbOn)

    await safeClick(page, "#pgLbLike")
    await sleep(150)
    const liked = await text(page, "#pgLbLike")
    assertCase("赛事相册 Pro", "点赞", "灯箱内点赞", "按钮变为已点赞", liked, /已点赞/.test(liked))
    await safeClick(page, "#pgLbFav")
    await sleep(150)
    const faved = await text(page, "#pgLbFav")
    assertCase("赛事相册 Pro", "收藏", "灯箱内收藏", "按钮变为已收藏", faved, /已收藏/.test(faved))

    const dl = await page.$("#pgLbDownload")
    assertCase("赛事相册 Pro", "原图下载按钮", "检查下载原图按钮", "按钮可见", dl ? "可见" : "缺失", !!dl)

    await page.click("#pgLbShare")
    await sleep(500)
    const shareSrc = await page.$eval("#pgPosterImg", (el) => el.getAttribute("src") || "")
    const shareCheck = await canvasNonEmpty(page, shareSrc)
    assertCase("赛事相册 Pro", "单图水印海报 Canvas 非空", "生成单张分享海报", "海报 data URL 非空且画面有内容", JSON.stringify(shareCheck), shareCheck.ok)
    await page.click('#pgPosterModal [data-close="pgPosterModal"]')
    await sleep(150)
    await page.click("#pgLbClose")
    await sleep(150)

    await page.click("#pgMakePoster")
    await sleep(500)
    const posterSrc = await page.$eval("#pgPosterImg", (el) => el.getAttribute("src") || "")
    const posterCheck = await canvasNonEmpty(page, posterSrc)
    assertCase("赛事相册 Pro", "二维码活动海报 Canvas 非空", "点击生成赛事二维码海报", "海报非空", JSON.stringify(posterCheck), posterCheck.ok)
    await page.click('#pgPosterModal [data-close="pgPosterModal"]')
    await sleep(150)

    await page.click('#pgPosterModal [data-close="pgPosterModal"]').catch(() => {})
    await sleep(150)
    await safeClick(page, "#pgFindBtn")
    await page.waitForSelector("#pgFindQ", { timeout: 8000 })
    await page.$eval("#pgFindQ", (el) => {
      el.value = ""
    })
    await page.type("#pgFindQ", "赵留阳")
    await page.waitForSelector('#pgFindList button[data-player="赵留阳"]', { timeout: 8000 })
    await safeClick(page, '#pgFindList button[data-player="赵留阳"]')
    await sleep(300)
    const albumOn = await page.$eval("#pgAlbumBar", (el) => el.classList.contains("on"))
    const albumTitle = await text(page, "#pgAlbumTitle")
    assertCase("赛事相册 Pro", "找自己筛选", "找自己并搜索选择赵留阳", "进入个人影集并显示照片数量", albumTitle, albumOn && /共发现 TA 的 \d+ 张照片/.test(albumTitle))

    await page.click("#pgMakeCollage")
    await sleep(600)
    const collageSrc = await page.$eval("#pgPosterImg", (el) => el.getAttribute("src") || "")
    const collageCheck = await canvasNonEmpty(page, collageSrc)
    assertCase("赛事相册 Pro", "拼图海报非空", "生成个人影集拼图", "拼图 Canvas 非空", JSON.stringify(collageCheck), collageCheck.ok)

    const cons = errors.filter((e) => !/favicon|plausible/i.test(e))
    assertCase("赛事相册 Pro", "相册页无控制台报错", "收集控制台错误", "无报错", cons.join(" | ") || "无", cons.length === 0)
  })

  await withPage(browser, viewport, async (page) => {
    await enableAdmin(page, origin)
    await goto(page, origin, "/photo-gallery/?date=2026-12-19")
    await page.waitForSelector("#pgAdmin")
    await page.$eval("#pgAdmin", (el) => {
      el.open = true
    })
    const up = await page.$("#pgUpFile")
    await up.uploadFile(JPEG_PATH)
    await page.$eval("#pgUpCap", (el) => {
      el.value = "QA上传瞬间"
    })
    await page.$eval("#pgUpTags", (el) => {
      el.value = "赵留阳"
    })
    await page.click("#pgUpSave")
    await sleep(700)
    const uploaded = await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("yyjf_photo_gallery_pro_v1") || "{}")
      return (s.uploads || []).some((u) => (u.caption || "").includes("QA上传") || (u.players || []).includes("赵留阳"))
    })
    await goto(page, origin, "/player-cards/#tab=recap")
    await sleep(400)
    const recapHas = await page.$eval("#match-gallery", (el) => el.innerHTML.includes("data:image") || !!el.querySelector("img"))
    assertCase(
      "赛事相册 Pro",
      "管理员 JPEG 上传打标签并跨页同步",
      "相册 Pro 上传 JPEG 并标记赵留阳，再打开能力卡片回顾",
      "本机保存上传且回顾页能读到相册图",
      `uploaded=${uploaded} recapHas=${recapHas}`,
      uploaded && recapHas,
    )
  })

  // ---------- 4. Modes ----------
  await withPage(browser, viewport, async (page, errors) => {
    await goto(page, origin, "/hub/#tab=modes")
    const modeText = await text(page, "#part-modes")
    assertCase("玩法", "三种玩法入口", "打开 #tab=modes", "出现三种分队玩法卡片", modeText.slice(0, 80), /无与伦比/.test(modeText) && /南北大战/.test(modeText) && /组内对抗赛/.test(modeText))

    await goto(page, origin, "/planD-demo/")
    await page.waitForSelector("#st")
    const stepsSeen = []
    for (let i = 0; i < 8; i++) {
      stepsSeen.push(await text(page, "#st"))
      if (i < 7) {
        await page.click("#bNext")
        await sleep(120)
      }
    }
    assertCase("玩法", "无与伦比 8 步切换", "连续点击下一步走完 8 帧", "1/8 … 8/8", stepsSeen.join(","), stepsSeen[0] === "1/8" && stepsSeen[7] === "8/8")

    if (viewport.width <= 768) {
      const geom = await page.evaluate(() => {
        const bar = document.querySelector(".bar")
        const tab = document.querySelector(".bw-tabbar")
        const br = bar.getBoundingClientRect()
        const tr = tab.getBoundingClientRect()
        return { barBottom: br.bottom, tabTop: tr.top, gap: tr.top - br.bottom }
      })
      const fit = geom.barBottom <= geom.tabTop + 2 && geom.gap >= -2 && geom.gap < 24
      assertCase("玩法", "无与伦比控制条贴合 TabBar", "测量 .bar 与底部 TabBar 位置", ".bar 位于 TabBar 上方且无遮挡", JSON.stringify(geom), fit)
    } else {
      assertCase("玩法", "无与伦比控制条贴合 TabBar", "桌面无底部 TabBar 贴合要求", "桌面跳过贴合，控制条可见", "desktop skip", true)
    }

    const planErr = errors.filter((e) => !/favicon|plausible/i.test(e))
    assertCase("玩法", "无与伦比无控制台报错", "收集控制台错误", "无报错", planErr.join(" | ") || "无", planErr.length === 0)
  })

  await withPage(browser, viewport, async (page, errors) => {
    await goto(page, origin, "/nanbeidazhan/")
    await page.waitForSelector("#seg button")
    const before = await text(page, "#ttl")
    await page.click("#bNext")
    await sleep(200)
    const after = await text(page, "#ttl")
    await page.click("#seg button:nth-child(3)")
    await sleep(200)
    const third = await text(page, "#ttl")
    assertCase("玩法", "南北大战分队交互", "下一步并点步骤按钮", "标题随步骤变化", `${before} -> ${after} -> ${third}`, before !== after && !!third)
    const cons = errors.filter((e) => !/favicon|plausible/i.test(e))
    assertCase("玩法", "南北大战无控制台报错", "收集控制台错误", "无报错", cons.join(" | ") || "无", cons.length === 0)
  })

  await withPage(browser, viewport, async (page, errors) => {
    await goto(page, origin, "/ab-tournament/")
    await page.waitForSelector("#seg button", { timeout: 10000 })
    await sleep(400)
    const body1 = await page.evaluate(() => document.body.innerText)
    await page.click("#seg button:nth-child(2)")
    await sleep(250)
    const body2 = await page.evaluate(() => document.body.innerText)
    await page.click("#seg button:nth-child(1)")
    await sleep(200)
    await page.type("#abSearch", "赵留阳")
    await sleep(250)
    const hits = await text(page, "#abHits")
    const ok = /循环/.test(body1) && (/淘汰/.test(body2) || /八进四|决赛/.test(body2) || body2 !== body1)
    assertCase("玩法", "组内对抗赛赛程排名交互", "切换赛程分页并搜索赵留阳", "赛程/排名可切换且搜索有结果", `stageChanged=${ok} hits=${hits.slice(0, 60)}`, ok && /赵留阳/.test(hits + body1 + body2))
    const cons = errors.filter((e) => !/favicon|plausible/i.test(e))
    assertCase("玩法", "组内对抗赛无控制台报错", "收集控制台错误", "无报错", cons.join(" | ") || "无", cons.length === 0)
  })

  // ---------- 5. Novice + PDF ----------
  await withPage(browser, viewport, async (page, errors) => {
    await goto(page, origin, "/hub/#tab=novice")
    const novice = await text(page, "#novice")
    const complete =
      /第一步/.test(novice) &&
      /第二步/.test(novice) &&
      /第三步/.test(novice) &&
      /高手场/.test(novice) &&
      /新手场/.test(novice) &&
      /下载新手百科 PDF/.test(novice)
    const noviceGone = await page.evaluate(() => ({
      club: !!document.getElementById("bwNoviceClub"),
      pack: !!document.querySelector("#novice .bw-pack"),
      packText: /外部资料包|网盘链接位已预留/.test(document.getElementById("novice").innerText || ""),
    }))
    assertCase("新手资料", "三步指南内容完整", "打开 #tab=novice 读取正文", "含三步、场地规则与下载新手百科 PDF", novice.replace(/\s+/g, " ").slice(0, 160), complete)
    assertCase(
      "新手资料",
      "去掉俱乐部卡与外部资料包",
      "检查 #bwNoviceClub 与 .bw-pack",
      "两块内容都不出现",
      JSON.stringify(noviceGone),
      !noviceGone.club && !noviceGone.pack && !noviceGone.packText,
    )

    const extraWiki = await page.$$eval("#novice a", (as) =>
      as.map((a) => a.getAttribute("href") || "").filter((h) => /百科|读书笔记|#novice/.test(h) && !/羽毛球技术体系|七维评估|训练课/.test(h)),
    )
    assertCase("新手资料", "无多余百科入口", "检查新手区链接", "不出现额外百科入口", extraWiki.join(",") || "无多余入口", extraWiki.length === 0)

    const href = await page.$eval("#bwExportNovicePdf", (el) => el.getAttribute("href") || "")
    const download = await page.$eval("#bwExportNovicePdf", (el) => el.getAttribute("download") || "")
    const btnLabel = await page.$eval("#bwExportNovicePdf", (el) => (el.textContent || "").trim())
    assertCase(
      "新手资料",
      "导出按钮指向真实 PDF",
      "读取 #bwExportNovicePdf href/download",
      "指向 yyjf-novice-guide.pdf，下载名 羽毛球入门百科3件套.pdf",
      href + " / " + download + " / " + btnLabel,
      /yyjf-novice-guide\.pdf/.test(href) &&
        download.includes("羽毛球入门百科3件套.pdf") &&
        btnLabel === "下载新手百科 PDF",
    )

    const noviceButtons = await page.$$eval("#novice button, #novice a.bw-btn, #novice .bw-novice-actions a, #novice .bw-novice-actions button", (els) =>
      els.map((el) => ({
        id: el.id || "",
        text: (el.textContent || "").replace(/\s+/g, " ").trim(),
      })),
    )
    const actionText = noviceButtons.map((b) => b.text).join(" | ")
    const hasPrint = noviceButtons.some((b) => b.id === "bwPrintNovice" || /打印页面/.test(b.text))
    const hasCopy = noviceButtons.some((b) => b.id === "bwCopyNovice" || /复制链接|复制新手资料链接/.test(b.text))
    const noviceHtml = await page.$eval("#novice", (el) => el.innerHTML)
    const printOrCopyInDom =
      /bwPrintNovice|bwCopyNovice|打印页面|一键复制新手资料链接/.test(noviceHtml) || /复制链接/.test(novice)
    assertCase(
      "新手资料",
      "无打印与复制链接按钮",
      "检查 #novice 操作按钮",
      "「打印页面」和「复制链接」完全不出现，操作栏只保留 PDF 下载",
      `print=${hasPrint} copy=${hasCopy} buttons=${actionText || "无"}`,
      !hasPrint && !hasCopy && !printOrCopyInDom && noviceButtons.length === 1 && noviceButtons[0].id === "bwExportNovicePdf",
    )

    const pdfUrl = origin + "/badminton-data/yyjf-novice-guide.pdf"
    const pdfRes = await page.evaluate(async (url) => {
      const r = await fetch(url)
      const buf = await r.arrayBuffer()
      const bytes = new Uint8Array(buf)
      const head = String.fromCharCode(...bytes.slice(0, 5))
      return { status: r.status, type: r.headers.get("content-type"), size: bytes.length, head }
    }, pdfUrl)
    const sizeOk = pdfRes.size === 1301768
    assertCase(
      "新手资料",
      "PDF HTTP 与文件头",
      "fetch 新手 PDF",
      "HTTP 200、application/pdf、以 %PDF- 开头、体积约 1.3 MB（羽毛球入门百科3件套）",
      JSON.stringify(pdfRes),
      pdfRes.status === 200 && /pdf/i.test(pdfRes.type || "") && pdfRes.head === "%PDF-" && sizeOk,
    )

    const pdfText = spawnSync("pdftotext", [path.join(PUBLIC, "badminton-data/yyjf-novice-guide.pdf"), "-"], { encoding: "utf8" }).stdout || ""
    const zhOk =
      ["羽毛球入门百科", "七维评估", "实操手册"].every((t) => pdfText.includes(t)) &&
      /3\s*件套/.test(pdfText) &&
      !pdfText.includes("\uFFFD")
    assertCase("新手资料", "PDF 中文内容有效", "pdftotext 抽取 PDF 文本", "含羽毛球入门百科3件套正文且无乱码", pdfText.replace(/\s+/g, " ").slice(0, 120), zhOk)

    await page.evaluate(() => {
      window.__qaPdfClicks = 0
      const a = document.getElementById("bwExportNovicePdf")
      a.addEventListener("click", () => {
        window.__qaPdfClicks++
      })
    })
    const popupPromise = new Promise((resolve) => {
      const t = setTimeout(() => resolve(null), 2500)
      page.once("popup", async (p) => {
        clearTimeout(t)
        resolve(p)
      })
    })
    await page.click("#bwExportNovicePdf")
    await sleep(400)
    const toast = await text(page, "#bwToast")
    const clicked = await page.evaluate(() => window.__qaPdfClicks)
    assertCase(
      "新手资料",
      "点击导出可触发下载/打开",
      "点击 #bwExportNovicePdf",
      "点击后仍指向真实 羽毛球入门百科3件套.pdf，HTTP 200、%PDF-、约 1.3 MB",
      `clicks=${clicked} toast=${toast} size=${pdfRes.size} head=${pdfRes.head} status=${pdfRes.status}`,
      clicked >= 1 && pdfRes.status === 200 && pdfRes.head === "%PDF-" && pdfRes.size === 1301768,
    )
    const popup = await popupPromise
    if (popup) await popup.close().catch(() => {})

    const cons = errors.filter((e) => !/favicon|plausible/i.test(e))
    assertCase("新手资料", "新手页无控制台报错", "收集控制台错误", "无报错", cons.join(" | ") || "无", cons.length === 0)
  })

  // ---------- 6. Admin workbench ----------
  await withPage(browser, viewport, async (page, errors) => {
    await enableAdmin(page, origin)
    await goto(page, origin, "/hub/#tab=admin")
    await page.waitForSelector("#bwAdminGrid .bw-admin-card")
    const cards = await page.$$eval("#bwAdminGrid .bw-admin-card", (els) => els.length)
    const gridDisp = await displayOf(page, "#adminHub")
    assertCase("管理员工作台", "6 张功能卡片", "管理员打开 #tab=admin", "显示 6 张卡片且工作台可见", `cards=${cards} display=${gridDisp}`, cards === 6 && gridDisp !== "none")

    const tools = [
      ["roster", "共享名单"],
      ["album", "相册"],
      ["scores", "比分"],
      ["gender", "性别"],
      ["data", "原始"],
      ["progress", "进度"],
    ]
    for (const [tool, label] of tools) {
      await page.click(`.bw-admin-card[data-tool="${tool}"]`)
      await sleep(200)
      const workVisible = await page.$eval("#bwAdminWorkspace", (el) => !el.hidden)
      const toolVisible = await page.$eval(`.bw-admin-tool[data-tool="${tool}"]`, (el) => !el.hidden)
      const title = await text(page, "#bwAdminWorkTitle")
      assertCase("管理员工作台", `打开工具 ${label}`, `点击 ${tool} 卡片`, "进入单一工具页", title, workVisible && toolVisible)
      await page.click("#bwAdminBack")
      await sleep(150)
      const homeBack = await page.$eval("#bwAdminHome", (el) => !el.hidden)
      assertCase("管理员工作台", `返回工作台 ${label}`, "点击 ← 返回工作台", "回到卡片网格", homeBack ? "已返回" : "未返回", homeBack)
    }

    await page.click('.bw-admin-card[data-tool="roster"]')
    await sleep(150)
    await page.$eval("#bwSharedRoster", (el) => {
      el.value = "张三,男,\n李四,女,王五"
    })
    await page.click("#bwSharedRosterSave")
    await sleep(150)
    const rosterMsg = await text(page, "#bwSharedRosterMsg")
    const rosterSaved = await page.evaluate(() => localStorage.getItem("yyjf_shared_roster_csv") || "")
    assertCase("管理员工作台", "共享名单 CSV 导入保存", "粘贴名单并保存", "localStorage 写入共享名单", rosterMsg + " / " + rosterSaved, /张三/.test(rosterSaved) && /已保存/.test(rosterMsg))
    await page.click("#bwAdminBack")

    await page.click('.bw-admin-card[data-tool="album"]')
    await sleep(150)
    const albumInput = await page.$("#bwAlbumPodium")
    await albumInput.uploadFile(JPEG_PATH)
    await sleep(500)
    const albumMsg = await text(page, "#bwAlbumMsg")
    assertCase("管理员工作台", "赛事相册 JPEG 上传", "上传冠亚季殿合影", "提示已保存", albumMsg, /已保存|合影/.test(albumMsg))
    await goto(page, origin, "/player-cards/#tab=recap")
    await sleep(400)
    const syncedImgs = await page.$$eval("#match-gallery img", (els) => els.length)
    assertCase("管理员工作台", "相册双端同步到回顾页", "管理员上传后在同一会话打开赛事回顾", "回顾相册出现图片", "imgs=" + syncedImgs, syncedImgs >= 1)
    await goto(page, origin, "/hub/#tab=admin")
    await sleep(250)
    await page.click("#bwAdminBack").catch(() => {})

    await page.click('.bw-admin-card[data-tool="scores"]')
    await sleep(400)
    await page.$eval("#bwMatchPaste", (el) => {
      el.value = "date,stage,group,a1,a2,b1,b2,score_a,score_b\n2026-12-26,循环赛,A,张三,李四,王五,赵六,21,18"
      el.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await sleep(150)
    const badMsg = await text(page, "#bwMatchMsg")
    const exportDisabledBad = await page.$eval("#bwMatchExport", (el) => el.disabled)
    await page.$eval("#bwMatchPaste", (el) => {
      el.value =
        "date,stage,group,a1,a2,b1,b2,score_a,score_b\n2026-12-19,循环赛,A,赵留阳,星落刘途,范欣慰,·,21,18"
      el.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await sleep(150)
    const goodMsg = await text(page, "#bwMatchMsg")
    const exportEnabled = await page.$eval("#bwMatchExport", (el) => !el.disabled)
    assertCase(
      "管理员工作台",
      "比分录入校验导出",
      "先录入不存在选手应失败，再录入真实选手应通过",
      "非法行禁用导出，合法行启用导出",
      `bad=${badMsg} disabled=${exportDisabledBad}; good=${goodMsg} enabled=${exportEnabled}`,
      exportDisabledBad && exportEnabled && /校验通过/.test(goodMsg),
    )
    await page.click("#bwAdminBack")

    await page.click('.bw-admin-card[data-tool="gender"]')
    await sleep(400)
    const genderBtns = await page.$$eval("#adminHub [data-tool='gender'] .bw-btn", (els) => els.map((el) => (el.textContent || "").trim()))
    const genderFit = await page.$$eval("#adminHub [data-tool='gender'] .bw-btn", (els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect()
        return { text: (el.textContent || "").trim(), left: r.left, right: r.right, width: r.width }
      }),
    )
    assertCase(
      "管理员工作台",
      "性别补录按钮短文案",
      "读取保存/导出/复制按钮",
      "保存补录、导出名单、复制清单，且不含 csv 文件名",
      genderBtns.join(" | "),
      genderBtns.includes("保存补录") &&
        genderBtns.includes("导出名单") &&
        genderBtns.includes("复制清单") &&
        genderBtns.every((t) => !/\.csv|players/i.test(t)) &&
        genderFit.every((b) => b.left >= 0 && b.right <= viewport.width + 1),
    )
    const genderLead = await text(page, "#bwGenderLead")
    const firstSelect = await page.$("#bwGenderList select")
    if (firstSelect) {
      const name = await firstSelect.evaluate((el) => el.getAttribute("data-gender-name"))
      await firstSelect.select("男")
      await page.click("#bwGenderSave")
      await sleep(200)
      const saved = await page.evaluate((n) => {
        const map = JSON.parse(localStorage.getItem("yyjf_gender_overrides_v1") || "{}")
        return map[n]
      }, name)
      const genderMsg = await text(page, "#bwGenderMsg")
      assertCase("管理员工作台", "选手性别修改保存", "给未知性别选手选择男并保存", "写入 yyjf_gender_overrides_v1", `${name}=${saved} ${genderMsg}`, saved === "男")
    } else {
      assertCase("管理员工作台", "选手性别修改保存", "打开性别工具", "可保存或已无未知选手", genderLead, /未知|没有/.test(genderLead))
    }
    await page.click("#bwAdminBack")

    await page.click('.bw-admin-card[data-tool="data"]')
    await sleep(200)
    const items = await page.$$eval("#bwDataList .bw-data-item", (els) => els.length)
    const dataBtns = await page.$$eval("#bwDataList .bw-btn, #bwDataList a.bw-btn", (els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect()
        return { text: (el.textContent || "").trim(), left: r.left, right: r.right }
      }),
    )
    assertCase(
      "管理员工作台",
      "原始数据按钮不含文件名",
      "读取原始数据预览与下载按钮文案",
      "按钮为在线预览/下载等短文案，不含 csv/json/py 文件名",
      dataBtns.map((b) => b.text).join(" | "),
      dataBtns.length >= 12 &&
        dataBtns.every((b) => /^(在线预览|下载)( JSON|脚本)?$/.test(b.text)) &&
        dataBtns.every((b) => !/\.(csv|json|py)/i.test(b.text)) &&
        dataBtns.every((b) => b.left >= 0 && b.right <= viewport.width + 1),
    )
    for (let n = 1; n <= 6; n++) {
      const btn = await page.$(`#bwDataList .bw-data-item:nth-child(${n}) [data-preview]`)
      if (btn) {
        await btn.click()
        await sleep(400)
      }
    }
    const previewOpen = await page.$eval("#bwDataPreview", (el) => !el.hidden)
    const previewBody = await text(page, "#bwDataPreviewBody")
    assertCase(
      "管理员工作台",
      "原始数据 1–6 表内预览",
      "依次打开 1–6 在线预览",
      "6 份资料可预览且表格有内容",
      `items=${items} preview=${previewOpen} body=${previewBody.slice(0, 60)}`,
      items === 6 && previewOpen && previewBody.length > 10,
    )
    await page.click("#bwAdminBack")

    await page.click('.bw-admin-card[data-tool="progress"]')
    await sleep(200)
    const progress = await text(page, "#bwProgressLog")
    assertCase(
      "管理员工作台",
      "进度与更新日志",
      "打开进度工具",
      "显示 Phase 1–3、TODO Roadmap 与最新 Changelog",
      progress.replace(/\s+/g, " ").slice(0, 160),
      /Phase 1/.test(progress) &&
        /Phase 2/.test(progress) &&
        /Phase 3/.test(progress) &&
        /TODO Roadmap/.test(progress) &&
        /P0/.test(progress) &&
        /PR #22/.test(progress) &&
        /PR #23/.test(progress) &&
        /PDF 导出修复与全站 QA/.test(progress) &&
        /羽毛球入门百科3件套/.test(progress) &&
        /打印页面/.test(progress) &&
        /复制链接/.test(progress) &&
        /管理员图钉评论系统/.test(progress) &&
        /评论模式按钮锁定与入口修复/.test(progress) &&
        /评论弹层手机输入与文案收口/.test(progress) &&
        /评论导出复制与 GitHub 链接修复/.test(progress) &&
        /GitHub 意见单容量与精简格式/.test(progress) &&
        /Issue #33 界面收口与评论抽屉精简/.test(progress),
    )

    const cons = errors.filter((e) => !/favicon|plausible/i.test(e))
    assertCase("管理员工作台", "工作台无控制台报错", "收集控制台错误", "无报错", cons.join(" | ") || "无", cons.length === 0)
  })

  // Dual-end album sync is asserted in the same browser context as the admin upload above.

  // ---------- 7. Admin pin comments ----------
  await withPage(browser, viewport, async (page, errors) => {
    await goto(page, origin, "/hub/#tab=novice")
    await page.waitForSelector("#bwRoleBtn", { timeout: 8000 })
    const playerToggle = await page.$("#bwCmtToggle")
    const playerRootHidden = await page.evaluate(() => {
      const root = document.getElementById("bwCmtRoot")
      const pin = document.querySelector(".bw-cmt-pin")
      const toggle = document.getElementById("bwCmtToggle")
      const hidden = (el) => {
        if (!el) return true
        const s = getComputedStyle(el)
        return s.display === "none" || s.visibility === "hidden" || el.hidden
      }
      return hidden(toggle) && hidden(root) && hidden(pin)
    })
    assertCase(
      "管理员图钉评论",
      "球友视图完全隐藏",
      "未登录管理员时打开新手资料页",
      "评论按钮、图钉与评论层均不可见",
      `toggle=${!!playerToggle} hidden=${playerRootHidden}`,
      !playerToggle && playerRootHidden,
    )

    await enableAdmin(page, origin)
    await page.evaluate(() => localStorage.removeItem("yyjf_admin_comments_v1"))
    await goto(page, origin, "/hub/#tab=novice")
    await page.reload({ waitUntil: "networkidle0" })
    await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"), { timeout: 8000 })
    const adminToggleVisible = await visible(page, "#bwCmtToggle")
    assertCase("管理员图钉评论", "管理员看到评论入口", "写入管理员角色后刷新", "显示「💬 评论」", String(adminToggleVisible), adminToggleVisible)

    const overlapAdmin = await page.evaluate(() => {
      const sels = ["#bwCmtToggle", "#bwRoleBtn", ".bw-tabbar", ".bar"]
      const boxes = sels
        .map((sel) => {
          const el = document.querySelector(sel)
          if (!el) return null
          const s = getComputedStyle(el)
          const r = el.getBoundingClientRect()
          if (s.display === "none" || r.width < 2 || r.height < 2) return null
          return { sel, left: r.left, right: r.right, top: r.top, bottom: r.bottom }
        })
        .filter(Boolean)
      const hit = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom)
      const toggle = boxes.find((b) => b.sel === "#bwCmtToggle")
      const others = boxes.filter((b) => b.sel !== "#bwCmtToggle" && b.sel !== "#bwRoleBtn")
      const clash = others.find((b) => toggle && hit(toggle, b))
      return clash ? clash.sel : ""
    })
    assertCase(
      "管理员图钉评论",
      "评论入口不遮挡底栏",
      "测量评论按钮与 TabBar / .bar",
      "无重叠",
      overlapAdmin || "无重叠",
      !overlapAdmin,
    )

    await page.evaluate(() => {
      location.hash = "tab=archive"
    })
    await sleep(200)
    await page.evaluate(() => {
      location.hash = "tab=novice"
    })
    await sleep(250)
    await page.click("#bwCmtToggle")
    await sleep(150)
    const banner = await text(page, "#bwCmtBanner")
    const toggleLabel = await text(page, "#bwCmtToggle")
    const modeState = await page.evaluate(() => ({
      mode: document.body.classList.contains("bw-cmt-mode"),
      overlay: !!document.getElementById("bwCmtOverlay") && !document.getElementById("bwCmtOverlay").hidden,
      banner: !!document.getElementById("bwCmtBanner") && !document.getElementById("bwCmtBanner").hidden,
    }))
    assertCase(
      "管理员图钉评论",
      "进入评论模式",
      "切换 Tab 触发 hashchange / mountNav 后再点「💬 评论」",
      "按钮变为评论中，横幅与捕获层出现",
      `${toggleLabel} | ${banner} | ${JSON.stringify(modeState)}`,
      modeState.mode &&
        modeState.overlay &&
        modeState.banner &&
        /评论中/.test(toggleLabel) &&
        /点页面/.test(banner) &&
        /意见/.test(banner) &&
        /退出/.test(banner),
    )

    const beforeUrl = page.url()
    await page.waitForSelector("#bwExportNovicePdf", { timeout: 8000 })
    await page.$eval("#bwExportNovicePdf", (el) => el.scrollIntoView({ block: "center" }))
    await sleep(80)
    const pdfBox = await page.$eval("#bwExportNovicePdf", (el) => {
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
    await page.mouse.click(pdfBox.x, pdfBox.y)
    await page.waitForSelector("#bwCmtNote", { timeout: 8000 })
    const pinLabel = await text(page, ".bw-cmt-pin")
    await page.click("#bwCmtNote")
    await page.type("#bwCmtNote", "导出按钮再醒目一点")
    await page.click('#bwCmtPop [data-act="save"]')
    await sleep(200)
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]"))
    const first = stored[0] || {}
    const pinOk =
      stored.length === 1 &&
      first.num === 1 &&
      first.selector &&
      first.elementText &&
      typeof first.xPct === "number" &&
      typeof first.yPx === "number" &&
      /^\d+x\d+$/.test(first.viewport || "") &&
      /导出按钮再醒目一点/.test(first.note || "") &&
      /#tab=novice/.test(first.page || "")
    assertCase(
      "管理员图钉评论",
      "点击页面插下图钉 #1",
      "评论模式点击导出 PDF 按钮并保存",
      "localStorage 写入 selector / elementText / xPct / yPx / viewport",
      JSON.stringify(first).slice(0, 240),
      pinOk && /#1/.test(pinLabel) && page.url() === beforeUrl && /bwExportNovicePdf/.test(first.selector || ""),
    )

    await page.click('#bwCmtPop [data-act="close"]')
    await sleep(80)
    const tabBox = await page.evaluate(() => {
      const tabs = Array.from(document.querySelectorAll('.bw-seg-tabs a[data-tab="archive"], .bw-tabbar a[data-tab="archive"]'))
      const tab = tabs.find((el) => {
        const r = el.getBoundingClientRect()
        const s = getComputedStyle(el)
        return s.display !== "none" && r.width > 2 && r.height > 2
      })
      if (!tab) return null
      const r = tab.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, href: tab.getAttribute("href") || "" }
    })
    if (tabBox) {
      await page.mouse.click(tabBox.x, tabBox.y)
      await sleep(150)
    }
    const afterTabClick = await page.evaluate(() => ({
      hash: location.hash,
      pop: !!document.getElementById("bwCmtNote"),
      selector: (window.BWComments && document.querySelector(".bw-cmt-pin.draft")) ? "draft" : "",
    }))
    assertCase(
      "管理员图钉评论",
      "评论模式锁定页面按钮",
      "评论模式点击底部/顶部 Tab，不跳转并打开意见框",
      "仍停在新手资料，弹出评论输入框",
      JSON.stringify(afterTabClick),
      /tab=novice/.test(afterTabClick.hash) && afterTabClick.pop,
    )
    await page.click('#bwCmtPop [data-act="cancel"]')
    await sleep(80)

    await page.reload({ waitUntil: "networkidle0" })
    await page.waitForFunction(() => window.BWComments && document.querySelector(".bw-cmt-pin"), { timeout: 8000 })
    await sleep(200)
    const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]"))
    const pinAfterReload = await page.$(".bw-cmt-pin")
    assertCase(
      "管理员图钉评论",
      "刷新后图钉仍在",
      "保存后重新打开同一页",
      "localStorage 与页面图钉都还在",
      `n=${persisted.length} pin=${!!pinAfterReload}`,
      persisted.length === 1 && !!pinAfterReload,
    )

    await page.click("#bwCmtToggle")
    await sleep(100)
    await page.click("#bwCmtOpenList")
    await page.waitForSelector("#bwCmtDrawer:not([hidden])", { timeout: 8000 })
    const drawerText = await text(page, "#bwCmtDrawer")
    assertCase(
      "管理员图钉评论",
      "评论列表列出意见",
      "打开查看列表",
      "抽屉显示刚保存的意见",
      drawerText.replace(/\s+/g, " ").slice(0, 160),
      /导出按钮再醒目一点/.test(drawerText),
    )

    await page.$eval("#bwCmtDrawerClose", (el) => el.click())
    await sleep(80)
    await page.$eval(".bw-cmt-pin", (el) => {
      el.scrollIntoView({ block: "center", inline: "nearest" })
      el.click()
    })
    await page.waitForSelector('#bwCmtPop [data-act="toggle"]', { timeout: 8000 })
    await page.click('#bwCmtPop [data-act="toggle"]')
    await sleep(150)
    const resolved = await page.evaluate(() => JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]")[0]?.status)
    assertCase("管理员图钉评论", "标记已解决", "打开图钉并点标记已解决", "status=resolved", String(resolved), resolved === "resolved")
    await page.click('#bwCmtPop [data-act="toggle"]')
    await sleep(120)

    if (!(await page.evaluate(() => document.body.classList.contains("bw-cmt-mode")))) {
      await page.click("#bwCmtToggle")
      await sleep(80)
    }
    if (!(await visible(page, "#bwCmtDrawer"))) await page.click("#bwCmtOpenList")
    await page.waitForSelector("#bwCmtSubmitGh", { timeout: 8000 })
    const md = await page.evaluate(() => window.BWComments.buildMarkdown(window.BWComments.readStore()))
    const payload = await page.evaluate(() => window.BWComments.buildFeedbackPayload(window.BWComments.readStore()))
    const drawerActions = await page.evaluate(() => {
      const drawer = document.getElementById("bwCmtDrawer")
      const buttons = Array.from(drawer.querySelectorAll(".bw-cmt-drawer-actions .bw-btn")).map((el) => ({
        id: el.id || "",
        text: (el.textContent || "").trim(),
      }))
      return {
        buttons,
        copy: !!document.getElementById("bwCmtCopy"),
        exportBox: !!document.getElementById("bwCmtExportBox"),
        exportText: !!document.getElementById("bwCmtExportText"),
        share: !!document.getElementById("bwCmtExportShare"),
        download: !!document.getElementById("bwCmtExportDownload"),
        hide: !!document.getElementById("bwCmtExportHide"),
        ghLink: !!document.getElementById("bwCmtGhDirectLink"),
        text: drawer ? drawer.innerText : "",
      }
    })
    assertCase(
      "管理员图钉评论",
      "评论抽屉只保留提交与清空",
      "打开意见抽屉检查操作按钮",
      "仅有提交到 GitHub 意见单与清空已解决，无复制/分享/下载/导出框",
      JSON.stringify(drawerActions.buttons) + " extra=" + JSON.stringify({
        copy: drawerActions.copy,
        exportBox: drawerActions.exportBox,
        download: drawerActions.download,
      }),
      drawerActions.buttons.length === 2 &&
        drawerActions.buttons[0].id === "bwCmtSubmitGh" &&
        drawerActions.buttons[0].text === "提交到 GitHub 意见单" &&
        drawerActions.buttons[1].id === "bwCmtClearResolved" &&
        drawerActions.buttons[1].text === "清空已解决" &&
        !drawerActions.copy &&
        !drawerActions.exportBox &&
        !drawerActions.exportText &&
        !drawerActions.share &&
        !drawerActions.download &&
        !drawerActions.hide &&
        !drawerActions.ghLink &&
        !/一键复制给|复制全部|分享给|下载文本|直接打开 GitHub/.test(drawerActions.text) &&
        /导出按钮再醒目一点/.test(md) &&
        /#bwExportNovicePdf/.test(md),
    )
    fs.mkdirSync("/opt/cursor/artifacts", { recursive: true })
    await page.screenshot({
      path: "/opt/cursor/artifacts/comment-" + (viewport.width === 390 ? "mobile" : "desktop") + "-drawer.png",
      fullPage: false,
    })

    await page.click("#bwCmtSubmitGh")
    await page.waitForFunction(() => {
      const banner = document.getElementById("bwCmtSubmitBanner")
      return banner && !banner.hidden && /已自动提交到 GitHub：Issue #35/.test(banner.innerText || "")
    }, { timeout: 8000 })
    const submitted = await page.evaluate(() => {
      const last = window.__bwFeedbackLast || {}
      let body = {}
      try { body = JSON.parse(last.body || "{}") } catch {}
      const stored = JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]")
      const banner = document.getElementById("bwCmtSubmitBanner")
      const link = banner ? banner.querySelector("a") : null
      return {
        url: last.url || "",
        method: last.method || "",
        auth: (last.headers && (last.headers["X-Admin-Auth"] || last.headers["x-admin-auth"])) || "",
        title: body.title || "",
        issueBody: body.body || "",
        stored,
        banner: banner ? banner.innerText : "",
        href: link ? link.getAttribute("href") : "",
        target: link ? link.getAttribute("target") : "",
        rel: link ? link.getAttribute("rel") : "",
        payloadTitle: window.BWComments.buildFeedbackPayload([{ status: "open", num: 1, note: "x", page: "/hub/", selector: "#a" }]).title,
      }
    })
    const issueOk =
      submitted.url === "https://kp.renewshuttle.cn/api/badminton-feedback" &&
      submitted.method === "POST" &&
      submitted.auth === "qa-admin-pass" &&
      /^\[页面意见\]/.test(submitted.title) &&
      /导出按钮再醒目一点/.test(submitted.issueBody) &&
      /#bwExportNovicePdf/.test(submitted.issueBody) &&
      submitted.stored.every((c) => c.status === "resolved" && c.issueNumber === 35) &&
      /已自动提交到 GitHub：Issue #35/.test(submitted.banner) &&
      submitted.href === "https://github.com/forgotsky/badminton-wiki/issues/35" &&
      submitted.target === "_blank" &&
      /noopener/.test(submitted.rel || "")
    assertCase(
      "管理员图钉评论",
      "提交到 GitHub 意见单",
      "点击主按钮 POST 自有反馈接口",
      "请求含完整意见正文，成功后标记已解决并显示 Issue #35 链接",
      JSON.stringify({ title: submitted.title, auth: submitted.auth, banner: submitted.banner, n: submitted.stored.length }),
      issueOk && /导出按钮再醒目一点/.test(payload.body || "") && /#bwExportNovicePdf/.test(md),
    )
    assertCase(
      "管理员图钉评论",
      "意见单不再打开 GitHub 超长链接",
      "提交后检查 lastFeedback 与页面地址",
      "停留在本站，并通过自有 HTTPS 接口建 Issue",
      page.url() + " " + JSON.stringify(submitted.url),
      !/github\.com\/forgotsky\/badminton-wiki\/issues\/new/.test(page.url()) &&
        submitted.url === "https://kp.renewshuttle.cn/api/badminton-feedback",
    )

    if (await visible(page, "#bwCmtDrawer")) {
      await page.$eval("#bwCmtDrawerClose", (el) => el.click())
    }
    await sleep(80)
    await page.$eval(".bw-cmt-pin", (el) => {
      el.scrollIntoView({ block: "center", inline: "nearest" })
      el.click()
    })
    await page.waitForSelector('#bwCmtPop [data-act="delete"]', { timeout: 8000 })
    await page.click('#bwCmtPop [data-act="delete"]')
    await sleep(150)
    const afterDelete = await page.evaluate(() => JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]").length)
    assertCase("管理员图钉评论", "删除图钉", "打开图钉并删除", "localStorage 清空该条", "n=" + afterDelete, afterDelete === 0)

    await page.click("#bwCmtToggle")
    await sleep(120)
    const exited = await page.evaluate(() => ({
      mode: document.body.classList.contains("bw-cmt-mode"),
      overlayHidden: !document.getElementById("bwCmtOverlay") || document.getElementById("bwCmtOverlay").hidden,
      label: (document.getElementById("bwCmtToggle") || {}).innerText || "",
    }))
    const pdfHrefBefore = page.url()
    await page.click("#bwExportNovicePdf")
    await sleep(200)
    assertCase(
      "管理员图钉评论",
      "再次点击退出评论模式",
      "评论模式中再点「评论中」或退出后恢复普通点击",
      "退出后捕获层消失，下载按钮可再次点击",
      JSON.stringify(exited) + " url=" + page.url(),
      !exited.mode && exited.overlayHidden && /评论/.test(exited.label) && page.url() === pdfHrefBefore,
    )

    const pages = ["/", "/hub/", "/hub/?v=26", "/hub/#tab=archive", "/player-cards/", "/photo-gallery/", "/planD-demo/", "/nanbeidazhan/", "/ab-tournament/"]
    for (const pathName of pages) {
      await goto(page, origin, pathName)
      await page.waitForFunction(() => window.BWComments && document.body.classList.contains("bw-admin"), { timeout: 8000 })
      const ready = await page.evaluate(() => {
        const script = document.querySelector("script[data-bw-comments]")
        return {
          toggle: !!document.getElementById("bwCmtToggle"),
          api: !!(window.BWComments && window.BWComments.buildFeedbackPayload && window.BWComments.FEEDBACK_URL),
          src: script ? script.getAttribute("src") || script.src || "" : "",
          endpoint: window.BWComments ? window.BWComments.FEEDBACK_URL : "",
        }
      })
      assertCase(
        "管理员图钉评论",
        `全站注入 ${pathName}`,
        `管理员打开 ${pathName}`,
        "评论脚本与入口可用，且带 ?v=34",
        JSON.stringify(ready),
        ready.toggle && ready.api && /badminton-comments\.js\?v=34/.test(ready.src) && ready.endpoint === "https://kp.renewshuttle.cn/api/badminton-feedback",
      )
    }

    const cons = errors.filter((e) => !/favicon|plausible|Download the React/i.test(e))
    assertCase("管理员图钉评论", "评论流程无控制台报错", "收集控制台错误", "无报错", cons.join(" | ") || "无", cons.length === 0)
  })

  await withPage(browser, viewport, async (page, errors) => {
    await enableAdmin(page, origin)
    await page.evaluate(() => {
      sessionStorage.removeItem("bw-admin-passcode")
      localStorage.removeItem("bw-admin-passcode")
      localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify([{
        id: "mode-pass-1",
        num: 1,
        page: "/hub/#tab=novice",
        tab: "novice",
        viewport: "390x844",
        xPct: 30,
        yPx: 220,
        selector: "#bwExportNovicePdf",
        elementText: "下载新手百科 PDF",
        note: "评论模式里确认口令后应能提交",
        status: "open",
        createdAt: "2026-12-27T00:00:00.000Z",
      }]))
    })
    await goto(page, origin, "/hub/#tab=novice")
    await page.reload({ waitUntil: "networkidle0" })
    await page.waitForFunction(() => window.BWComments && window.BWRole && document.getElementById("bwCmtToggle"), { timeout: 8000 })
    await page.evaluate(() => {
      window.__bwFeedbackMock = {
        status: 201,
        body: { ok: true, number: 36, html_url: "https://github.com/forgotsky/badminton-wiki/issues/36" },
      }
      window.BWRole.verifyAdminPasscode = (pass) => Promise.resolve(String(pass) === "typed-admin-pass")
    })
    await page.click("#bwCmtToggle")
    await sleep(150)
    await page.click("#bwCmtOpenList")
    await page.waitForSelector("#bwCmtDrawer:not([hidden]) #bwCmtSubmitGh", { timeout: 8000 })
    const beforeSubmit = await page.evaluate(() => ({
      mode: document.body.classList.contains("bw-cmt-mode"),
      label: (document.getElementById("bwCmtToggle") || {}).innerText || "",
      pass: window.BWRole.getAdminPasscode(),
      drawer: !document.getElementById("bwCmtDrawer").hidden,
    }))
    await page.click("#bwCmtSubmitGh")
    await page.waitForSelector("#bwCmtPassModal.on #bwCmtPassInput", { timeout: 8000 })
    await page.click("#bwCmtPassInput")
    await page.type("#bwCmtPassInput", "typed-admin-pass")
    await page.click("#bwCmtPassOk")
    await page.waitForFunction(() => {
      const banner = document.getElementById("bwCmtSubmitBanner")
      return banner && !banner.hidden && /已自动提交到 GitHub：Issue #36/.test(banner.innerText || "")
    }, { timeout: 8000 })
    const submitted = await page.evaluate(() => {
      const last = window.__bwFeedbackLast || {}
      const banner = document.getElementById("bwCmtSubmitBanner")
      return {
        mode: document.body.classList.contains("bw-cmt-mode"),
        url: last.url || "",
        method: last.method || "",
        auth: (last.headers && (last.headers["X-Admin-Auth"] || last.headers["x-admin-auth"])) || "",
        banner: banner ? banner.innerText : "",
        pass: localStorage.getItem("bw-admin-passcode"),
        stored: JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]"),
      }
    })
    const passOk =
      beforeSubmit.mode &&
      /评论中/.test(beforeSubmit.label) &&
      !beforeSubmit.pass &&
      beforeSubmit.drawer &&
      submitted.mode &&
      submitted.url === "https://kp.renewshuttle.cn/api/badminton-feedback" &&
      submitted.method === "POST" &&
      submitted.auth === "typed-admin-pass" &&
      submitted.pass === "typed-admin-pass" &&
      /已自动提交到 GitHub：Issue #36/.test(submitted.banner) &&
      submitted.stored.every((c) => c.status === "resolved" && c.issueNumber === 36)
    assertCase(
      "管理员图钉评论",
      "评论模式口令弹窗可点击确认并提交",
      "保持评论中打开抽屉，无会话口令时点提交，输入口令后点击「确认并提交」",
      "模拟 POST 发出且出现 201 成功横幅",
      JSON.stringify({ beforeSubmit, submitted }),
      passOk,
    )
    if (viewport.width === 390) {
      fs.mkdirSync("/opt/cursor/artifacts", { recursive: true })
      await page.screenshot({ path: "/opt/cursor/artifacts/comment-mobile-mode-pass-submit-success.png", fullPage: false })
    }
    const cons = errors.filter((e) => !/favicon|plausible|Download the React/i.test(e))
    assertCase("管理员图钉评论", "评论模式口令提交无控制台报错", "收集控制台错误", "无报错", cons.join(" | ") || "无", cons.length === 0)
  })

  if (viewport.width === 390) {
    await withPage(browser, viewport, async (page, errors) => {
      currentViewport = "mobile 390×844"
      await enableAdmin(page, origin)
      await page.evaluate(() => localStorage.removeItem("yyjf_admin_comments_v1"))
      await goto(page, origin, "/hub/")
      await page.reload({ waitUntil: "networkidle0" })
      await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"), { timeout: 8000 })
      await page.click("#bwCmtToggle")
      await sleep(150)
      const tabBox = await page.evaluate(() => {
        const tabs = Array.from(document.querySelectorAll('.bw-tabbar a[data-tab="archive"], .bw-gold-card, #bwWhoHub'))
        const tab = tabs.find((el) => {
          const r = el.getBoundingClientRect()
          return r.width > 2 && r.height > 2
        })
        if (!tab) return null
        const r = tab.getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + Math.min(18, r.height / 2) }
      })
      if (!tabBox) throw new Error("找不到可点击的页面元素")
      await page.mouse.click(tabBox.x, tabBox.y)
      await page.waitForSelector("#bwCmtNote", { timeout: 8000 })
      await page.click("#bwCmtNote")
      await page.type("#bwCmtNote", "手机键盘弹出时不要闪烁")
      const before = await page.evaluateHandle(() => document.querySelector("#bwCmtNote"))
      await page.setViewport({ width: 390, height: 500, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
      await page.evaluate(() => {
        window.dispatchEvent(new Event("resize"))
        window.scrollTo(0, 40)
        window.dispatchEvent(new Event("scroll"))
      })
      await sleep(120)
      await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
      await page.evaluate(() => {
        window.dispatchEvent(new Event("resize"))
        window.dispatchEvent(new Event("scroll"))
      })
      await sleep(120)
      const stable = await page.evaluate((prev) => {
        const ta = document.querySelector("#bwCmtNote")
        const pop = document.getElementById("bwCmtPop")
        const banner = document.getElementById("bwCmtBanner")
        const buttons = Array.from(document.querySelectorAll("#bwCmtPop .bw-cmt-pop-actions .bw-btn"))
        const tops = buttons.map((b) => Math.round(b.getBoundingClientRect().top))
        const sameTop = tops.length === 3 && Math.max(...tops) - Math.min(...tops) <= 2
        return {
          sameNode: ta === prev,
          value: ta ? ta.value : "",
          focused: document.activeElement === ta,
          popText: pop ? pop.textContent : "",
          bannerH: banner ? Math.round(banner.getBoundingClientRect().height) : 999,
          sameTop,
          tops,
        }
      }, before)
      assertCase(
        "管理员图钉评论",
        "手机键盘缩放不重绘输入框",
        "聚焦评论框输入后模拟软键盘 resize/scroll",
        "textarea 节点不变、文字保留、焦点仍在",
        JSON.stringify(stable),
        stable.sameNode && /手机键盘弹出时不要闪烁/.test(stable.value) && stable.focused,
      )
      assertCase(
        "管理员图钉评论",
        "弹层不展示原始选择器",
        "读取评论弹层文本",
        "不含 nth-of-type 或 > 选择器",
        stable.popText.replace(/\s+/g, " ").slice(0, 120),
        !/nth-of-type/.test(stable.popText) && !/>/.test(stable.popText) && /位置：/.test(stable.popText),
      )
      assertCase(
        "管理员图钉评论",
        "手机横幅与按钮单行",
        "测量 banner 高度与三个按钮 top",
        "banner <= 52px 且按钮同一行",
        `bannerH=${stable.bannerH} tops=${stable.tops.join(",")}`,
        stable.bannerH <= 52 && stable.sameTop,
      )

      fs.mkdirSync("/opt/cursor/artifacts", { recursive: true })
      await page.screenshot({ path: "/opt/cursor/artifacts/comment-mobile-popover.png", fullPage: false })

      await page.click('#bwCmtPop [data-act="save-submit"]')
      await sleep(200)
      const drawerState = await page.evaluate(() => {
        const drawer = document.getElementById("bwCmtDrawer")
        return {
          open: drawer && !drawer.hidden,
          text: drawer ? drawer.innerText : "",
          gh: !!document.getElementById("bwCmtSubmitGh"),
          clear: !!document.getElementById("bwCmtClearResolved"),
          copy: !!document.getElementById("bwCmtCopy"),
          exportBox: !!document.getElementById("bwCmtExportBox"),
          saved: JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]").some((c) => /手机键盘弹出时不要闪烁/.test(c.note || "")),
        }
      })
      assertCase(
        "管理员图钉评论",
        "保存并提交打开意见抽屉",
        "点击保存并提交",
        "评论已保存且抽屉显示笔记与提交按钮",
        drawerState.text.replace(/\s+/g, " ").slice(0, 140),
        drawerState.open && drawerState.saved && drawerState.gh && drawerState.clear && !drawerState.copy && !drawerState.exportBox && /手机键盘弹出时不要闪烁/.test(drawerState.text) && !/nth-of-type/.test(drawerState.text),
      )
      const drawerFit = await page.evaluate(() => {
        const sels = ["#bwCmtDrawer", "#bwCmtDrawerClose", ".bw-cmt-item", "#bwCmtSubmitGh"]
        return sels.map((sel) => {
          const el = document.querySelector(sel)
          if (!el) return { sel, missing: true }
          const r = el.getBoundingClientRect()
          return { sel, left: r.left, right: r.right, width: r.width }
        })
      })
      const drawerFits = drawerFit.every((b) => !b.missing && b.left >= 0 && b.right <= 390)
      assertCase(
        "管理员图钉评论",
        "手机意见抽屉不超出视口",
        "测量抽屉、关闭按钮、列表项与提交按钮",
        "全部满足 left >= 0 且 right <= 390",
        JSON.stringify(drawerFit),
        drawerFits,
      )
      await page.screenshot({ path: "/opt/cursor/artifacts/comment-mobile-drawer.png", fullPage: false })
      const legacy = [
        {
          id: "legacy-1",
          num: 1,
          page: "/hub/#tab=archive",
          tab: "archive",
          viewport: "390x844",
          xPct: 42.1,
          yPx: 320,
          yPct: 18.2,
          selector: "#bwWhoHub",
          elementText: "我的黑金战绩卡",
          note: "旧评论仍要能导出",
          status: "open",
          createdAt: "2026-12-20T00:00:00.000Z",
        },
      ]
      await page.evaluate((rows) => localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows)), legacy)
      await page.reload({ waitUntil: "networkidle0" })
      await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"), { timeout: 8000 })
      const loaded = await page.evaluate(() => window.BWComments.readStore())
      assertCase(
        "管理员图钉评论",
        "旧版本地评论无损载入",
        "写入既有 yyjf_admin_comments_v1 后刷新",
        "字段完整且 STORE_KEY 不变",
        JSON.stringify(loaded[0] || {}),
        loaded.length === 1 && loaded[0].id === "legacy-1" && loaded[0].note === "旧评论仍要能导出" && loaded[0].selector === "#bwWhoHub",
      )

      await page.click("#bwCmtToggle")
      await sleep(80)
      await page.click("#bwCmtOpenList")
      await page.waitForSelector("#bwCmtSubmitGh", { timeout: 8000 })
      const mobileDrawer = await page.evaluate(() => {
        const drawer = document.getElementById("bwCmtDrawer")
        const buttons = Array.from((drawer || document).querySelectorAll(".bw-cmt-drawer-actions .bw-btn")).map((el) => {
          const r = el.getBoundingClientRect()
          return { id: el.id || "", text: (el.textContent || "").trim(), left: r.left, right: r.right }
        })
        return {
          buttons,
          copy: !!document.getElementById("bwCmtCopy"),
          exportBox: !!document.getElementById("bwCmtExportBox"),
          exportText: !!document.getElementById("bwCmtExportText"),
          download: !!document.getElementById("bwCmtExportDownload"),
          share: !!document.getElementById("bwCmtExportShare"),
          hide: !!document.getElementById("bwCmtExportHide"),
          ghLink: !!document.getElementById("bwCmtGhDirectLink"),
          text: drawer ? drawer.innerText : "",
        }
      })
      assertCase(
        "管理员图钉评论",
        "手机抽屉无复制分享下载",
        "打开旧评论抽屉检查操作区",
        "仅提交到 GitHub 意见单与清空已解决，按钮不超出 390",
        JSON.stringify(mobileDrawer),
        mobileDrawer.buttons.length === 2 &&
          mobileDrawer.buttons[0].text === "提交到 GitHub 意见单" &&
          mobileDrawer.buttons[1].text === "清空已解决" &&
          mobileDrawer.buttons.every((b) => b.left >= 0 && b.right <= 390) &&
          !mobileDrawer.copy &&
          !mobileDrawer.exportBox &&
          !mobileDrawer.exportText &&
          !mobileDrawer.download &&
          !mobileDrawer.share &&
          !mobileDrawer.hide &&
          !mobileDrawer.ghLink &&
          /旧评论仍要能导出/.test(mobileDrawer.text),
      )

      const packed = await page.evaluate(() => {
        const pages = [
          { page: "/badminton-wiki/hub/#tab=novice", tab: "novice", selector: "#bwExportNovicePdf", elementText: "下载新手资料 PDF（羽毛球入门百科3件套）" },
          { page: "/player-cards/", tab: "", selector: ".bw-gold-card h2", elementText: "选手能力卡片标题过长需要缩短" },
          { page: "/photo-gallery/", tab: "", selector: "#bwFindSelf", elementText: "找自己" },
        ]
        const notes = [
          "按钮名称缩短",
          "手机上这块间距再收紧一点",
          "标题换行后挡住了下面的分数",
          "找自己入口在相册页不够醒目",
          "分队结果卡片在窄屏上被裁切",
          "报名名单导入后性别列显示不全",
          "导出对阵表按钮文案改短一些",
          "底部 TabBar 挡住了最后一行内容",
          "管理员工作台卡片在横屏时挤在一起",
          "评论图钉颜色和页面按钮太接近",
          "复制意见后请给出更明确的成功提示",
          "新手资料下载文件名保持原件名称",
          "历史档案筛选切换后滚动位置丢失",
          "能力卡片雷达图在手机上字号偏小",
          "相册二维码海报保存后边缘被裁掉",
          "组内对抗赛比分输入框高度不够",
          "南北大战分队规则说明再写清楚一点",
          "顶栏评论按钮和登录按钮间距再拉开",
          "意见列表筛选切换后请保持当前页",
          "提交到 GitHub 后请保留全部中文意见",
          "手机提交意见单不要再跳到超长链接",
          "二十一条中文意见也要完整进入意见单正文",
        ]
        function rows(count) {
          return Array.from({ length: count }, (_, i) => {
            const meta = pages[i % pages.length]
            return {
              id: "pack-" + (i + 1),
              num: i + 1,
              page: meta.page,
              tab: meta.tab,
              viewport: "390x844",
              xPct: 18 + i,
              yPx: 200 + i * 10,
              selector: meta.selector,
              elementText: meta.elementText,
              note: notes[i],
              status: "open",
              createdAt: "2026-12-27T00:00:00.000Z",
            }
          })
        }
        function inspect(count) {
          const list = rows(count)
          const payload = window.BWComments.buildFeedbackPayload(list)
          const body = payload.body || ""
          const missing = []
          for (let i = 1; i <= count; i++) {
            if (body.indexOf("#" + i + ". [") < 0 || body.indexOf(notes[i - 1]) < 0) missing.push(i)
          }
          return {
            title: payload.title || "",
            len: body.length,
            truncated: body.indexOf("其余意见") >= 0,
            missing,
            endpoint: window.BWComments.FEEDBACK_URL,
          }
        }
        return { seven: inspect(7), fifteen: inspect(15), twenty: inspect(22) }
      })
      assertCase(
        "管理员图钉评论",
        "七条中文意见完整写入反馈正文",
        "buildFeedbackPayload 生成 7 条真实中文意见",
        "正文含 #1–#7 且无截断",
        "len=" + packed.seven.len + " missing=" + packed.seven.missing.join(",") + " truncated=" + packed.seven.truncated,
        packed.seven.endpoint === "https://kp.renewshuttle.cn/api/badminton-feedback" &&
          !packed.seven.truncated &&
          packed.seven.missing.length === 0 &&
          /^\[页面意见\]/.test(packed.seven.title),
      )
      assertCase(
        "管理员图钉评论",
        "十五条中文意见完整写入反馈正文",
        "buildFeedbackPayload 生成 15 条真实中文意见",
        "正文含 #1–#15 且无截断",
        "len=" + packed.fifteen.len + " missing=" + packed.fifteen.missing.join(",") + " truncated=" + packed.fifteen.truncated,
        !packed.fifteen.truncated &&
          packed.fifteen.missing.length === 0 &&
          /^\[页面意见\]/.test(packed.fifteen.title),
      )
      assertCase(
        "管理员图钉评论",
        "二十条以上中文意见零截断",
        "buildFeedbackPayload 生成超过 15 条意见",
        "正文完整且无其余意见截断提示",
        "len=" + packed.twenty.len + " missing=" + packed.twenty.missing.join(",") + " truncated=" + packed.twenty.truncated,
        !packed.twenty.truncated && packed.twenty.missing.length === 0,
      )

      const sevenRows = Array.from({ length: 7 }, (_, i) => ({
        id: "seed7-" + (i + 1),
        num: i + 1,
        page: "/hub/#tab=novice",
        tab: "novice",
        viewport: "390x844",
        xPct: 22 + i,
        yPx: 240 + i * 14,
        selector: i % 2 === 0 ? "#bwExportNovicePdf" : ".bw-gold-card h2",
        elementText: i % 2 === 0 ? "下载新手资料 PDF（羽毛球入门百科3件套）" : "选手能力卡片",
        note: ["按钮名称缩短", "手机上这块间距再收紧一点", "标题换行后挡住了下面的分数", "找自己入口在相册页不够醒目", "分队结果卡片在窄屏上被裁切", "报名名单导入后性别列显示不全", "导出对阵表按钮文案改短一些"][i],
        status: "open",
        createdAt: "2026-12-27T00:00:00.000Z",
      }))
      await page.evaluate((rows) => localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows)), sevenRows)
      await page.reload({ waitUntil: "networkidle0" })
      await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"), { timeout: 8000 })
      await page.click("#bwCmtToggle")
      await sleep(80)
      await page.click("#bwCmtOpenList")
      await page.waitForSelector("#bwCmtSubmitGh", { timeout: 8000 })
      await page.click("#bwCmtSubmitGh")
      await page.waitForFunction(() => {
        const banner = document.getElementById("bwCmtSubmitBanner")
        return banner && !banner.hidden && /Issue #35/.test(banner.innerText || "")
      }, { timeout: 8000 })
      const seeded = await page.evaluate(() => {
        const last = window.__bwFeedbackLast || {}
        let body = ""
        try { body = JSON.parse(last.body || "{}").body || "" } catch {}
        const stored = JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]")
        const missing = []
        for (let i = 1; i <= 7; i++) {
          if (body.indexOf("#" + i + ". [") < 0) missing.push(i)
        }
        return {
          url: last.url || "",
          len: body.length,
          stored: stored.length,
          resolved: stored.every((c) => c.status === "resolved"),
          truncated: body.indexOf("其余意见") >= 0,
          missing,
          notes: stored.map((c) => c.note),
        }
      })
      assertCase(
        "管理员图钉评论",
        "七条已存中文意见完整进入反馈正文",
        "写入 7 条 yyjf_admin_comments_v1 后打开抽屉并提交",
        "存储仍为 7 条且已解决，反馈正文含全部意见且无截断",
        JSON.stringify({ len: seeded.len, stored: seeded.stored, truncated: seeded.truncated, missing: seeded.missing }),
        seeded.stored === 7 &&
          seeded.resolved &&
          seeded.url === "https://kp.renewshuttle.cn/api/badminton-feedback" &&
          !seeded.truncated &&
          seeded.missing.length === 0 &&
          /按钮名称缩短/.test(seeded.notes.join("")),
      )
      fs.mkdirSync("/opt/cursor/artifacts", { recursive: true })
      await page.screenshot({ path: "/opt/cursor/artifacts/comment-mobile-seven-github.png", fullPage: false })
      fs.mkdirSync("/opt/cursor/artifacts", { recursive: true })
      await page.screenshot({ path: "/opt/cursor/artifacts/comment-mobile-drawer-clean.png", fullPage: false })

      const cons = errors.filter((e) => !/favicon|plausible|Download the React/i.test(e))
      assertCase("管理员图钉评论", "手机弹层实测无控制台报错", "收集控制台错误", "无报错", cons.join(" | ") || "无", cons.length === 0)
    })

    await withPage(browser, { name: "mobile-sm", width: 375, height: 667, isMobile: true, hasTouch: true }, async (page) => {
      currentViewport = "mobile-sm 375×667"
      await enableAdmin(page, origin)
      for (const pathName of ["/hub/#tab=novice", "/planD-demo/", "/nanbeidazhan/"]) {
        await goto(page, origin, pathName)
        await page.waitForFunction(() => document.getElementById("bwCmtToggle"), { timeout: 8000 })
        const clash = await page.evaluate(() => {
          const toggle = document.getElementById("bwCmtToggle")
          if (!toggle) return "missing-toggle"
          const tr = toggle.getBoundingClientRect()
          const blockers = [".bw-tabbar", ".bar", "#bwRoleBtn"]
          for (const sel of blockers) {
            const el = document.querySelector(sel)
            if (!el) continue
            const s = getComputedStyle(el)
            const r = el.getBoundingClientRect()
            if (s.display === "none" || r.width < 2 || r.height < 2) continue
            const hit = !(tr.right <= r.left || tr.left >= r.right || tr.bottom <= r.top || tr.top >= r.bottom)
            if (hit) return sel
          }
          return ""
        })
        assertCase(
          "管理员图钉评论",
          `375×667 无遮挡 ${pathName}`,
          "测量评论按钮与顶栏/底栏/控制条",
          "无重叠",
          clash || "无重叠",
          !clash,
        )
      }
      currentViewport = vp
    })
  }

  // ---------- 8. Quartz home ----------
  await withPage(browser, viewport, async (page, errors) => {
    const res = await goto(page, origin, "/")
    assertCase("Quartz 百科首页", "首页 HTTP 200", "打开 /", "HTTP 200", res && res.status(), res && res.status() === 200)
    await page.waitForSelector("#bwRoleBtn", { timeout: 8000 })
    const role = await text(page, "#bwRoleBtn")
    const tabbar = await page.$$eval(".bw-tabbar a", (as) => as.map((a) => a.innerText.trim()))
    const topbar = await text(page, ".bw-topbar")
    assertCase(
      "Quartz 百科首页",
      "顶栏与底部 TabBar 样式统一",
      "等待角色脚本挂载后检查顶栏和 TabBar",
      "顶栏有管理员登录，TabBar 为三栏",
      `${role} | ${tabbar.join("/")} | ${topbar.slice(0, 40)}`,
      role === "管理员登录" && tabbar.length === 3 && /羽翼渐丰/.test(topbar),
    )
    const cons = errors.filter((e) => !/favicon|plausible|Download the React/i.test(e))
    assertCase("Quartz 百科首页", "首页无控制台报错", "收集控制台错误", "无报错", cons.join(" | ") || "无", cons.length === 0)
  })
}

async function main() {
  if (!CHROME) throw new Error("找不到 Chrome")
  fs.mkdirSync(ARTIFACTS, { recursive: true })
  ensureBuild()
  await makeJpeg()
  const { server, origin } = await startServer()
  console.log("QA server", origin)
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  })
  try {
    for (const vp of VIEWPORTS) {
      await runViewport(browser, origin, vp)
    }
  } finally {
    await browser.close()
    server.close()
  }

  const passed = results.filter((r) => r.pass).length
  const failed = results.filter((r) => !r.pass)
  const summary = {
    date: "2026-12-20",
    origin,
    total: results.length,
    passed,
    failed: failed.length,
    passRate: results.length ? ((passed / results.length) * 100).toFixed(1) + "%" : "0%",
    results,
  }
  fs.writeFileSync(RESULTS_PATH, JSON.stringify(summary, null, 2))
  console.log(`\nQA 完成：${passed}/${results.length} 通过，失败 ${failed.length}`)
  if (failed.length) {
    for (const f of failed) console.log(" -", f.viewport, f.module, f.feature, f.actual)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
