/* Admin-only Figma-style pin comments. Hidden entirely in Player View. */
(function (global) {
  "use strict";

  var STORE_KEY = "yyjf_admin_comments_v1";
  var FOCUS_KEY = "yyjf_admin_comment_focus";
  var ISSUE_BASE = "https://github.com/forgotsky/badminton-wiki/issues/new";
  var MAX_ISSUE_URL = 7000;
  var MODE = false;
  var DRAFT = null;
  var ACTIVE_ID = "";
  var EDITING = false;
  var FILTER_SCOPE = "page";
  var FILTER_STATUS = "open";
  var BOUND = false;
  var LAST_ISSUE_URL = "";
  var LAST_MARKDOWN = "";

  function $(id) { return document.getElementById(id); }
  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function isAdmin() {
    if (global.BWRole && typeof global.BWRole.isAdmin === "function") return !!global.BWRole.isAdmin();
    try { return localStorage.getItem("bw-admin-role") === "admin"; } catch (e) { return false; }
  }

  function toast(msg) {
    if (global.BWRole && typeof global.BWRole.toast === "function") {
      global.BWRole.toast(msg);
      return;
    }
    var el = $("bwToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "bwToast";
      el.className = "bw-toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("on");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove("on"); }, 1800);
  }

  function pageKey() {
    return (location.pathname || "") + (location.hash || "");
  }

  function currentTab() {
    if (global.BWRole && typeof global.BWRole.currentTab === "function") {
      var p = location.pathname || "";
      if (/\/hub\/?$/.test(p) || /\/hub\/index\.html$/.test(p)) return global.BWRole.currentTab();
    }
    return "";
  }

  function viewportLabel() {
    return String(window.innerWidth || 0) + "x" + String(window.innerHeight || 0);
  }

  function todayStamp() {
    var d = new Date();
    var m = String(d.getMonth() + 1);
    var day = String(d.getDate());
    if (m.length < 2) m = "0" + m;
    if (day.length < 2) day = "0" + day;
    return d.getFullYear() + "-" + m + "-" + day;
  }

  function uid() {
    return "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function cssEscape(value) {
    if (global.CSS && typeof CSS.escape === "function") return CSS.escape(value);
    return String(value).replace(/[^a-zA-Z0-9_-]/g, "\\$&");
  }

  function readStore() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (e) {
      return [];
    }
  }

  function writeStore(list) {
    localStorage.setItem(STORE_KEY, JSON.stringify(list || []));
    document.dispatchEvent(new CustomEvent("yyjf-admin-comments-change"));
  }

  function nextNum(list) {
    var max = 0;
    (list || []).forEach(function (c) {
      var n = Number(c && c.num) || 0;
      if (n > max) max = n;
    });
    return max + 1;
  }

  function openComments(list) {
    return (list || []).filter(function (c) { return c && c.status !== "resolved"; });
  }

  function pageUrl(comment) {
    var origin = (typeof location !== "undefined" && location.origin) ? location.origin : "";
    var page = (comment && comment.page) || (typeof location !== "undefined" ? pageKey() : "");
    if (/^https?:/i.test(page)) return page;
    return origin + page;
  }

  function snippetOf(el) {
    if (!el) return "";
    var t = (el.innerText || el.textContent || el.getAttribute("aria-label") || el.getAttribute("alt") || el.getAttribute("title") || "")
      .replace(/\s+/g, " ")
      .trim();
    if (t.length > 60) t = t.slice(0, 60);
    return t;
  }

  function uniqueSelector(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el === document.body) return "body";
    if (el === document.documentElement) return "html";
    if (el.id) {
      var idSel = "#" + cssEscape(el.id);
      try {
        if (document.querySelectorAll(idSel).length === 1) return idSel;
      } catch (e) {}
    }
    var classNames = [];
    if (el.classList && el.classList.length) {
      Array.prototype.forEach.call(el.classList, function (c) {
        if (c && c !== "on" && c.indexOf("bw-cmt") !== 0) classNames.push(c);
      });
    }
    if (classNames.length) {
      var clsSel = el.tagName.toLowerCase() + "." + classNames.slice(0, 3).map(cssEscape).join(".");
      try {
        if (document.querySelectorAll(clsSel).length === 1) return clsSel;
      } catch (e) {}
      var parent = el.parentElement;
      if (parent) {
        var nested = "";
        if (parent.id) nested = "#" + cssEscape(parent.id) + " > " + clsSel;
        else if (parent.classList && parent.classList.length) {
          nested = parent.tagName.toLowerCase() + "." + cssEscape(parent.classList[0]) + " > " + clsSel;
        }
        if (nested) {
          try {
            if (document.querySelectorAll(nested).length === 1) return nested;
          } catch (e2) {}
        }
      }
    }
    var parts = [];
    var node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement && parts.length < 6) {
      var part = node.tagName.toLowerCase();
      if (node.id) {
        parts.unshift("#" + cssEscape(node.id));
        break;
      }
      var usable = [];
      if (node.classList) {
        Array.prototype.forEach.call(node.classList, function (c) {
          if (c && c !== "on" && c.indexOf("bw-cmt") !== 0) usable.push(c);
        });
      }
      if (usable.length) part += "." + cssEscape(usable[0]);
      var host = node.parentElement;
      if (host) {
        var same = Array.prototype.filter.call(host.children, function (ch) {
          return ch.tagName === node.tagName;
        });
        if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(node) + 1) + ")";
      }
      parts.unshift(part);
      var sel = parts.join(" > ");
      try {
        if (document.querySelectorAll(sel).length === 1) return sel;
      } catch (e3) {}
      node = host;
    }
    return parts.join(" > ") || el.tagName.toLowerCase();
  }

  function docSize() {
    var doc = document.documentElement;
    var body = document.body;
    return {
      w: Math.max(doc.scrollWidth, body ? body.scrollWidth : 0, window.innerWidth || 0, 1),
      h: Math.max(doc.scrollHeight, body ? body.scrollHeight : 0, window.innerHeight || 0, 1)
    };
  }

  function pinPageMatch(comment) {
    if (!comment) return false;
    var key = pageKey();
    if (comment.page === key) return true;
    var path = location.pathname || "";
    var stored = String(comment.page || "");
    if (stored.split("#")[0] !== path && stored.split("#")[0] !== path.replace(/index\.html$/, "")) return false;
    if (/\/hub\/?$/.test(path) || /\/hub\/index\.html$/.test(path)) {
      return String(comment.tab || "") === String(currentTab() || "");
    }
    return stored.split("#")[0] === path || stored.indexOf(path) === 0;
  }

  function visiblePins() {
    return readStore().filter(pinPageMatch);
  }

  function findComment(id) {
    var list = readStore();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  function upsertComment(comment) {
    var list = readStore();
    var found = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === comment.id) {
        list[i] = comment;
        found = true;
        break;
      }
    }
    if (!found) list.push(comment);
    writeStore(list);
    return comment;
  }

  function removeComment(id) {
    writeStore(readStore().filter(function (c) { return c && c.id !== id; }));
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function detailPinLine(c) {
    return "#" + (c.num || "") +
      " · " + (c.page || "") + " / " + (c.tab || "—") +
      " · 位置（" + (c.elementText || "—") + "）" +
      " · " + Number(c.xPct || 0).toFixed(1) + "%/" + Math.round(Number(c.yPx || 0)) + "px" +
      " · " + (c.selector || "") +
      " · " + (c.note || "");
  }

  function shortPageTag(c) {
    var raw = String((c && c.page) || "");
    raw = raw.replace(/^https?:\/\/[^/?#]+/i, "");
    raw = raw.replace(/^\/+/, "");
    raw = raw.replace(/^badminton-wiki\/+/i, "");
    var hash = "";
    var hashAt = raw.indexOf("#");
    if (hashAt >= 0) {
      hash = raw.slice(hashAt + 1);
      raw = raw.slice(0, hashAt);
    }
    raw = raw.replace(/\/index\.html$/i, "").replace(/\/+$/g, "");
    var tab = String((c && c.tab) || "");
    if (!tab && hash) {
      var tabMatch = hash.match(/(?:^|&)tab=([^&]+)/);
      if (tabMatch) {
        try { tab = decodeURIComponent(tabMatch[1]); } catch (e) { tab = tabMatch[1]; }
      }
    }
    if (!raw || raw === "hub") return tab ? "hub/" + tab : "hub";
    var segs = raw.split("/").filter(Boolean);
    return segs.length ? segs[segs.length - 1] : raw;
  }

  function shortTarget(c) {
    var sel = String((c && c.selector) || "");
    var idHit = sel.match(/#([A-Za-z_][\w:-]*)/);
    if (idHit) return "#" + idHit[1];
    var label = String((c && c.elementText) || "").replace(/\s+/g, " ").trim();
    if (!label) label = sel.replace(/\s+/g, " ").trim();
    if (label.length > 16) label = label.slice(0, 16);
    return label || "页面";
  }

  function compactPinLine(c) {
    return "#" + (c.num || "") + ". [" + shortPageTag(c) + " | " + shortTarget(c) + "] " + (c.note || "");
  }

  function buildMarkdown(list) {
    var open = openComments(list || (typeof document !== "undefined" ? readStore() : []));
    var lines = [];
    lines.push("## 页面意见汇总");
    lines.push("共 " + open.length + " 条待修改意见。");
    lines.push("");
    open.forEach(function (c) {
      lines.push(detailPinLine(c));
    });
    lines.push("");
    return lines.join("\n");
  }

  function buildIssueBody(list) {
    var open = openComments(list || (typeof document !== "undefined" ? readStore() : []));
    var lines = [];
    lines.push("## 页面意见汇总");
    lines.push("共 " + open.length + " 条待修改意见。");
    lines.push("");
    open.forEach(function (c) {
      lines.push(compactPinLine(c));
    });
    lines.push("");
    return lines.join("\n");
  }

  function buildIssueTitle(list) {
    var n = openComments(list || readStore()).length;
    return "[页面意见] " + n + " 条界面修改建议 (" + todayStamp() + ")";
  }

  function issueUrlForBody(list, body) {
    var comments = list || [];
    var title = buildIssueTitle(comments);
    return ISSUE_BASE +
      "?title=" + encodeURIComponent(title) +
      "&labels=" + encodeURIComponent("ui-feedback") +
      "&assignees=" + encodeURIComponent("forgotsky") +
      "&body=" + encodeURIComponent(body);
  }

  function fitIssueBody(list) {
    var comments = list || [];
    var open = openComments(comments);
    var full = buildIssueBody(comments);
    if (issueUrlForBody(comments, full).length <= MAX_ISSUE_URL) return full;
    var note = "…其余意见已复制到剪贴板，请直接粘贴补充";
    var kept = [];
    for (var i = 0; i < open.length; i++) {
      var trial = ["## 页面意见汇总", "共 " + open.length + " 条待修改意见。", ""].concat(kept, [compactPinLine(open[i]), "", note]).join("\n");
      if (issueUrlForBody(comments, trial).length > MAX_ISSUE_URL) break;
      kept.push(compactPinLine(open[i]));
    }
    var body = ["## 页面意见汇总", "共 " + open.length + " 条待修改意见。", ""].concat(kept, ["", note]).join("\n");
    while (body.length && issueUrlForBody(comments, body).length > MAX_ISSUE_URL) {
      body = body.slice(0, Math.max(0, body.length - 20));
    }
    return body;
  }

  function buildIssueUrl(list, bodyText) {
    var comments = list || (typeof document !== "undefined" ? readStore() : []);
    var body = bodyText != null ? bodyText : fitIssueBody(comments);
    var url = issueUrlForBody(comments, body);
    if (url.length > MAX_ISSUE_URL && bodyText == null) {
      url = issueUrlForBody(comments, fitIssueBody(comments));
    }
    return url;
  }

  function syncCopyFromTextarea(ta) {
    if (!ta) return false;
    try {
      ta.focus({ preventScroll: true });
    } catch (e) {
      try { ta.focus(); } catch (e2) {}
    }
    try { ta.select(); } catch (e3) {}
    try { ta.setSelectionRange(0, (ta.value || "").length); } catch (e4) {}
    var ok = false;
    try { ok = !!document.execCommand("copy"); } catch (e5) { ok = false; }
    return ok;
  }

  function setExportStatus(msg) {
    var el = $("bwCmtExportStatus");
    if (el) {
      el.hidden = !msg;
      el.textContent = msg || "";
    }
    if (msg) toast(msg);
  }

  function syncShareButton() {
    var btn = $("bwCmtExportShare");
    if (!btn) return;
    var canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
    btn.hidden = !canShare;
  }

  function setGhDirectLink(url) {
    var link = $("bwCmtGhDirectLink");
    if (!link) return;
    var href = url || LAST_ISSUE_URL || "";
    if (!href && typeof document !== "undefined") {
      try { href = buildIssueUrl(readStore()); } catch (e) { href = ""; }
    }
    if (href) {
      link.setAttribute("href", href);
      LAST_ISSUE_URL = href;
      if (global.BWComments) global.BWComments.lastIssueUrl = href;
    }
  }

  function restoreExportText() {
    var ta = $("bwCmtExportText");
    if (!ta) return;
    var keep = LAST_MARKDOWN || "";
    if (ta.value !== keep) ta.value = keep;
  }

  function showExportBox(text, selectNow) {
    var box = $("bwCmtExportBox");
    var ta = $("bwCmtExportText");
    if (!box || !ta) return;
    LAST_MARKDOWN = text || "";
    ta.removeAttribute("readonly");
    ta.setAttribute("inputmode", "none");
    ta.value = text || "";
    box.hidden = false;
    syncShareButton();
    setGhDirectLink(LAST_ISSUE_URL);
    if (selectNow) {
      try { ta.focus({ preventScroll: true }); } catch (e) { try { ta.focus(); } catch (e2) {} }
      ta.select();
      try { ta.setSelectionRange(0, ta.value.length); } catch (e3) {}
    }
  }

  function hideExportBox() {
    var box = $("bwCmtExportBox");
    if (box) box.hidden = true;
  }

  function copyMarkdownNow(md, successMsg, failMsg) {
    showExportBox(md, false);
    var ta = $("bwCmtExportText");
    var ok = syncCopyFromTextarea(ta);
    if (ok) {
      setExportStatus(successMsg);
      return true;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(md).then(function () {
        setExportStatus(successMsg);
      }).catch(function () {
        setExportStatus(failMsg);
      });
      return false;
    }
    setExportStatus(failMsg);
    return false;
  }

  function downloadStamp() {
    var d = new Date();
    var m = String(d.getMonth() + 1);
    var day = String(d.getDate());
    if (m.length < 2) m = "0" + m;
    if (day.length < 2) day = "0" + day;
    return String(d.getFullYear()) + m + day;
  }

  function downloadMarkdown(md) {
    var text = md || LAST_MARKDOWN || (($("bwCmtExportText") && $("bwCmtExportText").value) || "");
    var blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "yyjf-comments-" + downloadStamp() + ".txt";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    setExportStatus("已开始下载意见文本");
  }

  function shareMarkdown(md) {
    var text = md || LAST_MARKDOWN || "";
    if (!(typeof navigator.share === "function")) {
      setExportStatus("当前浏览器不支持系统分享，请改用复制或下载");
      return;
    }
    navigator.share({ title: "羽翼渐丰页面意见", text: text }).then(function () {
      setExportStatus("已打开系统分享，可发给 贲");
    }).catch(function () {
      setExportStatus("分享已取消，可改用复制全部或下载文本");
    });
  }

  function ensureRoot() {
    var root = $("bwCmtRoot");
    if (root) return root;
    root = document.createElement("div");
    root.id = "bwCmtRoot";
    root.setAttribute("data-bw-cmt-ui", "1");
    root.innerHTML =
      '<div class="bw-cmt-overlay" id="bwCmtOverlay" hidden></div>' +
      '<div class="bw-cmt-banner" id="bwCmtBanner" hidden>' +
        '<span class="bw-cmt-banner-text bw-cmt-banner-short">📌 点页面插钉</span>' +
        '<span class="bw-cmt-banner-text bw-cmt-banner-long">📌 评论模式：点页面任意位置插钉</span>' +
        '<button type="button" class="bw-cmt-banner-btn" id="bwCmtOpenList">意见 (0)</button>' +
        '<button type="button" class="bw-cmt-banner-btn" id="bwCmtExitMode">退出</button>' +
      "</div>" +
      '<div class="bw-cmt-layer" id="bwCmtLayer"></div>' +
      '<div class="bw-cmt-pop" id="bwCmtPop" hidden></div>' +
      '<div class="bw-cmt-drawer-mask" id="bwCmtMask" hidden></div>' +
      '<aside class="bw-cmt-drawer" id="bwCmtDrawer" hidden aria-label="评论列表">' +
        '<div class="bw-cmt-drawer-head">' +
          "<h2>页面意见</h2>" +
          '<button type="button" class="bw-cmt-icon-btn" id="bwCmtDrawerClose" aria-label="关闭">✕</button>' +
        "</div>" +
        '<div class="bw-cmt-filters">' +
          '<button type="button" data-scope="page" class="on">当前页面</button>' +
          '<button type="button" data-scope="all">全站全部</button>' +
          '<button type="button" data-status="open" class="on">待修改</button>' +
          '<button type="button" data-status="resolved">已解决</button>' +
        "</div>" +
        '<div class="bw-cmt-list" id="bwCmtList"></div>' +
        '<div class="bw-cmt-drawer-actions">' +
          '<button type="button" class="bw-btn pri" id="bwCmtSubmitGh">提交到 GitHub 意见单</button>' +
          '<button type="button" class="bw-btn" id="bwCmtCopy">一键复制给 贲</button>' +
          '<button type="button" class="bw-btn" id="bwCmtClearResolved">清空已解决</button>' +
        "</div>" +
        '<div class="bw-cmt-export" id="bwCmtExportBox" hidden>' +
          '<textarea id="bwCmtExportText" inputmode="none" autocomplete="off" autocorrect="off" spellcheck="false"></textarea>' +
          '<p class="bw-cmt-export-status" id="bwCmtExportStatus" hidden></p>' +
          '<div class="bw-cmt-export-actions">' +
            '<button type="button" class="bw-btn" id="bwCmtExportSelect">复制全部</button>' +
            '<button type="button" class="bw-btn" id="bwCmtExportShare" hidden>分享给 贲</button>' +
            '<button type="button" class="bw-btn" id="bwCmtExportDownload">下载文本</button>' +
            '<a class="bw-btn" id="bwCmtGhDirectLink" href="#" target="_blank" rel="noopener noreferrer">直接打开 GitHub 意见单</a>' +
            '<button type="button" class="bw-btn" id="bwCmtExportHide">收起</button>' +
          "</div>" +
        "</div>" +
      "</aside>";
    document.body.appendChild(root);
    $("bwCmtOverlay").addEventListener("click", onOverlayClick, true);
    $("bwCmtOpenList").onclick = function (e) { e.preventDefault(); openDrawer(); };
    $("bwCmtExitMode").onclick = function (e) { e.preventDefault(); exitMode(); };
    $("bwCmtDrawerClose").onclick = closeDrawer;
    $("bwCmtMask").onclick = closeDrawer;
    $("bwCmtSubmitGh").onclick = submitGithub;
    $("bwCmtCopy").onclick = copyForBen;
    $("bwCmtClearResolved").onclick = clearResolved;
    $("bwCmtExportText").addEventListener("input", restoreExportText);
    $("bwCmtExportSelect").onclick = function () {
      var md = LAST_MARKDOWN || (($("bwCmtExportText") && $("bwCmtExportText").value) || "");
      var n = openComments(readStore()).length;
      copyMarkdownNow(
        md,
        "已复制 " + n + " 条意见，直接粘贴发给 贲 即可",
        "未能自动复制，请长按文本后点系统「拷贝」"
      );
    };
    $("bwCmtExportShare").onclick = function () {
      shareMarkdown(LAST_MARKDOWN || (($("bwCmtExportText") && $("bwCmtExportText").value) || ""));
    };
    $("bwCmtExportDownload").onclick = function () {
      downloadMarkdown(LAST_MARKDOWN || (($("bwCmtExportText") && $("bwCmtExportText").value) || ""));
    };
    $("bwCmtExportHide").onclick = hideExportBox;
    syncShareButton();
    qs(".bw-cmt-filters", root).addEventListener("click", function (e) {
      var btn = e.target.closest("button");
      if (!btn) return;
      if (btn.getAttribute("data-scope")) FILTER_SCOPE = btn.getAttribute("data-scope");
      if (btn.getAttribute("data-status")) FILTER_STATUS = btn.getAttribute("data-status");
      renderDrawer();
    });
    $("bwCmtList").addEventListener("click", function (e) {
      var item = e.target.closest("[data-cmt-id]");
      if (!item) return;
      jumpToComment(item.getAttribute("data-cmt-id"));
    });
    return root;
  }

  function updateToggleChrome() {
    var btn = $("bwCmtToggle");
    if (!btn) return;
    var n = openComments(readStore()).length;
    btn.classList.toggle("on", !!MODE);
    btn.setAttribute("aria-pressed", MODE ? "true" : "false");
    btn.innerHTML = (MODE ? "📌 评论中" : "💬 评论") +
      '<span class="bw-cmt-badge" id="bwCmtBadge"' + (n > 0 ? "" : " hidden") + ">" + n + "</span>";
    var listBtn = $("bwCmtOpenList");
    if (listBtn) listBtn.textContent = "意见 (" + n + ")";
  }

  function pageLabel(comment) {
    var tab = (comment && comment.tab) || "";
    if (tab === "archive") return "历史档案";
    if (tab === "modes") return "玩法";
    if (tab === "novice") return "新手资料";
    if (tab === "admin") return "管理员";
    var page = String((comment && comment.page) || "");
    if (/player-cards/.test(page)) return "选手能力卡片";
    if (/photo-gallery/.test(page)) return "赛事相册";
    if (/planD-demo/.test(page)) return "无与伦比";
    if (/nanbeidazhan/.test(page)) return "南北大战";
    if (/ab-tournament/.test(page)) return "组内对抗赛";
    if (/\/hub\/?/.test(page)) return "总览";
    return "当前页面";
  }

  function humanLocation(comment, maxLen) {
    var text = String((comment && comment.elementText) || "").replace(/\s+/g, " ").trim();
    if (text) {
      if (maxLen && text.length > maxLen) text = text.slice(0, maxLen);
      return text;
    }
    return pageLabel(comment);
  }

  function isMobilePop() {
    return (window.innerWidth || 0) <= 640;
  }

  function popEditingFocused() {
    var ta = $("bwCmtNote");
    return !!(EDITING && ta && document.activeElement === ta);
  }

  function toggleMode() {
    if (!isAdmin()) return;
    if (MODE) exitMode();
    else enterMode();
  }

  function onToggleClick(e) {
    var btn = e.target && e.target.closest ? e.target.closest("#bwCmtToggle") : null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    toggleMode();
  }

  function updateBadge() {
    updateToggleChrome();
  }

  function setRootVisible(on) {
    var root = $("bwCmtRoot");
    if (!root) return;
    root.hidden = !on;
    root.style.display = on ? "" : "none";
  }

  function setOverlayVisible(on) {
    var overlay = $("bwCmtOverlay");
    if (!overlay) return;
    overlay.hidden = !on;
    overlay.style.pointerEvents = on ? "auto" : "none";
  }

  function enterMode() {
    if (!isAdmin()) return;
    MODE = true;
    document.body.classList.add("bw-cmt-mode");
    var banner = $("bwCmtBanner");
    if (banner) banner.hidden = false;
    setOverlayVisible(true);
    placeBanner();
    updateToggleChrome();
    closePop();
    toast("已进入评论模式，直接点页面任意位置插钉提意见");
  }

  function exitMode() {
    MODE = false;
    document.body.classList.remove("bw-cmt-mode");
    var banner = $("bwCmtBanner");
    if (banner) banner.hidden = true;
    setOverlayVisible(false);
    updateToggleChrome();
    if (DRAFT) {
      DRAFT = null;
      closePop();
    }
  }

  function placeBanner() {
    var banner = $("bwCmtBanner");
    if (!banner || banner.hidden) return;
    var top = 0;
    var bar = qs(".bw-topbar");
    var tabs = qs(".bw-seg-tabs");
    if (bar) {
      var barH = Math.round(bar.getBoundingClientRect().height);
      top += barH;
      document.documentElement.style.setProperty("--bw-topbar-h", barH + "px");
    }
    if (tabs && getComputedStyle(tabs).display !== "none") top += Math.round(tabs.getBoundingClientRect().height);
    banner.style.top = top + "px";
  }

  function chromeBottom() {
    var h = 8;
    var tabbar = qs(".bw-tabbar");
    var bar = qs(".bar");
    if (tabbar && getComputedStyle(tabbar).display !== "none") {
      h += Math.round(tabbar.getBoundingClientRect().height);
    }
    if (bar && getComputedStyle(bar).display !== "none") {
      h += Math.round(bar.getBoundingClientRect().height);
    }
    return h;
  }

  function renderPins() {
    var layer = $("bwCmtLayer");
    if (!layer) return;
    if (!isAdmin()) {
      layer.innerHTML = "";
      return;
    }
    var size = docSize();
    layer.style.height = size.h + "px";
    var html = visiblePins().map(function (c) {
      var resolved = c.status === "resolved" ? " resolved" : "";
      var active = c.id === ACTIVE_ID ? " on" : "";
      return '<button type="button" class="bw-cmt-pin' + resolved + active + '" data-cmt-id="' +
        escapeHtml(c.id) + '" style="left:' + Number(c.xPct || 0) + "%;top:" + Number(c.yPx || 0) +
        'px" aria-label="评论 #' + c.num + '">#' + c.num + "</button>";
    }).join("");
    if (DRAFT) {
      html += '<button type="button" class="bw-cmt-pin draft on" data-cmt-id="' + escapeHtml(DRAFT.id) +
        '" style="left:' + Number(DRAFT.xPct || 0) + "%;top:" + Number(DRAFT.yPx || 0) +
        'px" aria-label="新评论 #' + DRAFT.num + '">#' + DRAFT.num + "</button>";
    }
    layer.innerHTML = html;
    qsa(".bw-cmt-pin", layer).forEach(function (pin) {
      pin.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        openPin(pin.getAttribute("data-cmt-id"));
      });
    });
  }

  function popTarget() {
    if (DRAFT && DRAFT.id === ACTIVE_ID) return DRAFT;
    return findComment(ACTIVE_ID);
  }

  function closePop() {
    var pop = $("bwCmtPop");
    if (pop) {
      pop.hidden = true;
      pop.innerHTML = "";
    }
    ACTIVE_ID = "";
    EDITING = false;
    qsa(".bw-cmt-pin.on").forEach(function (el) { el.classList.remove("on"); });
  }

  function clampPop(pop, pinEl) {
    pop.hidden = false;
    if (isMobilePop()) {
      pop.classList.add("bw-cmt-pop-dock");
      pop.style.left = "";
      pop.style.top = "";
      pop.style.right = "";
      return;
    }
    pop.classList.remove("bw-cmt-pop-dock");
    var pad = 8;
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var bottomSafe = chromeBottom();
    var rect = pinEl ? pinEl.getBoundingClientRect() : { left: vw / 2, top: vh / 3, right: vw / 2, bottom: vh / 3, width: 0, height: 0 };
    pop.style.left = "0px";
    pop.style.top = "0px";
    var pw = pop.offsetWidth || 280;
    var ph = pop.offsetHeight || 180;
    var left = rect.right + 10;
    if (left + pw > vw - pad) left = rect.left - pw - 10;
    if (left < pad) left = pad;
    if (left + pw > vw - pad) left = Math.max(pad, vw - pw - pad);
    var top = rect.top;
    if (top + ph > vh - bottomSafe) top = vh - bottomSafe - ph;
    if (top < pad) top = pad;
    pop.style.left = Math.round(left) + "px";
    pop.style.top = Math.round(top) + "px";
  }

  function renderPop() {
    var pop = $("bwCmtPop");
    var comment = popTarget();
    if (!pop || !comment) return;
    var isDraft = !!(DRAFT && DRAFT.id === comment.id);
    var editing = isDraft || EDITING;
    var html = '<div class="bw-cmt-pop-card" role="dialog" aria-label="评论 #' + comment.num + '">';
    html += '<div class="bw-cmt-pop-head"><b>#' + comment.num + "</b>" +
      '<span class="bw-cmt-status">' + (comment.status === "resolved" ? "已解决" : "待修改") + "</span>" +
      '<button type="button" class="bw-cmt-icon-btn" data-act="close" aria-label="关闭">✕</button></div>';
    html += '<p class="bw-cmt-meta">位置：' + escapeHtml(humanLocation(comment, 28)) + "</p>";
    if (editing) {
      html += '<textarea id="bwCmtNote" maxlength="800" placeholder="写下要改的地方…">' +
        escapeHtml(comment.note || "") + "</textarea>";
      html += '<div class="bw-cmt-pop-actions">' +
        '<button type="button" class="bw-btn" data-act="cancel">取消</button>' +
        '<button type="button" class="bw-btn" data-act="save">保存</button>' +
        '<button type="button" class="bw-btn pri" data-act="save-submit">保存并提交</button></div>';
    } else {
      html += '<p class="bw-cmt-note">' + escapeHtml(comment.note || "") + "</p>";
      html += '<div class="bw-cmt-pop-actions">' +
        '<button type="button" class="bw-btn" data-act="toggle">' +
        (comment.status === "resolved" ? "重新打开" : "标记已解决") + "</button>" +
        '<button type="button" class="bw-btn" data-act="edit">编辑</button>' +
        '<button type="button" class="bw-btn" data-act="delete">删除</button></div>';
    }
    html += "</div>";
    pop.innerHTML = html;
    pop.hidden = false;
    pop.onclick = function (e) {
      var btn = e.target.closest("[data-act]");
      if (!btn) return;
      var act = btn.getAttribute("data-act");
      if (act === "close" || act === "cancel") {
        if (DRAFT && DRAFT.id === ACTIVE_ID) DRAFT = null;
        closePop();
        renderPins();
        return;
      }
      if (act === "save" || act === "save-submit") {
        var note = (($("bwCmtNote") && $("bwCmtNote").value) || "").trim();
        if (!note) {
          toast("请先写下意见");
          return;
        }
        comment.note = note;
        comment.status = comment.status || "open";
        if (DRAFT && DRAFT.id === comment.id) DRAFT = null;
        upsertComment(comment);
        EDITING = false;
        ACTIVE_ID = comment.id;
        renderAll();
        if (act === "save-submit") {
          closePop();
          openDrawer();
          toast("已保存评论 #" + comment.num + "，可提交意见");
        } else {
          openPin(comment.id);
          toast("已保存评论 #" + comment.num);
        }
        return;
      }
      if (act === "edit") {
        EDITING = true;
        renderPop();
        return;
      }
      if (act === "toggle") {
        comment.status = comment.status === "resolved" ? "open" : "resolved";
        upsertComment(comment);
        renderAll();
        openPin(comment.id);
        return;
      }
      if (act === "delete") {
        removeComment(comment.id);
        closePop();
        renderAll();
        toast("已删除评论 #" + comment.num);
      }
    };
    var pinEl = qs('.bw-cmt-pin[data-cmt-id="' + comment.id + '"]');
    clampPop(pop, pinEl);
    var ta = $("bwCmtNote");
    if (ta) setTimeout(function () { ta.focus(); }, 20);
  }

  function openPin(id) {
    ACTIVE_ID = id;
    EDITING = false;
    renderPins();
    renderPop();
  }

  function eventPagePoint(ev) {
    var x = ev.pageX;
    var y = ev.pageY;
    if (x == null || y == null) {
      var t = (ev.changedTouches && ev.changedTouches[0]) || (ev.touches && ev.touches[0]);
      if (t) {
        x = t.pageX;
        y = t.pageY;
      } else {
        x = (ev.clientX || 0) + (window.scrollX || window.pageXOffset || 0);
        y = (ev.clientY || 0) + (window.scrollY || window.pageYOffset || 0);
      }
    }
    return { x: x, y: y };
  }

  function underlyingFromPoint(ev) {
    var overlay = $("bwCmtOverlay");
    var prev = overlay ? overlay.style.pointerEvents : "";
    if (overlay) overlay.style.pointerEvents = "none";
    var under = document.elementFromPoint(ev.clientX, ev.clientY);
    if (overlay) overlay.style.pointerEvents = prev || "auto";
    if (under && under.closest && under.closest("#bwCmtOverlay, #bwCmtRoot, .bw-cmt-pin, #bwCmtToggle, .bw-topbar-actions")) {
      return under;
    }
    return under;
  }

  function dropPin(ev, forcedTarget) {
    var target = forcedTarget || ev.target;
    if (!target) return false;
    if (target.closest && target.closest("#bwCmtBanner, #bwCmtPop, #bwCmtDrawer, #bwCmtMask, .bw-cmt-pin, #bwCmtToggle, .bw-topbar-actions")) {
      return false;
    }
    var size = docSize();
    var pt = eventPagePoint(ev);
    var el = target.nodeType === 1 ? target : target.parentElement;
    var list = readStore();
    DRAFT = {
      id: uid(),
      num: nextNum(list),
      page: pageKey(),
      tab: currentTab(),
      viewport: viewportLabel(),
      xPct: Math.round((pt.x / size.w) * 10000) / 100,
      yPx: Math.round(pt.y),
      yPct: Math.round((pt.y / size.h) * 10000) / 100,
      selector: uniqueSelector(el),
      elementText: snippetOf(el),
      note: "",
      status: "open",
      createdAt: new Date().toISOString()
    };
    ACTIVE_ID = DRAFT.id;
    EDITING = true;
    renderPins();
    renderPop();
    return true;
  }

  function onOverlayClick(ev) {
    if (!isAdmin() || !MODE) return;
    if (ev._bwCmtHandled) return;
    ev._bwCmtHandled = true;
    ev.preventDefault();
    if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
    else ev.stopPropagation();
    var under = underlyingFromPoint(ev);
    dropPin(ev, under || document.body);
  }

  function filteredComments() {
    return readStore().filter(function (c) {
      if (!c) return false;
      if (FILTER_STATUS === "open" && c.status === "resolved") return false;
      if (FILTER_STATUS === "resolved" && c.status !== "resolved") return false;
      if (FILTER_SCOPE === "page" && !pinPageMatch(c)) return false;
      return true;
    }).sort(function (a, b) { return (a.num || 0) - (b.num || 0); });
  }

  function renderDrawer() {
    var listEl = $("bwCmtList");
    var drawer = $("bwCmtDrawer");
    if (!listEl || !drawer) return;
    qsa(".bw-cmt-filters button").forEach(function (btn) {
      var scope = btn.getAttribute("data-scope");
      var status = btn.getAttribute("data-status");
      btn.classList.toggle("on", (scope && scope === FILTER_SCOPE) || (status && status === FILTER_STATUS));
    });
    var items = filteredComments();
    if (!items.length) {
      listEl.innerHTML = '<p class="bw-cmt-empty">没有符合筛选的评论。</p>';
      return;
    }
    listEl.innerHTML = items.map(function (c) {
      return '<button type="button" class="bw-cmt-item" data-cmt-id="' + escapeHtml(c.id) + '">' +
        '<span class="bw-cmt-item-num">#' + c.num + "</span>" +
        '<span class="bw-cmt-item-body"><b>' + escapeHtml(c.note || "（无文字）") + "</b>" +
        "<small>" + escapeHtml(pageLabel(c)) + " · " + escapeHtml(humanLocation(c, 28)) + "</small></span>" +
        '<span class="bw-cmt-item-st">' + (c.status === "resolved" ? "已解决" : "待修改") + "</span></button>";
    }).join("");
  }

  function openDrawer() {
    if (!isAdmin()) return;
    ensureRoot();
    renderDrawer();
    $("bwCmtDrawer").hidden = false;
    $("bwCmtMask").hidden = false;
    document.body.classList.add("bw-cmt-drawer-open");
  }

  function closeDrawer() {
    var drawer = $("bwCmtDrawer");
    var mask = $("bwCmtMask");
    if (drawer) drawer.hidden = true;
    if (mask) mask.hidden = true;
    document.body.classList.remove("bw-cmt-drawer-open");
  }

  function highlightPin(id) {
    var pin = qs('.bw-cmt-pin[data-cmt-id="' + id + '"]');
    if (!pin) return;
    pin.classList.add("hl");
    pin.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    setTimeout(function () { pin.classList.remove("hl"); }, 1600);
    openPin(id);
  }

  function jumpToComment(id) {
    var comment = findComment(id);
    if (!comment) return;
    closeDrawer();
    if (!pinPageMatch(comment)) {
      try { sessionStorage.setItem(FOCUS_KEY, id); } catch (e) {}
      var dest = comment.page || "/";
      if (dest.charAt(0) !== "/") dest = "/" + dest;
      location.href = dest;
      return;
    }
    highlightPin(id);
  }

  function consumeFocus() {
    var id = "";
    try { id = sessionStorage.getItem(FOCUS_KEY) || ""; } catch (e) {}
    if (!id) return;
    try { sessionStorage.removeItem(FOCUS_KEY); } catch (e2) {}
    setTimeout(function () { highlightPin(id); }, 80);
  }

  function submitGithub() {
    var list = readStore();
    var open = openComments(list);
    if (!open.length) {
      toast("没有待修改意见");
      return;
    }
    var md = buildMarkdown(list);
    LAST_MARKDOWN = md;
    var fullIssue = buildIssueBody(list);
    var fitted = fitIssueBody(list);
    var url = buildIssueUrl(list, fitted);
    var truncated = issueUrlForBody(list, fullIssue).length > MAX_ISSUE_URL;
    LAST_ISSUE_URL = url;
    global.BWComments.lastIssueUrl = url;
    global.BWComments.lastMarkdown = md;
    showExportBox(md, false);
    setGhDirectLink(url);
    if (truncated) {
      copyMarkdownNow(
        md,
        "意见单链接过长，完整内容已复制，请粘贴到 Issue 正文",
        "意见单链接过长，完整内容已放到下方文本框，请点「复制全部」后粘贴"
      );
    }
    var win = null;
    try {
      win = window.open(url, "_blank");
    } catch (e) {
      win = null;
    }
    if (win) {
      try { win.opener = null; } catch (e2) {}
    } else {
      location.href = url;
    }
    if (!truncated) toast("已打开 GitHub 意见单");
  }

  function copyForBen() {
    var list = readStore();
    var open = openComments(list);
    var md = buildMarkdown(list);
    LAST_MARKDOWN = md;
    global.BWComments.lastMarkdown = md;
    copyMarkdownNow(
      md,
      "已复制 " + open.length + " 条意见，直接粘贴发给 贲 即可",
      "未能自动复制，请点「复制全部」或长按文本手动拷贝"
    );
  }

  function clearResolved() {
    var before = readStore();
    var next = before.filter(function (c) { return c && c.status !== "resolved"; });
    writeStore(next);
    renderAll();
    toast("已清空 " + (before.length - next.length) + " 条已解决意见");
  }

  function onDocClick(ev) {
    if (!isAdmin() || !MODE) return;
    if (ev.target.closest && ev.target.closest("#bwCmtBanner, #bwCmtPop, #bwCmtDrawer, #bwCmtMask, .bw-cmt-pin, #bwCmtToggle, .bw-topbar-actions, #bwCmtOverlay")) return;
    ev.preventDefault();
    ev.stopPropagation();
  }

  function onKey(ev) {
    if (ev.key === "Escape") {
      if ($("bwCmtDrawer") && !$("bwCmtDrawer").hidden) {
        closeDrawer();
        return;
      }
      if ($("bwCmtPop") && !$("bwCmtPop").hidden) {
        if (DRAFT && DRAFT.id === ACTIVE_ID) DRAFT = null;
        closePop();
        renderPins();
        return;
      }
      if (MODE) exitMode();
    }
  }

  function renderAll() {
    updateBadge();
    renderPins();
    if ($("bwCmtDrawer") && !$("bwCmtDrawer").hidden) renderDrawer();
    if (ACTIVE_ID && popTarget()) renderPop();
  }

  function bindOnce() {
    if (BOUND) return;
    BOUND = true;
    document.addEventListener("click", onToggleClick, true);
    document.addEventListener("click", onDocClick, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", function () {
      placeBanner();
      renderPins();
      updateToggleChrome();
      if (!ACTIVE_ID || isMobilePop() || popEditingFocused()) return;
      var pop = $("bwCmtPop");
      var pinEl = qs('.bw-cmt-pin[data-cmt-id="' + ACTIVE_ID + '"]');
      if (pop && !pop.hidden) clampPop(pop, pinEl);
    });
    window.addEventListener("scroll", function () {
      if (!ACTIVE_ID || isMobilePop() || popEditingFocused()) return;
      var pinEl = qs('.bw-cmt-pin[data-cmt-id="' + ACTIVE_ID + '"]');
      var pop = $("bwCmtPop");
      if (pop && !pop.hidden) clampPop(pop, pinEl);
    }, { passive: true });
    window.addEventListener("hashchange", function () { setTimeout(sync, 30); });
    window.addEventListener("popstate", function () { setTimeout(sync, 30); });
    document.addEventListener("nav", function () { setTimeout(sync, 40); });
    document.addEventListener("bw-role-change", function () { setTimeout(sync, 20); });
    document.addEventListener("yyjf-admin-comments-change", function () { updateBadge(); });
  }

  function sync() {
    if (typeof document === "undefined") return;
    bindOnce();
    ensureRoot();
    var admin = isAdmin();
    setRootVisible(admin);
    document.body.classList.toggle("bw-cmt-admin", admin);
    if (!admin) {
      exitMode();
      closeDrawer();
      closePop();
      renderPins();
      return;
    }
    if (MODE) {
      document.body.classList.add("bw-cmt-mode");
      var banner = $("bwCmtBanner");
      if (banner) banner.hidden = false;
      setOverlayVisible(true);
      placeBanner();
    } else {
      setOverlayVisible(false);
    }
    renderAll();
    consumeFocus();
  }

  function mount() { sync(); }

  global.BWComments = {
    STORE_KEY: STORE_KEY,
    mount: mount,
    sync: sync,
    readStore: readStore,
    writeStore: writeStore,
    buildMarkdown: buildMarkdown,
    buildIssueBody: buildIssueBody,
    buildIssueTitle: buildIssueTitle,
    buildIssueUrl: buildIssueUrl,
    MAX_ISSUE_URL: MAX_ISSUE_URL,
    uniqueSelector: uniqueSelector,
    enterMode: enterMode,
    exitMode: exitMode,
    toggleMode: toggleMode,
    openDrawer: openDrawer,
    lastIssueUrl: "",
    lastMarkdown: ""
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
    else mount();
  }
})(typeof window !== "undefined" ? window : globalThis);
