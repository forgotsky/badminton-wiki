#!/usr/bin/env node
/**
 * Playwright end-to-end check for the admin comment feedback relay.
 * Mocks POST https://kp.renewshuttle.cn/api/badminton-feedback.
 */
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")
const PUBLIC = path.join(ROOT, "public")
const ARTIFACTS = "/opt/cursor/artifacts"
const CHROME =
  process.env.CHROME_PATH ||
  ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => fs.existsSync(p))

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
}

function ensureBuild() {
  if (process.env.SKIP_BUILD === "1" && fs.existsSync(path.join(PUBLIC, "hub/index.html"))) return
  const r = spawnSync("npx", ["quartz", "build"], { cwd: ROOT, stdio: "inherit" })
  if (r.status !== 0) throw new Error("quartz build 失败")
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1")
    let rel = decodeURIComponent(url.pathname)
    if (rel.endsWith("/")) rel += "index.html"
    const file = path.normalize(path.join(PUBLIC, rel))
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404)
      res.end("not found")
      return
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
    })
    fs.createReadStream(file).pipe(res)
  })
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, origin: "http://127.0.0.1:" + server.address().port })
    })
  })
}

function comments(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: "pw-" + (i + 1),
    num: i + 1,
    page: "/hub/#tab=novice",
    tab: "novice",
    viewport: "390x844",
    xPct: 24 + i,
    yPx: 210 + i * 10,
    selector: "#bwExportNovicePdf",
    elementText: "下载新手百科 PDF",
    note: "Playwright 中文意见 " + (i + 1),
    status: "open",
    createdAt: "2026-12-27T00:00:00.000Z",
  }))
}

async function mockRelay(page, state) {
  await page.route("https://kp.renewshuttle.cn/api/badminton-feedback", async (route) => {
    const req = route.request()
    if (req.method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "Content-Type, X-Admin-Auth",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
        },
        body: "",
      })
      return
    }
    state.last = {
      method: req.method(),
      headers: req.headers(),
      body: req.postData() || "",
    }
    const mock = state.mock
    await route.fulfill({
      status: mock.status,
      contentType: "application/json",
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type, X-Admin-Auth",
      },
      body: JSON.stringify(mock.body),
    })
  })
}

async function openAdminDrawer(page, origin, { passcode, rows }) {
  await page.goto(origin + "/hub/#tab=novice", { waitUntil: "load" })
  await page.evaluate(({ passcode, rows }) => {
    localStorage.setItem("bw-admin-role", "admin")
    if (passcode) sessionStorage.setItem("bw-admin-passcode", passcode)
    else sessionStorage.removeItem("bw-admin-passcode")
    localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows))
  }, { passcode, rows })
  await page.reload({ waitUntil: "load" })
  await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"))
  await page.evaluate(() => window.BWComments.openDrawer())
  await page.waitForSelector("#bwCmtSubmitGh")
}

