import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"

const code = fs.readFileSync(new URL("./badminton-comments.js", import.meta.url), "utf8")
const roleCode = fs.readFileSync(new URL("./badminton-role.js", import.meta.url), "utf8")
const sandbox = {
  console,
  Date,
  JSON,
  Math,
  String,
  Number,
  Array,
  encodeURIComponent,
}
sandbox.globalThis = sandbox
vm.runInNewContext(code, sandbox)
const api = sandbox.BWComments

const sample = [
  {
    id: "c1",
    num: 1,
    page: "/hub/#tab=novice",
    tab: "novice",
    viewport: "390x844",
    xPct: 42.15,
    yPx: 320,
    yPct: 18.2,
    selector: "#bwExportNovicePdf",
    elementText: "导出新手资料 PDF",
    note: "按钮文案再短一点",
    status: "open",
    createdAt: "2026-12-20T00:00:00.000Z",
  },
  {
    id: "c2",
    num: 2,
    page: "/player-cards/",
    tab: "",
    viewport: "1280x800",
    xPct: 10,
    yPx: 80,
    selector: ".bw-gold-card h2",
    elementText: "选手能力卡片",
    note: "已修好",
    status: "resolved",
    createdAt: "2026-12-20T00:00:00.000Z",
  },
]

function tenChineseComments() {
  return Array.from({ length: 10 }, (_, i) => ({
    id: "c" + (i + 1),
    num: i + 1,
    page: "/hub/#tab=archive",
    tab: "archive",
    viewport: "390x844",
    xPct: 20 + i,
    yPx: 180 + i * 12,
    selector: "#bwWhoHub",
    elementText: "我的黑金战绩卡",
    note: "这里的按钮文案和间距需要再收紧一些，方便手机上查看",
    status: "open",
    createdAt: "2026-12-20T00:00:00.000Z",
  }))
}

function loginRedirectUrl(issueUrl) {
  return "https://github.com/login?return_to=" + encodeURIComponent(issueUrl)
}

test("issue title uses the 页面意见 prefix", () => {
  const title = api.buildIssueTitle(sample)
  assert.match(title, /^\[页面意见\] 1 条界面修改建议 \(\d{4}-\d{2}-\d{2}\)$/)
})

test("markdown lists open comments with selector and note in a compact line", () => {
  const md = api.buildMarkdown(sample)
  assert.match(md, /共 1 条待修改意见/)
  assert.match(md, /#bwExportNovicePdf/)
  assert.match(md, /按钮文案再短一点/)
  assert.match(md, /#1 · \/hub\/#tab=novice/)
  assert.doesNotMatch(md, /已修好/)
  assert.doesNotMatch(md, /```json/)
})

test("MAX_ISSUE_URL is at most 1500", () => {
  assert.equal(api.MAX_ISSUE_URL, 1500)
  assert.match(code, /var MAX_ISSUE_URL = 1500;/)
})

test("ten Chinese comments keep the GitHub issue URL within 1500 characters", () => {
  const url = api.buildIssueUrl(tenChineseComments())
  assert.ok(url.length <= 1500, "url length " + url.length)
  assert.match(url, /assignees=forgotsky/)
})

test("double-encoded GitHub login redirect stays under 3000 characters", () => {
  const url = api.buildIssueUrl(tenChineseComments())
  const loginUrl = loginRedirectUrl(url)
  assert.ok(url.length <= 1500, "url length " + url.length)
  assert.ok(loginUrl.length < 3000, "login redirect length " + loginUrl.length)
  assert.match(loginUrl, /^https:\/\/github\.com\/login\?return_to=/)
})

test("github issue url prefills title, label, assignee, and body", () => {
  const url = api.buildIssueUrl(sample)
  assert.equal(url.startsWith("https://github.com/forgotsky/badminton-wiki/issues/new?"), true)
  const parsed = new URL(url)
  assert.match(parsed.searchParams.get("title") || "", /^\[页面意见\]/)
  assert.equal(parsed.searchParams.get("labels"), "ui-feedback")
  assert.equal(parsed.searchParams.get("assignees"), "forgotsky")
  assert.match(parsed.searchParams.get("body") || "", /#bwExportNovicePdf/)
})

test("export textarea is selectable and copy runs synchronously before clipboard", () => {
  assert.match(code, /id="bwCmtExportText" inputmode="none"/)
  assert.doesNotMatch(code, /id="bwCmtExportText"[^>]*readonly/)
  assert.match(code, /function syncCopyFromTextarea\(ta\)/)
  assert.match(code, /ta\.focus\(\{ preventScroll: true \}\)/)
  assert.match(code, /ta\.setSelectionRange\(0, \(ta\.value \|\| ""\)\.length\)/)
  assert.match(code, /document\.execCommand\("copy"\)/)
  const copyFn = code.slice(code.indexOf("function copyMarkdownNow"), code.indexOf("function downloadStamp"))
  const syncAt = copyFn.indexOf("syncCopyFromTextarea")
  const clipAt = copyFn.indexOf("navigator.clipboard.writeText")
  assert.ok(syncAt >= 0 && clipAt > syncAt, "clipboard writeText must run after synchronous copy")
  assert.match(code, /showExportBox\(md, false\)/)
})

test("export box includes copy, share, download, GitHub link, and hide actions", () => {
  assert.match(code, /id="bwCmtExportSelect">复制全部</)
  assert.match(code, /id="bwCmtExportShare"[^>]*>分享给 贲</)
  assert.match(code, /id="bwCmtExportDownload">下载文本</)
  assert.match(code, /id="bwCmtGhDirectLink"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/)
  assert.match(code, />直接打开 GitHub 意见单</)
  assert.match(code, /id="bwCmtExportHide">收起</)
  assert.match(code, /id="bwCmtExportStatus"/)
  assert.match(code, /navigator\.share\(\{ title: "羽翼渐丰页面意见", text: text \}\)/)
  assert.match(code, /yyjf-comments-" \+ downloadStamp\(\) \+ "\.txt"/)
  assert.match(code, /typeof navigator\.share === "function"/)
})

test("GitHub submit opens a blank tab without noopener and keeps a native link", () => {
  assert.match(code, /win = window\.open\(url, "_blank"\)/)
  assert.doesNotMatch(code, /window\.open\([^)]*noopener/)
  assert.match(code, /win\.opener = null/)
  assert.match(code, /if \(win\) \{/)
  assert.match(code, /location\.href = url/)
  assert.match(code, /setGhDirectLink\(url\)/)
})

test("comments script cache-buster is v=30", () => {
  assert.match(roleCode, /abs\.search = "v=30"/)
  assert.match(roleCode, /\?v=30|"v=30"/)
  assert.match(roleCode, /withCommentsVersion/)
})

test("storage key stays yyjf_admin_comments_v1", () => {
  assert.equal(api.STORE_KEY, "yyjf_admin_comments_v1")
  assert.match(code, /var STORE_KEY = "yyjf_admin_comments_v1"/)
})
