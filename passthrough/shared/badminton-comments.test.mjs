import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import { spawnSync } from "node:child_process"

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
  decodeURIComponent,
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

const REALISTIC_PAGES = [
  { page: "/badminton-wiki/hub/#tab=novice", tab: "novice", selector: "#bwExportNovicePdf", elementText: "下载新手资料 PDF（羽毛球入门百科3件套）" },
  { page: "/badminton-wiki/hub/#tab=archive", tab: "archive", selector: "#bwWhoHub", elementText: "我的黑金战绩卡" },
  { page: "/player-cards/", tab: "", selector: ".bw-gold-card h2", elementText: "选手能力卡片标题过长需要缩短" },
  { page: "/photo-gallery/", tab: "", selector: "#bwFindSelf", elementText: "找自己" },
  { page: "/planD-demo/", tab: "", selector: "#bwPlanDStart", elementText: "开始分队" },
  { page: "/nanbeidazhan/", tab: "", selector: "", elementText: "南北大战报名名单" },
  { page: "/ab-tournament/", tab: "", selector: "#bwAbExport", elementText: "导出对阵表" },
]

const REALISTIC_NOTES = [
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
]

function realisticChineseComments(count) {
  return Array.from({ length: count }, (_, i) => {
    const meta = REALISTIC_PAGES[i % REALISTIC_PAGES.length]
    return {
      id: "c" + (i + 1),
      num: i + 1,
      page: meta.page,
      tab: meta.tab,
      viewport: i % 2 === 0 ? "390x844" : "1280x800",
      xPct: 18.4 + i,
      yPx: 180 + i * 12,
      selector: meta.selector,
      elementText: meta.elementText,
      note: REALISTIC_NOTES[i % REALISTIC_NOTES.length],
      status: "open",
      createdAt: "2026-12-27T00:00:00.000Z",
    }
  })
}

function decodedIssueBody(url) {
  return new URL(url).searchParams.get("body") || ""
}

function assertAllCommentsFit(count) {
  const rows = realisticChineseComments(count)
  const url = api.buildIssueUrl(rows)
  const body = decodedIssueBody(url)
  assert.ok(url.length <= 7000, count + "-comment url length " + url.length)
  assert.equal(body.includes("其余意见"), false)
  for (let i = 1; i <= count; i++) {
    assert.match(body, new RegExp("#" + i + "\\. \\["))
    assert.equal(body.includes(rows[i - 1].note), true, "missing note #" + i)
  }
  return { url, body, length: url.length }
}

function githubHeadStatus(issueUrl) {
  const result = spawnSync("curl", ["-sI", "-o", "/dev/null", "-w", "%{http_code}", issueUrl], {
    encoding: "utf8",
  })
  assert.equal(result.status, 0, result.stderr || "curl failed")
  return Number(String(result.stdout || "").trim())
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

test("MAX_ISSUE_URL is 7000", () => {
  assert.equal(api.MAX_ISSUE_URL, 7000)
  assert.match(code, /var MAX_ISSUE_URL = 7000;/)
})

test("GitHub issue body uses compact page tags and omits coordinates", () => {
  const body = api.buildIssueBody(sample)
  assert.match(body, /#1\. \[hub\/novice \| #bwExportNovicePdf\] 按钮文案再短一点/)
  assert.doesNotMatch(body, /42\.2%|320px|\/badminton-wiki\//)
  assert.doesNotMatch(body, /#tab=novice/)
  const md = api.buildMarkdown(sample)
  assert.match(md, /42\.2%\/320px|#bwExportNovicePdf/)
})

test("seven realistic Chinese comments fit in one GitHub issue URL without truncation", () => {
  const fitted = assertAllCommentsFit(7)
  assert.match(fitted.url, /assignees=forgotsky/)
  assert.equal(api.buildIssueBody(realisticChineseComments(7)), fitted.body)
})

test("fifteen realistic Chinese comments fit in one GitHub issue URL without truncation", () => {
  const fitted = assertAllCommentsFit(15)
  assert.match(fitted.url, /assignees=forgotsky/)
})

test("twenty realistic Chinese comments stay within 7000 URL characters", () => {
  assertAllCommentsFit(20)
})

test("github issue url prefills title, label, assignee, and compact body", () => {
  const url = api.buildIssueUrl(sample)
  assert.equal(url.startsWith("https://github.com/forgotsky/badminton-wiki/issues/new?"), true)
  const parsed = new URL(url)
  assert.match(parsed.searchParams.get("title") || "", /^\[页面意见\]/)
  assert.equal(parsed.searchParams.get("labels"), "ui-feedback")
  assert.equal(parsed.searchParams.get("assignees"), "forgotsky")
  assert.match(parsed.searchParams.get("body") || "", /#bwExportNovicePdf/)
  assert.match(parsed.searchParams.get("body") || "", /\[hub\/novice \| #bwExportNovicePdf\]/)
  assert.ok(url.length <= 7000, "url length " + url.length)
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

test("comments script cache-buster is v=31", () => {
  assert.match(roleCode, /abs\.search = "v=31"/)
  assert.match(roleCode, /\?v=31|"v=31"/)
  assert.match(roleCode, /withCommentsVersion/)
})

test("storage key stays yyjf_admin_comments_v1", () => {
  assert.equal(api.STORE_KEY, "yyjf_admin_comments_v1")
  assert.match(code, /var STORE_KEY = "yyjf_admin_comments_v1"/)
})

test("live GitHub accepts 7-comment and 15-comment issue URLs", () => {
  for (const count of [7, 15]) {
    const { url, length } = assertAllCommentsFit(count)
    const status = githubHeadStatus(url)
    assert.ok(status === 302 || status === 200, count + "-comment GitHub status " + status + " len=" + length)
    assert.notEqual(status, 414)
    assert.notEqual(status, 400)
  }
})