async function main() {
  if (!CHROME) throw new Error("找不到 Chrome")
  fs.mkdirSync(ARTIFACTS, { recursive: true })
  ensureBuild()
  const { server, origin } = await startServer()
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  })
  const failures = []
  const check = (name, pass, detail) => {
    console.log((pass ? "[PASS] " : "[FAIL] ") + name + " :: " + detail)
    if (!pass) failures.push(name + " :: " + detail)
  }

  try {
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const mobileState = { mock: { status: 201, body: { ok: true, number: 35, html_url: "https://github.com/forgotsky/badminton-wiki/issues/35" } }, last: null }
    await mockRelay(mobile, mobileState)
    await openAdminDrawer(mobile, origin, { passcode: "", rows: comments(3) })
    await mobile.click("#bwCmtSubmitGh")
    await mobile.waitForSelector("#bwCmtPassModal.on #bwCmtPassInput")
    const modal = await mobile.evaluate(() => ({
      on: document.getElementById("bwCmtPassModal").classList.contains("on"),
      type: document.getElementById("bwCmtPassInput").getAttribute("type"),
      promptUsed: false,
    }))
    check("mobile missing passcode opens inline modal", modal.on && modal.type === "password", JSON.stringify(modal))
    await mobile.screenshot({ path: path.join(ARTIFACTS, "comment_mobile_passcode_modal.png"), fullPage: false })

    await mobile.click("#bwCmtPassCancel")
    await openAdminDrawer(mobile, origin, { passcode: "pw-admin-pass", rows: comments(3) })
    await mobile.click("#bwCmtSubmitGh")
    await mobile.waitForFunction(() => /已自动提交到 GitHub：Issue #35/.test((document.getElementById("bwCmtSubmitBanner") || {}).innerText || ""))
    const mobileOk = await mobile.evaluate(() => {
      const stored = JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]")
      const banner = document.getElementById("bwCmtSubmitBanner")
      const link = banner && banner.querySelector("a")
      return {
        banner: banner ? banner.innerText : "",
        href: link ? link.getAttribute("href") : "",
        resolved: stored.every((c) => c.status === "resolved" && c.issueNumber === 35),
      }
    })
    const mobilePayload = JSON.parse(mobileState.last.body || "{}")
    check(
      "mobile 201 marks comments resolved",
      mobileOk.resolved && /Issue #35/.test(mobileOk.banner) && mobileOk.href.includes("/issues/35") && /Playwright 中文意见 3/.test(mobilePayload.body || ""),
      JSON.stringify(mobileOk),
    )
    await mobile.screenshot({ path: path.join(ARTIFACTS, "comment_mobile_issue_success.png"), fullPage: false })

    await openAdminDrawer(mobile, origin, { passcode: "pw-admin-pass", rows: comments(2) })
    mobileState.mock = { status: 401, body: { ok: false, error: "unauthorized" } }
    await mobile.click("#bwCmtSubmitGh")
    await mobile.waitForSelector("#bwCmtPassModal.on")
    const denied = await mobile.evaluate(() => ({
      pass: sessionStorage.getItem("bw-admin-passcode"),
      banner: (document.getElementById("bwCmtSubmitBanner") || {}).innerText || "",
      open: JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]").every((c) => c.status === "open"),
    }))
    check("mobile 401 clears passcode and opens modal", !denied.pass && denied.open && /管理员口令验证失败/.test(denied.banner), JSON.stringify(denied))

    await openAdminDrawer(mobile, origin, { passcode: "pw-admin-pass", rows: comments(2) })
    mobileState.mock = { status: 503, body: { ok: false, error: "server_token_not_configured" } }
    await mobile.click("#bwCmtSubmitGh")
    await mobile.waitForFunction(() => /服务器暂未配置 Token/.test((document.getElementById("bwCmtSubmitBanner") || {}).innerText || ""))
    const unavailable = await mobile.evaluate(() => ({
      open: JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]").every((c) => c.status === "open"),
      disabled: document.getElementById("bwCmtSubmitGh").disabled,
      banner: (document.getElementById("bwCmtSubmitBanner") || {}).innerText || "",
    }))
    check("mobile 503 keeps comments open", unavailable.open && !unavailable.disabled && /服务器暂未配置 Token/.test(unavailable.banner), JSON.stringify(unavailable))
    await mobile.close()

    const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const desktopState = { mock: { status: 201, body: { ok: true, number: 35, html_url: "https://github.com/forgotsky/badminton-wiki/issues/35" } }, last: null }
    await mockRelay(desktop, desktopState)
    await openAdminDrawer(desktop, origin, { passcode: "pw-admin-pass", rows: comments(4) })
    await desktop.click("#bwCmtSubmitGh")
    await desktop.waitForFunction(() => /已自动提交到 GitHub：Issue #35/.test((document.getElementById("bwCmtSubmitBanner") || {}).innerText || ""))
    const desktopOk = await desktop.evaluate(() => {
      const stored = JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]")
      const banner = document.getElementById("bwCmtSubmitBanner")
      return {
        banner: banner ? banner.innerText : "",
        resolved: stored.every((c) => c.status === "resolved" && c.issueNumber === 35),
      }
    })
    check("desktop 201 shows issue banner", desktopOk.resolved && /Issue #35/.test(desktopOk.banner), JSON.stringify(desktopOk))
    await desktop.screenshot({ path: path.join(ARTIFACTS, "comment_desktop_issue_success.png"), fullPage: false })
    await desktop.close()
  } finally {
    await browser.close()
    server.close()
  }

  if (failures.length) {
    console.error("Playwright feedback QA failed:\n- " + failures.join("\n- "))
    process.exit(1)
  }
  console.log("Playwright feedback QA passed")
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
