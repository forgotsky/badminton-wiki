#!/usr/bin/env node
/**
 * Generate the club novice guide PDF with embedded CJK fonts via headless Chrome.
 * Usage: node scripts/generate-novice-pdf.mjs
 */
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import puppeteer from "puppeteer-core"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")
const HTML = path.join(__dirname, "novice-guide.html")
const OUT = path.join(ROOT, "passthrough/badminton-data/yyjf-novice-guide.pdf")
const PREVIEW_DIR = path.join(ROOT, "scripts/.pdf-preview")
const CHROME =
  process.env.CHROME_PATH ||
  ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) =>
    fs.existsSync(p),
  )

function fail(msg) {
  console.error(msg)
  process.exit(1)
}

if (!CHROME) fail("找不到 Chrome / Chromium，无法生成 PDF")
if (!fs.existsSync(HTML)) fail("缺少 scripts/novice-guide.html")

fs.mkdirSync(path.dirname(OUT), { recursive: true })

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none"],
})

try {
  const page = await browser.newPage()
  await page.goto("file://" + HTML, { waitUntil: "networkidle0" })
  await page.evaluateHandle("document.fonts.ready")
  await page.pdf({
    path: OUT,
    format: "A4",
    printBackground: true,
    preferCSSPageSize: true,
    margin: { top: "12mm", right: "12mm", bottom: "14mm", left: "12mm" },
  })
} finally {
  await browser.close()
}

const buf = fs.readFileSync(OUT)
if (buf.subarray(0, 5).toString() !== "%PDF-") fail("生成结果不是有效 PDF")
if (buf.length < 8000) fail("PDF 体积过小：" + buf.length)

const text = spawnSync("pdftotext", ["-layout", OUT, "-"], { encoding: "utf8" })
if (text.status !== 0) fail("pdftotext 失败：" + (text.stderr || text.stdout))
const extracted = text.stdout || ""
const required = [
  "羽翼渐丰新手三步指南",
  "第一步",
  "第二步",
  "第三步",
  "高手场",
  "新手场",
  "羽翼渐丰羽毛球俱乐部",
]
for (const token of required) {
  if (!extracted.includes(token)) fail("PDF 文本缺少：「" + token + "」\n" + extracted)
}
if (extracted.includes("\uFFFD") || /□{2,}/.test(extracted)) {
  fail("PDF 中文疑似豆腐块/替换字符")
}

const fonts = spawnSync("pdffonts", [OUT], { encoding: "utf8" })
if (fonts.status === 0) {
  const fontOut = fonts.stdout || ""
  if (!/WenQuanYi|Micro Hei|DroidSansFallback|NotoSansCJK|Source Han/i.test(fontOut)) {
    console.warn("警告：未在 pdffonts 中看到常见 CJK 字体名，继续用页面渲染核验。\n" + fontOut)
  } else {
    console.log(fontOut.trim())
  }
}

fs.mkdirSync(PREVIEW_DIR, { recursive: true })
const ppm = spawnSync("pdftoppm", ["-png", "-r", "140", OUT, path.join(PREVIEW_DIR, "page")], {
  encoding: "utf8",
})
if (ppm.status !== 0) fail("pdftoppm 失败：" + (ppm.stderr || ppm.stdout))
const pages = fs.readdirSync(PREVIEW_DIR).filter((f) => f.endsWith(".png"))
if (!pages.length) fail("未能把 PDF 渲染成 PNG")

console.log("PDF 已生成：" + OUT)
console.log("大小：" + buf.length + " bytes")
console.log("页数预览：" + pages.join(", "))
console.log("抽取文本摘要：\n" + extracted.slice(0, 600))
