import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"

const code = fs.readFileSync(new URL("./badminton-comments.js", import.meta.url), "utf8")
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

test("ten Chinese comments keep the GitHub issue URL within 3000 characters", () => {
  const many = Array.from({ length: 10 }, (_, i) => ({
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
  const url = api.buildIssueUrl(many)
  assert.ok(url.length <= 3000, "url length " + url.length)
  assert.match(url, /assignees=forgotsky/)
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
