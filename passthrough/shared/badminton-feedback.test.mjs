import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"
import puppeteer from "puppeteer-core"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "../..")
const PASSTHROUGH = path.join(ROOT, "passthrough")
const CHROME =
  process.env.CHROME_PATH ||
  ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => fs.existsSync(p))

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
}

const FIXTURE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>feedback fixture</title>
<link rel="stylesheet" href="/shared/badminton-theme.css?v=34">
</head>
<body>
<script src="/shared/badminton-role.js?v=34"></script>
</body>
</html>`

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1")
    if (url.pathname === "/" || url.pathname === "/hub/" || url.pathname === "/hub/index.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
      res.end(FIXTURE)
      return
    }
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "")
    const file = path.normalize(path.join(PASSTHROUGH, rel))
    if (!file.startsWith(PASSTHROUGH) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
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
      const { port } = server.address()
      resolve({ server, origin: "http://127.0.0.1:" + port })
    })
  })
}

function sampleComments(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: "fb-" + (i + 1),
    num: i + 1,
    page: "/hub/#tab=novice",
    tab: "novice",
    viewport: "390x844",
    xPct: 20 + i,
    yPx: 180 + i * 8,
    selector: "#bwExportNovicePdf",
    elementText: "下载新手百科 PDF",
    note: "第" + (i + 1) + "条中文意见需要完整提交",
    status: "open",
    createdAt: "2026-12-27T00:00:00.000Z",
  }))
}

async function withAdminPage(browser, origin, fn) {
  const page = await browser.newPage()
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  const posted = []
  await page.setRequestInterception(true)
  page.on("request", (req) => {
    if (req.url().indexOf("/api/badminton-feedback") >= 0) {
      if (req.method() === "OPTIONS") {
        req.respond({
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
      posted.push({
        url: req.url(),
        method: req.method(),
        headers: req.headers(),
        body: req.postData() || "",
      })
      const mock = page.__feedbackMock || {
        status: 201,
        body: { ok: true, number: 35, html_url: "https://github.com/forgotsky/badminton-wiki/issues/35" },
      }
      req.respond({
        status: mock.status,
        contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify(mock.body || {}),
      })
      return
    }
    req.continue()
  })
  await page.goto(origin + "/hub/", { waitUntil: "networkidle0" })
  await page.evaluate(() => {
    localStorage.setItem("bw-admin-role", "admin")
    localStorage.setItem("bw-admin-passcode", "unit-admin-pass")
    sessionStorage.removeItem("bw-admin-passcode")
    localStorage.setItem("yyjf_admin_comments_v1", "[]")
  })
  await page.reload({ waitUntil: "networkidle0" })
  await page.waitForFunction(() => window.BWComments && window.BWRole && document.getElementById("bwCmtToggle"), { timeout: 8000 })
  try {
    await fn(page, posted)
  } finally {
    await page.close()
  }
}

test("direct POST submission covers 201 / 401 / 503 and session passcode", { timeout: 60000 }, async (t) => {
  if (!CHROME) {
    t.skip("Chrome is required for feedback submission tests")
    return
  }
  const { server, origin } = await startServer()
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  })
  try {
    await withAdminPage(browser, origin, async (page, posted) => {
      const cached = await page.evaluate(() => ({
        role: localStorage.getItem("bw-admin-role"),
        pass: localStorage.getItem("bw-admin-passcode"),
        helper: window.BWRole.getAdminPasscode(),
      }))
      assert.equal(cached.role, "admin")
      assert.equal(cached.pass, "unit-admin-pass")
      assert.equal(cached.helper, "unit-admin-pass")

      await page.evaluate((rows) => {
        localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows))
      }, sampleComments(22))
      await page.reload({ waitUntil: "networkidle0" })
      await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"), { timeout: 8000 })
      await page.evaluate(() => {
        window.BWComments.openDrawer()
      })
      await page.waitForSelector("#bwCmtSubmitGh", { timeout: 8000 })
      page.__feedbackMock = {
        status: 201,
        body: { ok: true, number: 35, html_url: "https://github.com/forgotsky/badminton-wiki/issues/35" },
      }
      await page.click("#bwCmtSubmitGh")
      await page.waitForFunction(() => {
        const banner = document.getElementById("bwCmtSubmitBanner")
        return banner && !banner.hidden && /已自动提交到 GitHub：Issue #35/.test(banner.innerText || "")
      }, { timeout: 8000 })
      const success = await page.evaluate(() => {
        const stored = JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]")
        const banner = document.getElementById("bwCmtSubmitBanner")
        const link = banner && banner.querySelector("a")
        return {
          stored,
          banner: banner ? banner.innerText : "",
          href: link ? link.getAttribute("href") : "",
          target: link ? link.getAttribute("target") : "",
          rel: link ? link.getAttribute("rel") : "",
        }
      })
      assert.equal(posted.length, 1)
      assert.equal(posted[0].url, "https://kp.renewshuttle.cn/api/badminton-feedback")
      assert.equal(posted[0].method, "POST")
      assert.equal(posted[0].headers["x-admin-auth"], "unit-admin-pass")
      const payload = JSON.parse(posted[0].body)
      assert.match(payload.title, /^\[页面意见\] 22 条界面修改建议/)
      assert.equal(payload.body.includes("其余意见"), false)
      for (let i = 1; i <= 22; i++) {
        assert.equal(payload.body.includes("第" + i + "条中文意见需要完整提交"), true)
      }
      assert.equal(success.stored.every((c) => c.status === "resolved" && c.issueNumber === 35), true)
      assert.match(success.banner, /已自动提交到 GitHub：Issue #35/)
      assert.equal(success.href, "https://github.com/forgotsky/badminton-wiki/issues/35")
      assert.equal(success.target, "_blank")
      assert.match(success.rel, /noopener/)
    })

    await withAdminPage(browser, origin, async (page, posted) => {
      await page.evaluate((rows) => {
        localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows))
      }, sampleComments(2))
      await page.reload({ waitUntil: "networkidle0" })
      await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"), { timeout: 8000 })
      await page.evaluate(() => window.BWComments.openDrawer())
      page.__feedbackMock = { status: 401, body: { ok: false, error: "unauthorized" } }
      await page.click("#bwCmtSubmitGh")
      await page.waitForSelector("#bwCmtPassModal.on", { timeout: 8000 })
      const denied = await page.evaluate(() => ({
        pass: localStorage.getItem("bw-admin-passcode") || sessionStorage.getItem("bw-admin-passcode"),
        helper: window.BWRole.getAdminPasscode(),
        banner: (document.getElementById("bwCmtSubmitBanner") || {}).innerText || "",
        modal: document.getElementById("bwCmtPassModal").classList.contains("on"),
        stored: JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]"),
      }))
      assert.equal(posted.length, 1)
      assert.equal(denied.pass, null)
      assert.equal(denied.helper, "")
      assert.equal(denied.modal, true)
      assert.match(denied.banner, /管理员口令验证失败，请重新输入/)
      assert.equal(denied.stored.every((c) => c.status === "open"), true)
    })

    await withAdminPage(browser, origin, async (page, posted) => {
      await page.evaluate((rows) => {
        localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows))
      }, sampleComments(3))
      await page.reload({ waitUntil: "networkidle0" })
      await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"), { timeout: 8000 })
      await page.evaluate(() => window.BWComments.openDrawer())
      page.__feedbackMock = { status: 503, body: { ok: false, error: "server_token_not_configured" } }
      await page.click("#bwCmtSubmitGh")
      await page.waitForFunction(() => {
        const banner = document.getElementById("bwCmtSubmitBanner")
        return banner && !banner.hidden && /服务器暂未配置 Token/.test(banner.innerText || "")
      }, { timeout: 8000 })
      const failed = await page.evaluate(() => ({
        stored: JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]"),
        banner: (document.getElementById("bwCmtSubmitBanner") || {}).innerText || "",
        disabled: document.getElementById("bwCmtSubmitGh").disabled,
        label: document.getElementById("bwCmtSubmitGh").textContent,
        pass: localStorage.getItem("bw-admin-passcode"),
      }))
      assert.equal(posted.length, 1)
      assert.equal(failed.stored.every((c) => c.status === "open"), true)
      assert.match(failed.banner, /服务器暂未配置 Token，请稍后再试/)
      assert.equal(failed.disabled, false)
      assert.equal(failed.label, "提交到 GitHub 意见单")
      assert.equal(failed.pass, "unit-admin-pass")
    })

    await withAdminPage(browser, origin, async (page) => {
      await page.evaluate(() => {
        sessionStorage.removeItem("bw-admin-passcode")
        localStorage.removeItem("bw-admin-passcode")
        localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify([{
          id: "need-pass",
          num: 1,
          page: "/hub/#tab=novice",
          tab: "novice",
          note: "缺少会话口令时应弹出输入框",
          status: "open",
          selector: "#bwExportNovicePdf",
          createdAt: "2026-12-27T00:00:00.000Z",
        }]))
      })
      await page.reload({ waitUntil: "networkidle0" })
      await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"), { timeout: 8000 })
      await page.evaluate(() => window.BWComments.openDrawer())
      await page.click("#bwCmtSubmitGh")
      await page.waitForSelector("#bwCmtPassModal.on #bwCmtPassInput", { timeout: 8000 })
      await page.type("#bwCmtPassInput", "wrong-pass")
      await page.click("#bwCmtPassOk")
      await page.waitForFunction(() => /口令不正确/.test((document.getElementById("bwCmtPassErr") || {}).textContent || ""), { timeout: 8000 })
      const wrong = await page.evaluate(() => ({
        err: document.getElementById("bwCmtPassErr").textContent,
        pass: localStorage.getItem("bw-admin-passcode") || sessionStorage.getItem("bw-admin-passcode"),
        prompt: typeof window.prompt,
      }))
      assert.equal(wrong.err, "口令不正确")
      assert.equal(wrong.pass, null)

      await page.evaluate(() => window.BWRole.setAdmin(false))
      await page.waitForFunction(() => localStorage.getItem("bw-admin-role") !== "admin", { timeout: 8000 })
      const loggedOut = await page.evaluate(() => ({
        role: localStorage.getItem("bw-admin-role"),
        localPass: localStorage.getItem("bw-admin-passcode"),
        sessionPass: sessionStorage.getItem("bw-admin-passcode"),
        helper: window.BWRole.getAdminPasscode(),
      }))
      assert.equal(loggedOut.role, null)
      assert.equal(loggedOut.localPass, null)
      assert.equal(loggedOut.sessionPass, null)
      assert.equal(loggedOut.helper, "")
    })
  } finally {
    await browser.close()
    server.close()
  }
})

test("comment mode passcode confirm button click submits mocked feedback", { timeout: 90000 }, async (t) => {
  if (!CHROME) {
    t.skip("Chrome is required for feedback submission tests")
    return
  }
  const { server, origin } = await startServer()
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  })
  const viewports = [
    { name: "mobile", width: 390, height: 844, isMobile: true, hasTouch: true },
    { name: "desktop", width: 1280, height: 800, isMobile: false, hasTouch: false },
  ]
  try {
    for (const viewport of viewports) {
      const page = await browser.newPage()
      await page.setViewport(viewport)
      const posted = []
      await page.setRequestInterception(true)
      page.on("request", (req) => {
        if (req.url().indexOf("/api/badminton-feedback") >= 0) {
          if (req.method() === "OPTIONS") {
            req.respond({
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
          posted.push({
            url: req.url(),
            method: req.method(),
            headers: req.headers(),
            body: req.postData() || "",
          })
          req.respond({
            status: 201,
            contentType: "application/json",
            headers: { "Access-Control-Allow-Origin": "*" },
            body: JSON.stringify({ ok: true, number: 36, html_url: "https://github.com/forgotsky/badminton-wiki/issues/36" }),
          })
          return
        }
        req.continue()
      })
      try {
        await page.goto(origin + "/hub/", { waitUntil: "networkidle0" })
        await page.evaluate((rows) => {
          localStorage.setItem("bw-admin-role", "admin")
          sessionStorage.removeItem("bw-admin-passcode")
          localStorage.removeItem("bw-admin-passcode")
          localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows))
        }, sampleComments(2))
        await page.reload({ waitUntil: "networkidle0" })
        await page.waitForFunction(() => window.BWComments && window.BWRole && document.getElementById("bwCmtToggle"), { timeout: 8000 })
        await page.evaluate(() => {
          window.BWRole.verifyAdminPasscode = (pass) => Promise.resolve(String(pass) === "typed-admin-pass")
        })
        await page.click("#bwCmtToggle")
        await page.waitForFunction(() => document.body.classList.contains("bw-cmt-mode") && /评论中/.test((document.getElementById("bwCmtToggle") || {}).innerText || ""), { timeout: 8000 })
        await page.click("#bwCmtOpenList")
        await page.waitForSelector("#bwCmtDrawer:not([hidden]) #bwCmtSubmitGh", { timeout: 8000 })
        const stillMode = await page.evaluate(() => ({
          mode: document.body.classList.contains("bw-cmt-mode"),
          pass: window.BWRole.getAdminPasscode(),
          drawer: !document.getElementById("bwCmtDrawer").hidden,
        }))
        assert.equal(stillMode.mode, true)
        assert.equal(stillMode.pass, "")
        assert.equal(stillMode.drawer, true)
        await page.click("#bwCmtSubmitGh")
        await page.waitForSelector("#bwCmtPassModal.on #bwCmtPassInput", { timeout: 8000 })
        await page.click("#bwCmtPassInput")
        await page.type("#bwCmtPassInput", "typed-admin-pass")
        await page.click("#bwCmtPassOk")
        await page.waitForFunction(() => {
          const banner = document.getElementById("bwCmtSubmitBanner")
          return banner && !banner.hidden && /已自动提交到 GitHub：Issue #36/.test(banner.innerText || "")
        }, { timeout: 8000 })
        const success = await page.evaluate(() => {
          const banner = document.getElementById("bwCmtSubmitBanner")
          return {
            mode: document.body.classList.contains("bw-cmt-mode"),
            banner: banner ? banner.innerText : "",
            pass: localStorage.getItem("bw-admin-passcode"),
            helper: window.BWRole.getAdminPasscode(),
            stored: JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]"),
          }
        })
        assert.equal(posted.length, 1, viewport.name + " should POST once")
        assert.equal(posted[0].url, "https://kp.renewshuttle.cn/api/badminton-feedback")
        assert.equal(posted[0].method, "POST")
        assert.equal(posted[0].headers["x-admin-auth"], "typed-admin-pass")
        assert.equal(success.mode, true)
        assert.equal(success.pass, "typed-admin-pass")
        assert.equal(success.helper, "typed-admin-pass")
        assert.match(success.banner, /已自动提交到 GitHub：Issue #36/)
        assert.equal(success.stored.every((c) => c.status === "resolved" && c.issueNumber === 36), true)
      } finally {
        await page.close()
      }
    }
  } finally {
    await browser.close()
    server.close()
  }
})

test("admin login persists passcode, logout clears it, legacy modal and 502 detail work", { timeout: 90000 }, async (t) => {
  if (!CHROME) {
    t.skip("Chrome is required for feedback submission tests")
    return
  }
  const { server, origin } = await startServer()
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  })
  try {
    const page = await browser.newPage()
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
    const posted = []
    await page.setRequestInterception(true)
    page.on("request", (req) => {
      if (req.url().indexOf("/api/badminton-feedback") >= 0) {
        if (req.method() === "OPTIONS") {
          req.respond({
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
        posted.push({
          url: req.url(),
          method: req.method(),
          headers: req.headers(),
          body: req.postData() || "",
        })
        const mock = page.__feedbackMock || {
          status: 201,
          body: { ok: true, number: 37, html_url: "https://github.com/forgotsky/badminton-wiki/issues/37" },
        }
        req.respond({
          status: mock.status,
          contentType: "application/json",
          headers: { "Access-Control-Allow-Origin": "*" },
          body: JSON.stringify(mock.body || {}),
        })
        return
      }
      req.continue()
    })

    await page.goto(origin + "/hub/", { waitUntil: "networkidle0" })
    await page.evaluate((rows) => {
      localStorage.removeItem("bw-admin-role")
      localStorage.removeItem("bw-admin-passcode")
      sessionStorage.removeItem("bw-admin-passcode")
      localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows))
    }, sampleComments(1))
    await page.reload({ waitUntil: "networkidle0" })
    await page.waitForFunction(() => window.BWRole && document.getElementById("bwRoleBtn"), { timeout: 8000 })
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
    await page.waitForSelector("#bwAdminModal.on #bwAdminPass", { timeout: 8000 })
    await page.type("#bwAdminPass", "login-admin-pass")
    await page.click("#bwAdminOk")
    await page.waitForFunction(() => localStorage.getItem("bw-admin-role") === "admin" && document.getElementById("bwCmtToggle"), { timeout: 8000 })
    const loggedIn = await page.evaluate(() => ({
      localPass: localStorage.getItem("bw-admin-passcode"),
      sessionPass: sessionStorage.getItem("bw-admin-passcode"),
      helper: window.BWRole.getAdminPasscode(),
    }))
    assert.equal(loggedIn.localPass, "login-admin-pass")
    assert.equal(loggedIn.sessionPass, null)
    assert.equal(loggedIn.helper, "login-admin-pass")

    await page.evaluate(() => window.BWComments.openDrawer())
    await page.waitForSelector("#bwCmtSubmitGh", { timeout: 8000 })
    page.__feedbackMock = {
      status: 201,
      body: { ok: true, number: 37, html_url: "https://github.com/forgotsky/badminton-wiki/issues/37" },
    }
    await page.click("#bwCmtSubmitGh")
    await page.waitForFunction(() => {
      const banner = document.getElementById("bwCmtSubmitBanner")
      return banner && !banner.hidden && /已自动提交到 GitHub：Issue #37/.test(banner.innerText || "")
    }, { timeout: 8000 })
    const noModal = await page.evaluate(() => ({
      modal: document.getElementById("bwCmtPassModal").classList.contains("on"),
      banner: (document.getElementById("bwCmtSubmitBanner") || {}).innerText || "",
    }))
    assert.equal(posted.length, 1)
    assert.equal(posted[0].headers["x-admin-auth"], "login-admin-pass")
    assert.equal(noModal.modal, false)
    assert.match(noModal.banner, /Issue #37/)

    await page.evaluate((rows) => {
      localStorage.setItem("bw-admin-role", "admin")
      localStorage.removeItem("bw-admin-passcode")
      sessionStorage.removeItem("bw-admin-passcode")
      localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows))
    }, sampleComments(1))
    await page.reload({ waitUntil: "networkidle0" })
    await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"), { timeout: 8000 })
    await page.evaluate(() => {
      window.BWRole.verifyAdminPasscode = (pass) => Promise.resolve(String(pass) === "typed-admin-pass")
    })
    await page.click("#bwCmtToggle")
    await page.waitForFunction(() => document.body.classList.contains("bw-cmt-mode"), { timeout: 8000 })
    await page.click("#bwCmtOpenList")
    await page.waitForSelector("#bwCmtDrawer:not([hidden]) #bwCmtSubmitGh", { timeout: 8000 })
    await page.click("#bwCmtSubmitGh")
    await page.waitForSelector("#bwCmtPassModal.on #bwCmtPassInput", { timeout: 8000 })
    const upgradeCopy = await page.evaluate(() => document.getElementById("bwCmtPassModal").innerText || "")
    assert.match(upgradeCopy, /确认后将记住在本机，退出管理员时自动清除。/)
    await page.click("#bwCmtPassInput")
    await page.type("#bwCmtPassInput", "typed-admin-pass")
    await page.click("#bwCmtPassOk")
    await page.waitForFunction(() => localStorage.getItem("bw-admin-passcode") === "typed-admin-pass", { timeout: 8000 })
    const upgraded = await page.evaluate(() => ({
      mode: document.body.classList.contains("bw-cmt-mode"),
      localPass: localStorage.getItem("bw-admin-passcode"),
      modal: document.getElementById("bwCmtPassModal").classList.contains("on"),
    }))
    assert.equal(upgraded.mode, true)
    assert.equal(upgraded.localPass, "typed-admin-pass")
    assert.equal(upgraded.modal, false)

    await page.evaluate((rows) => {
      localStorage.setItem("yyjf_admin_comments_v1", JSON.stringify(rows))
    }, sampleComments(1))
    await page.reload({ waitUntil: "networkidle0" })
    await page.waitForFunction(() => window.BWComments && document.getElementById("bwCmtToggle"), { timeout: 8000 })
    await page.evaluate(() => window.BWComments.openDrawer())
    page.__feedbackMock = { status: 502, body: { ok: false, error: "github_upstream_timeout" } }
    await page.click("#bwCmtSubmitGh")
    await page.waitForFunction(() => {
      const banner = document.getElementById("bwCmtSubmitBanner")
      return banner && !banner.hidden && /服务端转发 GitHub 异常/.test(banner.innerText || "")
    }, { timeout: 8000 })
    const relayFail = await page.evaluate(() => ({
      banner: (document.getElementById("bwCmtSubmitBanner") || {}).innerText || "",
      stored: JSON.parse(localStorage.getItem("yyjf_admin_comments_v1") || "[]"),
    }))
    assert.match(relayFail.banner, /提交失败（服务端转发 GitHub 异常：github_upstream_timeout）/)
    assert.doesNotMatch(relayFail.banner, /请检查网络后重试/)
    assert.equal(relayFail.stored.every((c) => c.status === "open"), true)

    await page.click("#bwCmtDrawerClose")
    await page.waitForFunction(() => document.getElementById("bwCmtDrawer").hidden, { timeout: 8000 })
    await page.click("#bwRoleBtn")
    await page.waitForFunction(() => localStorage.getItem("bw-admin-role") !== "admin", { timeout: 8000 })
    const loggedOut = await page.evaluate(() => ({
      role: localStorage.getItem("bw-admin-role"),
      localPass: localStorage.getItem("bw-admin-passcode"),
      sessionPass: sessionStorage.getItem("bw-admin-passcode"),
      helper: window.BWRole.getAdminPasscode(),
    }))
    assert.equal(loggedOut.role, null)
    assert.equal(loggedOut.localPass, null)
    assert.equal(loggedOut.sessionPass, null)
    assert.equal(loggedOut.helper, "")
    await page.close()
  } finally {
    await browser.close()
    server.close()
  }
})
