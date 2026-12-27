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
    localStorage.removeItem("bw-admin-passcode")
    sessionStorage.removeItem("bw-admin-passcode")
    if (passcode) localStorage.setItem("bw-admin-passcode", passcode)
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
      pass: localStorage.getItem("bw-admin-passcode") || sessionStorage.getItem("bw-admin-passcode"),
      helper: window.BWRole.getAdminPasscode(),
      banner: (document.getElementById("bwCmtSubmitBanner") || {}).innerText || "",
      open: JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]").every((c) => c.status === "open"),
    }))
    check("mobile 401 clears passcode and opens modal", !denied.pass && !denied.helper && denied.open && /管理员口令验证失败/.test(denied.banner), JSON.stringify(denied))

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

    async function submitFromActiveCommentMode(page, origin, state, viewportName) {
      await page.goto(origin + "/hub/#tab=novice", { waitUntil: "load" })
      await page.evaluate((rows) => {
        localStorage.setItem("bw-admin-role", "admin")
        sessionStorage.removeItem("bw-admin-passcode")
        localStorage.removeItem("bw-admin-passcode")
        localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows))
      }, comments(2))
      await page.reload({ waitUntil: "load" })
      await page.waitForFunction(() => window.BWComments && window.BWRole && document.getElementById("bwCmtToggle"))
      await page.evaluate(() => {
        window.BWRole.verifyAdminPasscode = (pass) => Promise.resolve(String(pass) === "typed-admin-pass")
      })
      await page.click("#bwCmtToggle")
      await page.waitForFunction(() => document.body.classList.contains("bw-cmt-mode") && /评论中/.test((document.getElementById("bwCmtToggle") || {}).innerText || ""))
      await page.click("#bwCmtOpenList")
      await page.waitForSelector("#bwCmtDrawer:not([hidden]) #bwCmtSubmitGh")
      const before = await page.evaluate(() => ({
        mode: document.body.classList.contains("bw-cmt-mode"),
        pass: window.BWRole.getAdminPasscode(),
        drawer: !document.getElementById("bwCmtDrawer").hidden,
      }))
      check(viewportName + " stays in comment mode before submit", before.mode && before.drawer && !before.pass, JSON.stringify(before))
      await page.click("#bwCmtSubmitGh")
      await page.waitForSelector("#bwCmtPassModal.on #bwCmtPassInput")
      await page.click("#bwCmtPassInput")
      await page.fill("#bwCmtPassInput", "typed-admin-pass")
      await page.click("#bwCmtPassOk")
      await page.waitForFunction(() => /已自动提交到 GitHub：Issue #36/.test((document.getElementById("bwCmtSubmitBanner") || {}).innerText || ""))
      const after = await page.evaluate(() => {
        const banner = document.getElementById("bwCmtSubmitBanner")
        return {
          mode: document.body.classList.contains("bw-cmt-mode"),
          banner: banner ? banner.innerText : "",
          pass: localStorage.getItem("bw-admin-passcode"),
          resolved: JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]").every((c) => c.status === "resolved" && c.issueNumber === 36),
        }
      })
      const posted = state.last || {}
      check(
        viewportName + " comment-mode confirm click POSTs feedback",
        after.mode && after.resolved && after.pass === "typed-admin-pass" && /Issue #36/.test(after.banner) && posted.method === "POST" && /typed-admin-pass/.test(JSON.stringify(posted.headers || {})),
        JSON.stringify({ after, posted }),
      )
    }

    const mobileMode = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const mobileModeState = { mock: { status: 201, body: { ok: true, number: 36, html_url: "https://github.com/forgotsky/badminton-wiki/issues/36" } }, last: null }
    await mockRelay(mobileMode, mobileModeState)
    await submitFromActiveCommentMode(mobileMode, origin, mobileModeState, "mobile")
    await mobileMode.screenshot({ path: path.join(ARTIFACTS, "comment_mobile_mode_pass_submit_success.png"), fullPage: false })
    await mobileMode.close()

    const desktopMode = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const desktopModeState = { mock: { status: 201, body: { ok: true, number: 36, html_url: "https://github.com/forgotsky/badminton-wiki/issues/36" } }, last: null }
    await mockRelay(desktopMode, desktopModeState)
    await submitFromActiveCommentMode(desktopMode, origin, desktopModeState, "desktop")
    await desktopMode.screenshot({ path: path.join(ARTIFACTS, "comment_desktop_mode_pass_submit_success.png"), fullPage: false })
    await desktopMode.close()

    async function loginPersistAndErrors(page, origin, state, viewportName) {
      await page.goto(origin + "/hub/#tab=novice", { waitUntil: "load" })
      await page.evaluate((rows) => {
        localStorage.removeItem("bw-admin-role")
        localStorage.removeItem("bw-admin-passcode")
        sessionStorage.removeItem("bw-admin-passcode")
        localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows))
      }, comments(1))
      await page.reload({ waitUntil: "load" })
      await page.waitForFunction(() => window.BWRole && document.getElementById("bwRoleBtn"))
      await page.evaluate(() => {
        const orig = crypto.subtle.digest.bind(crypto.subtle)
        crypto.subtle.digest = async (algo, data) => {
          const text = new TextDecoder().decode(data)
          if (text === "login-admin-pass") {
            const hex = "0d7cf35645cb32b2c862789dd2e999ffadcb1d510136dfb99e3641571e79f3fa"
            return Uint8Array.from(hex.match(/../g).map((h) => parseInt(h, 16))).buffer
          }
          return orig(algo, data)
        }
      })
      await page.click("#bwRoleBtn")
      await page.waitForSelector("#bwAdminModal.on #bwAdminPass")
      await page.fill("#bwAdminPass", "login-admin-pass")
      await page.click("#bwAdminOk")
      await page.waitForFunction(() => localStorage.getItem("bw-admin-role") === "admin" && document.getElementById("bwCmtToggle"))
      const loggedIn = await page.evaluate(() => ({
        localPass: localStorage.getItem("bw-admin-passcode"),
        sessionPass: sessionStorage.getItem("bw-admin-passcode"),
        helper: window.BWRole.getAdminPasscode(),
      }))
      check(viewportName + " admin login saves passcode in localStorage", loggedIn.localPass === "login-admin-pass" && !loggedIn.sessionPass && loggedIn.helper === "login-admin-pass", JSON.stringify(loggedIn))

      await page.evaluate(() => window.BWComments.openDrawer())
      await page.waitForSelector("#bwCmtSubmitGh")
      state.mock = { status: 201, body: { ok: true, number: 37, html_url: "https://github.com/forgotsky/badminton-wiki/issues/37" } }
      await page.click("#bwCmtSubmitGh")
      await page.waitForFunction(() => /已自动提交到 GitHub：Issue #37/.test((document.getElementById("bwCmtSubmitBanner") || {}).innerText || ""))
      const noModal = await page.evaluate(() => ({
        modal: document.getElementById("bwCmtPassModal").classList.contains("on"),
        banner: (document.getElementById("bwCmtSubmitBanner") || {}).innerText || "",
      }))
      check(viewportName + " subsequent submit needs no passcode modal", !noModal.modal && /Issue #37/.test(noModal.banner) && state.last && state.last.headers["x-admin-auth"] === "login-admin-pass", JSON.stringify(noModal))

      await page.evaluate((rows) => {
        localStorage.setItem("bw-admin-role", "admin")
        localStorage.removeItem("bw-admin-passcode")
        sessionStorage.removeItem("bw-admin-passcode")
        localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows))
      }, comments(1))
      await page.reload({ waitUntil: "load" })
      await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"))
      await page.evaluate(() => {
        window.BWRole.verifyAdminPasscode = (pass) => Promise.resolve(String(pass) === "typed-admin-pass")
      })
      await page.click("#bwCmtToggle")
      await page.waitForFunction(() => document.body.classList.contains("bw-cmt-mode"))
      await page.click("#bwCmtOpenList")
      await page.click("#bwCmtSubmitGh")
      await page.waitForSelector("#bwCmtPassModal.on #bwCmtPassInput")
      const upgrade = await page.evaluate(() => ({
        mode: document.body.classList.contains("bw-cmt-mode"),
        copy: document.getElementById("bwCmtPassModal").innerText || "",
      }))
      check(viewportName + " legacy upgrade modal works in comment mode", upgrade.mode && /确认后将记住在本机，退出管理员时自动清除。/.test(upgrade.copy), JSON.stringify(upgrade))
      await page.fill("#bwCmtPassInput", "typed-admin-pass")
      await page.click("#bwCmtPassOk")
      await page.waitForFunction(() => localStorage.getItem("bw-admin-passcode") === "typed-admin-pass")

      await page.evaluate((rows) => {
        localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows))
      }, comments(1))
      await page.reload({ waitUntil: "load" })
      await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"))
      await page.evaluate(() => window.BWComments.openDrawer())
      state.mock = { status: 502, body: { ok: false, error: "github_upstream_timeout" } }
      await page.click("#bwCmtSubmitGh")
      await page.waitForFunction(() => /服务端转发 GitHub 异常/.test((document.getElementById("bwCmtSubmitBanner") || {}).innerText || ""))
      const relayFail = await page.evaluate(() => (document.getElementById("bwCmtSubmitBanner") || {}).innerText || "")
      check(viewportName + " 502 shows server error detail", /提交失败（服务端转发 GitHub 异常：github_upstream_timeout）/.test(relayFail) && !/请检查网络后重试/.test(relayFail), relayFail)

      await page.click("#bwCmtDrawerClose")
      await page.waitForFunction(() => document.getElementById("bwCmtDrawer").hidden)
      await page.click("#bwRoleBtn")
      await page.waitForFunction(() => localStorage.getItem("bw-admin-role") !== "admin")
      const loggedOut = await page.evaluate(() => ({
        role: localStorage.getItem("bw-admin-role"),
        localPass: localStorage.getItem("bw-admin-passcode"),
        sessionPass: sessionStorage.getItem("bw-admin-passcode"),
        helper: window.BWRole.getAdminPasscode(),
      }))
      check(viewportName + " logout clears bw-admin-passcode", !loggedOut.role && !loggedOut.localPass && !loggedOut.sessionPass && !loggedOut.helper, JSON.stringify(loggedOut))
    }

    const mobilePersist = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const mobilePersistState = { mock: { status: 201, body: { ok: true, number: 37, html_url: "https://github.com/forgotsky/badminton-wiki/issues/37" } }, last: null }
    await mockRelay(mobilePersist, mobilePersistState)
    await loginPersistAndErrors(mobilePersist, origin, mobilePersistState, "mobile")
    await mobilePersist.close()

    const desktopPersist = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const desktopPersistState = { mock: { status: 201, body: { ok: true, number: 37, html_url: "https://github.com/forgotsky/badminton-wiki/issues/37" } }, last: null }
    await mockRelay(desktopPersist, desktopPersistState)
    await loginPersistAndErrors(desktopPersist, origin, desktopPersistState, "desktop")
    await desktopPersist.close()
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
