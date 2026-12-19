(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var RATINGS = null;
  var LIVE = null;
  var step = 0;
  var timer = null;
  var LAST = 0;
  var TITLES = [];
  var SHORT = [];

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function f1(v) { return (Math.round(v * 10) / 10).toFixed(1); }
  function f2(v) { return (Math.round(v * 100) / 100).toFixed(2); }
  function setMsg(text, cls) {
    var el = $("rosterMsg");
    el.textContent = text;
    el.className = "msg" + (cls ? " " + cls : "");
  }
  function tbl(cols, rows) {
    var h = '<div class="tw"><table><thead><tr>' + cols.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") + "</tr></thead><tbody>";
    rows.forEach(function (r) {
      h += "<tr>" + r.map(function (c) {
        if (c && typeof c === "object") return '<td class="' + (c.cls || "") + '">' + esc(c.t) + "</td>";
        return "<td>" + esc(c) + "</td>";
      }).join("") + "</tr>";
    });
    return h + "</tbody></table></div>";
  }
  function call(lead, txt) { return '<div class="call"><b>' + esc(lead) + "</b>" + esc(txt) + "</div>"; }
  function who(p) {
    return p.name + (p.gender === "女" ? "★" : "") + "(#" + p.seed + ", " + f1(p.r) + ")" + (p.new ? " 新人" : "");
  }
  function wcell(n, range) {
    if (!range.active) return String(n);
    return (n < range.lo || n > range.hi) ? { t: n + " 不合规", cls: "warn" } : String(n);
  }
  function memberTable(result, frame, swapped) {
    var cols = ["按名次"], t, n, rows = [];
    for (t = 0; t < result.nTeams; t++) cols.push((t + 1) + "队");
    var buckets = [];
    for (t = 0; t < result.nTeams; t++) buckets.push([]);
    for (n = 1; n <= result.nPlayers; n++) buckets[frame.asg[n]].push(n);
    var maxLen = 0;
    buckets.forEach(function (b) { if (b.length > maxLen) maxLen = b.length; });
    for (n = 0; n < maxLen; n++) {
      var row = ["第" + (n + 1) + "位"];
      for (t = 0; t < result.nTeams; t++) {
        var k = buckets[t][n];
        if (!k) { row.push("—"); continue; }
        var p = result.players[k - 1];
        row.push((swapped.indexOf(k) >= 0 ? "⇄ " : "") + p.name + (p.gender === "女" ? "★" : "") + " #" + k);
      }
      rows.push(row);
    }
    return tbl(cols, rows);
  }
  function state(result, frame, swapped) {
    var cols = [""], t;
    for (t = 0; t < result.nTeams; t++) cols.push((t + 1) + "队");
    var h = memberTable(result, frame, swapped || []);
    h += tbl(cols, [
      ["队均实力 r"].concat(frame.means.map(f2)),
      ["女生数"].concat(frame.women.map(function (n) { return wcell(n, result.womenRange); })),
    ]);
    var rule = result.womenRange.active ? ("每组女生 " + result.womenRange.lo + "–" + result.womenRange.hi + " 名") : "本次无女生约束";
    h += "<p>" + rule + "：合规 " + frame.ok + " / " + result.nTeams + " 组。队均实力最高 " + f2(Math.max.apply(null, frame.means)) + "，最低 " + f2(Math.min.apply(null, frame.means)) + "，差距 " + f2(frame.spread) + "。★ = 女生，# = 本次实力名次，⇄ = 本步被换的人。</p>";
    return h;
  }
  function frame0() {
    var r = LIVE, h = "";
    h += "<p>本次名单 " + r.nPlayers + " 人，分成 " + r.nTeams + " 组。先按个人实力排名做蛇形分配，再两两互换，让各组队均实力尽量接近" + (r.womenRange.active ? "，并满足女生人数约束" : "") + "。</p>";
    h += tbl(["规则", "本次取值"], [
      ["组数与人数", r.nTeams + " 组，共 " + r.nPlayers + " 人"],
      ["女生约束", r.womenRange.active ? ("每组 " + r.womenRange.lo + "–" + r.womenRange.hi + " 名") : "无"],
      ["互换范围", "名次 1–" + r.protect + " 的人不换组；每次两组之间一人换一人"],
      ["优化目标", "各组队均实力差距尽量小，目标 < " + r.target],
    ]);
    var rows = r.players.map(function (p) {
      return [String(p.seed), p.name + (p.gender === "女" ? " ★" : ""), p.gender, f1(p.r), p.new ? { t: "新选手 r=0", cls: "warn" } : (p.rank ? "#" + p.rank : "回归选手")];
    });
    h += tbl(["本次名次", "选手", "性别", "实力值 r", "历史身份"], rows);
    if (r.notes && r.notes.length) h += call("名单提示", r.notes.join("；"));
    return h;
  }
  function frameSnake() {
    var r = LIVE, f = r.frames[0];
    var h = "<p>" + r.nPlayers + " 人按实力从高到低排好，按 " + r.nTeams + " 组做蛇形分配：第 1 轮从 1 队排到 " + r.nTeams + " 队，第 2 轮倒排回来，如此往复。</p>";
    h += state(r, f, []);
    h += call(f.viol ? "蛇形分配后仍有不合规组" : "蛇形分配后约束已满足", "队均差距 " + f2(f.spread) + (f.viol ? "，接下来用两两互换修正。" : "。"));
    return h;
  }
  function frameSwap(i) {
    var r = LIVE, sw = r.swaps[i], bf = sw.before, af = sw.after;
    var px = r.players[sw.x - 1], py = r.players[sw.y - 1];
    var h = tbl(["", (sw.from[0] + 1) + " 队", (sw.from[1] + 1) + " 队"], [
      ["换出", who(px), who(py)],
      ["换入", who(py), who(px)],
      ["队均实力 r（换前 → 换后）", f2(bf.means[sw.from[0]]) + " → " + f2(af.means[sw.from[0]]), f2(bf.means[sw.from[1]]) + " → " + f2(af.means[sw.from[1]])],
      ["女生数（换前 → 换后）", String(bf.women[sw.from[0]]) + " → " + af.women[sw.from[0]], String(bf.women[sw.from[1]]) + " → " + af.women[sw.from[1]]],
    ]);
    h += "<p>全局差距 " + f2(bf.spread) + " → " + f2(af.spread) + "；合规组数 " + bf.ok + " → " + af.ok + " / " + r.nTeams + "。</p>";
    h += state(r, af, [sw.x, sw.y]);
    return h;
  }
  function frameConv() {
    var r = LIVE;
    var rows = r.frames.map(function (f, i) {
      return [i === 0 ? "蛇形后" : "互换 " + i, f2(f.spread), f.ok + " / " + r.nTeams, f.viol ? "未齐" : "合规"];
    });
    var h = tbl(["阶段", "队均差距", "合规组数", "女生约束"], rows);
    h += "<p>蛇形后差距 " + f2(r.snakeSpread) + "，经过 " + r.swaps.length + " 次互换后差距 " + f2(r.finalSpread) + "。</p>";
    h += call(r.frames[r.frames.length - 1].viol === 0 && r.finalSpread < r.target ? "已达到目标" : "已停止互换",
      r.finalSpread < r.target ? "差距低于目标 " + r.target + "。" : "继续互换已不能同时改进约束和差距。");
    return h;
  }
  function frameFinal() {
    var r = LIVE, f = r.frames[r.frames.length - 1], rows = [];
    r.teams.forEach(function (team, t) {
      rows.push([
        (t + 1) + " 组",
        { t: team.map(function (p) { return p.seed + " " + p.name + (p.gender === "女" ? "♀" : "") + (p.new ? "（新人）" : ""); }).join("；"), cls: "wrapc" },
        f2(f.means[t]),
        String(f.women[t]),
      ]);
    });
    var h = "<h2>最终分组</h2>";
    h += tbl(["组", "成员（名次 选手；♀ = 女生）", "平均实力 r", "女生数"], rows);
    h += "<p>共 " + r.nTeams + " 组。全局差距 " + f2(r.finalSpread) + "（蛇形后为 " + f2(r.snakeSpread) + "）。可用上方「导出最终分组 CSV」下载结果。</p>";
    h += '<p><button type="button" id="btnExportInline">导出最终分组 CSV</button></p>';
    return h;
  }

  function rebuild() {
    TITLES = ["起点：规则与本次排名", "初始蛇形分配"];
    SHORT = ["起点", "蛇形"];
    LIVE.swaps.forEach(function (_, i) {
      TITLES.push("互换 " + (i + 1) + " / " + LIVE.swaps.length);
      SHORT.push("换" + (i + 1));
    });
    TITLES.push("收敛：差距 " + f2(LIVE.snakeSpread) + " → " + f2(LIVE.finalSpread));
    SHORT.push("收敛");
    TITLES.push("最终结果");
    SHORT.push("结果");
    LAST = TITLES.length - 1;
    $("seg").innerHTML = "";
    SHORT.forEach(function (s, i) {
      var b = document.createElement("button");
      b.textContent = s;
      b.onclick = function () { go(i); };
      $("seg").appendChild(b);
    });
  }
  function currentHtml() {
    if (step === 0) return frame0();
    if (step === 1) return frameSnake();
    if (step <= 1 + LIVE.swaps.length) return frameSwap(step - 2);
    if (step === LAST - 1) return frameConv();
    return frameFinal();
  }
  function renderLive() {
    $("ttl").textContent = "第 " + (step + 1) + " / " + TITLES.length + " 帧：" + TITLES[step];
    $("content").innerHTML = currentHtml();
    var inline = $("btnExportInline");
    if (inline) inline.onclick = exportCsv;
    var btns = $("seg").children, i;
    for (i = 0; i < btns.length; i++) btns[i].className = i === step ? "on" : "";
    $("bPrev").disabled = step === 0;
    $("bNext").disabled = step === LAST;
    $("bPlay").textContent = timer ? "暂停" : "自动播放";
    $("st").textContent = (step + 1) + "/" + TITLES.length;
    document.querySelector(".sum").textContent = "已按新名单当场重算：" + LIVE.nPlayers + " 人分成 " + LIVE.nTeams + " 组，蛇形后差距 " + f2(LIVE.snakeSpread) + "，互换 " + LIVE.swaps.length + " 次后差距 " + f2(LIVE.finalSpread) + "。";
  }
  function stop() { if (timer) { clearTimeout(timer); timer = null; } }
  function tick() {
    timer = setTimeout(function () {
      timer = null;
      if (step < LAST) { step++; if (step < LAST) tick(); renderLive(); }
    }, 2600);
  }
  function go(n) {
    if (!window.__PLAND_LIVE_ACTIVE__) return;
    stop();
    step = Math.max(0, Math.min(LAST, n));
    renderLive();
    window.scrollTo(0, 0);
  }
  function exportCsv() {
    if (!LIVE) return;
    var blob = new Blob([PlanDSplit.exportTeamsCsv(LIVE)], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "wuyulunbi-teams.csv";
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 500);
  }
  function renderLookup(preview) {
    if (!preview || !preview.length) { $("lookupBox").innerHTML = ""; return; }
    var rows = preview.map(function (p) {
      var gender = p.gender + (p.genderMismatch ? "（与历史不符）" : "");
      var status = p.isNew ? { t: "新选手，默认 r=0", cls: "warn" } : "回归选手";
      return [p.name, gender, p.rank ? "#" + p.rank : "—", p.isNew ? "0.0" : f1(p.r), status, p.partner || "—"];
    });
    $("lookupBox").innerHTML = "<h3>历史对照</h3>" + tbl(["姓名", "性别", "历史名次", "历史 r", "身份", "固定搭档"], rows);
  }
  function loadRatings() {
    return fetch("../badminton-data/ratings.json").then(function (r) {
      if (!r.ok) throw new Error("ratings.json HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      RATINGS = j;
      setMsg("已载入 " + j.players.length + " 名选手的最新评分，可粘贴或上传名单。", "ok");
      return j;
    }).catch(function (err) {
      return fetch("../badminton-data/ratings-lookup.json").then(function (r) { return r.json(); }).then(function (j) {
        RATINGS = j;
        setMsg("已载入精简评分库，可粘贴或上传名单。", "ok");
        return j;
      }).catch(function () {
        setMsg("无法读取历史评分库：" + err.message + "。请通过网站打开本页。", "err");
      });
    });
  }
  function currentLookup() {
    if (!RATINGS) throw new Error("历史评分库尚未载入");
    var raw = PlanDSplit.parseRosterText($("rosterText").value);
    var hist = PlanDSplit.historyFromRatings(RATINGS);
    return PlanDSplit.lookupRoster(raw, hist);
  }
  function bindLiveControls() {
    $("bPrev").onclick = function () { if (window.__PLAND_LIVE_ACTIVE__) go(step - 1); };
    $("bNext").onclick = function () { if (window.__PLAND_LIVE_ACTIVE__) go(step + 1); };
    $("bPlay").onclick = function () {
      if (!window.__PLAND_LIVE_ACTIVE__) return;
      if (timer) { stop(); renderLive(); return; }
      if (step >= LAST) step = 0;
      tick();
      renderLive();
    };
  }

  $("rosterFile").onchange = function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () { $("rosterText").value = String(reader.result || ""); setMsg("已读入文件 " + f.name + "，请解析或直接运行分队。"); };
    reader.readAsText(f, "utf-8");
  };
  $("btnLookup").onclick = function () {
    try {
      var looked = currentLookup();
      renderLookup(looked.preview);
      var nNew = looked.preview.filter(function (p) { return p.isNew; }).length;
      var nMis = looked.preview.filter(function (p) { return p.genderMismatch; }).length;
      setMsg("已对照 " + looked.preview.length + " 人：回归 " + (looked.preview.length - nNew) + " 人，新选手 " + nNew + " 人" + (nMis ? "，性别不一致 " + nMis + " 人" : "") + "。", "ok");
    } catch (err) { setMsg(err.message || String(err), "err"); }
  };
  $("btnSplit").onclick = function () {
    try {
      var looked = currentLookup();
      renderLookup(looked.preview);
      LIVE = PlanDSplit.run(looked.players);
      LIVE.notes = looked.notes;
      LIVE.preview = looked.preview;
      window.__PLAND_LIVE_ACTIVE__ = true;
      rebuild();
      step = 0;
      bindLiveControls();
      renderLive();
      $("btnExport").disabled = false;
      setMsg("已按新名单重算：" + LIVE.nPlayers + " 人，" + LIVE.nTeams + " 组，差距 " + f2(LIVE.finalSpread) + "。", "ok");
      window.__PLAND_LIVE_RESULT__ = LIVE;
    } catch (err) { setMsg(err.message || String(err), "err"); }
  };
  $("btnExport").onclick = exportCsv;
  $("btnReset").onclick = function () {
    window.__PLAND_LIVE_ACTIVE__ = false;
    LIVE = null;
    stop();
    $("lookupBox").innerHTML = "";
    $("btnExport").disabled = true;
    setMsg("已恢复默认演示数据。", "ok");
    location.hash = "";
    location.reload();
  };
  document.addEventListener("keydown", function (e) {
    if (!window.__PLAND_LIVE_ACTIVE__) return;
    var tag = (e.target && e.target.tagName) || "";
    if (tag === "TEXTAREA" || tag === "INPUT") return;
    if (e.key === "ArrowLeft") go(step - 1);
    else if (e.key === "ArrowRight") go(step + 1);
  });
  loadRatings().then(function () {
    if (window.BWRole && BWRole.autoloadSharedRoster) BWRole.autoloadSharedRoster();
  });
})();
