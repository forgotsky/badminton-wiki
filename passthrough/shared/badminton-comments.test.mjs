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
  "手机提交意见单不要再跳到 GitHub 超长链接",
  "二十一条中文意见也要完整进入意见单正文",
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

function assertAllCommentsInBody(count) {
  const rows = realisticChineseComments(count)
  const payload = api.buildFeedbackPayload(rows)
  const body = payload.body
  assert.match(payload.title, /^\[页面意见\] /)
  assert.equal(body.includes("其余意见"), false)
  assert.doesNotMatch(body, /issues\/new/)
  for (let i = 1; i <= count; i++) {
    assert.match(body, new RegExp("#" + i + "\\. \\["))
    assert.equal(body.includes(rows[i - 1].note), true, "missing note #" + i)
  }
  return { payload, body, length: body.length }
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

test("feedback relay URL is the Sky HTTPS endpoint", () => {
  assert.equal(api.FEEDBACK_URL, "https://kp.renewshuttle.cn/api/badminton-feedback")
  assert.match(code, /https:\/\/kp\.renewshuttle\.cn\/api\/badminton-feedback/)
  assert.doesNotMatch(code, /MAX_ISSUE_URL/)
  assert.doesNotMatch(code, /issues\/new/)
  assert.doesNotMatch(code, /window\.open\(/)
})

test("GitHub issue body uses compact page tags, timestamps, and omits coordinates", () => {
  const body = api.buildIssueBody(sample)
  assert.match(body, /#1\. \[hub\/novice \| #bwExportNovicePdf\] 按钮文案再短一点/)
  assert.match(body, /提交日期：\d{4}-\d{2}-\d{2}/)
  assert.match(body, /时间：2026-12-20 00:00:00 UTC/)
  assert.doesNotMatch(body, /42\.2%|320px|\/badminton-wiki\//)
  assert.doesNotMatch(body, /#tab=novice/)
  const md = api.buildMarkdown(sample)
  assert.match(md, /42\.2%\/320px|#bwExportNovicePdf/)
})

test("seven realistic Chinese comments stay fully in the feedback body", () => {
  const fitted = assertAllCommentsInBody(7)
  assert.equal(api.buildIssueBody(realisticChineseComments(7)), fitted.body)
})

test("fifteen realistic Chinese comments stay fully in the feedback body", () => {
  assertAllCommentsInBody(15)
})

test("twenty-plus realistic Chinese comments have zero truncation", () => {
  const fitted = assertAllCommentsInBody(22)
  assert.ok(fitted.length > 700, "body should keep the full markdown, got " + fitted.length)
  assert.equal(fitted.body.includes(REALISTIC_NOTES[21]), true)
})

test("comment drawer keeps only GitHub submit and clear-resolved actions", () => {
  assert.match(code, /id="bwCmtSubmitGh">提交到 GitHub 意见单</)
  assert.match(code, /id="bwCmtClearResolved">清空已解决</)
  assert.doesNotMatch(code, /id="bwCmtCopy"/)
  assert.doesNotMatch(code, /一键复制给 贲/)
  assert.doesNotMatch(code, /id="bwCmtExportBox"/)
  assert.doesNotMatch(code, /id="bwCmtExportText"/)
  assert.doesNotMatch(code, /id="bwCmtExportSelect"/)
  assert.doesNotMatch(code, /id="bwCmtExportShare"/)
  assert.doesNotMatch(code, /id="bwCmtExportDownload"/)
  assert.doesNotMatch(code, /id="bwCmtGhDirectLink"/)
  assert.doesNotMatch(code, /id="bwCmtExportHide"/)
  assert.doesNotMatch(code, /复制全部/)
  assert.doesNotMatch(code, /分享给 贲/)
  assert.doesNotMatch(code, /下载文本/)
})

test("GitHub submit POSTs JSON with the raw admin passcode header", () => {
  assert.match(code, /fetch\(FEEDBACK_URL, \{/)
  assert.match(code, /method: "POST"/)
  assert.match(code, /"Content-Type": "application\/json"/)
  assert.match(code, /"X-Admin-Auth": passcode/)
  assert.match(code, /JSON\.stringify\(payload\)/)
  assert.match(code, /当前没有待提交的意见/)
  assert.match(code, /提交中…/)
  assert.match(code, /已自动提交到 GitHub：Issue #/)
  assert.match(code, /管理员口令验证失败，请重新输入/)
  assert.match(code, /服务器暂未配置 Token，请稍后再试/)
  assert.match(code, /提交失败，请检查网络后重试/)
  assert.match(code, /提交失败（服务端转发 GitHub 异常：/)
  assert.match(code, /确认后将记住在本机，退出管理员时自动清除。/)
  assert.doesNotMatch(code, /口令只保存在本次浏览器会话中/)
  assert.match(code, /id="bwCmtPassInput"/)
  assert.match(code, /type="password"/)
  assert.doesNotMatch(code, /window\.prompt/)
  assert.match(code, /target="_blank" rel="noopener"/)
})

test("comments script cache-buster is v=34", () => {
  assert.match(roleCode, /abs\.search = "v=34"/)
  assert.match(roleCode, /\?v=34|"v=34"/)
  assert.match(roleCode, /withCommentsVersion/)
})

test("comment mode click whitelist includes the passcode modal", () => {
  assert.match(code, /function onDocClick\(ev\) \{[\s\S]*#bwCmtPassModal, \.bw-modal/)
  assert.match(code, /function dropPin\(ev, forcedTarget\) \{[\s\S]*#bwCmtPassModal, \.bw-modal/)
  assert.match(code, /function onOverlayClick\(ev\) \{[\s\S]*passModalOpen\(\)/)
  assert.match(code, /function onOverlayClick\(ev\) \{[\s\S]*#bwCmtPassModal, \.bw-modal/)
})

test("archive tab label is 赛事战绩", () => {
  assert.match(roleCode, /\{ id: "archive", label: "赛事战绩" \}/)
  assert.match(code, /if \(tab === "archive"\) return "赛事战绩"/)
})

test("storage key stays yyjf_admin_comments_v1", () => {
  assert.equal(api.STORE_KEY, "yyjf_admin_comments_v1")
  assert.match(code, /var STORE_KEY = "yyjf_admin_comments_v1"/)
})
