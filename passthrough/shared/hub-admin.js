/* Hub admin workbench: match CSV validation/export + unknown gender completion */
(function () {
  "use strict";

  var MATCH_HEADER = ["date", "stage", "group", "a1", "a2", "b1", "b2", "score_a", "score_b"];
  var REPO_HEADER = ["event_date", "stage", "match_id", "team_a", "team_b", "team_a_p1", "team_a_p2", "team_b_p1", "team_b_p2", "score_a", "score_b"];
  var PLAYERS_CSV = "";
  var GENDER_PICKS = {};
  var RATINGS_PLAYERS = [];
  var TOOL_TITLES = {
    roster: "选玩法 & 共享报名名单",
    album: "赛事相册上传",
    scores: "赛后比分录入与校验",
    gender: "补录选手性别",
    data: "原始评分数据（1–6）",
    progress: "迭代进度与更新日志"
  };

  function $(id) { return document.getElementById(id); }

  function setMsg(id, text, cls) {
    var el = $(id);
    if (!el) return;
    el.textContent = text;
    el.className = "bw-admin-msg" + (cls ? " " + cls : "");
  }

  function download(name, text) {
    var blob = new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 500);
  }

  function splitCsvLine(line) {
    var out = [], cur = "", inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (inQ) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = false;
        } else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === "," || ch === "，" || ch === "\t") { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  function looksLikeHeader(cells) {
    var joined = cells.join(",").toLowerCase();
    return /date|stage|score_a|选手|a1|event_date/.test(joined);
  }

  function parseScore(v) {
    if (!/^\d+$/.test(String(v))) return null;
    return Number(v);
  }

  function normalizeStage(stage, group) {
    var s = String(stage || "").trim();
    var g = String(group || "").trim().toUpperCase();
    if (/循环/.test(s) && (g === "A" || g === "B") && s.indexOf("组") < 0) return "循环" + g + "组";
    return s;
  }

  function parseMatches(text) {
    var raw = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    var lines = raw.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
    if (!lines.length) return { ok: false, errors: ["还没有录入任何比分行"], rows: [] };
    var start = looksLikeHeader(splitCsvLine(lines[0])) ? 1 : 0;
    var rows = [];
    var errors = [];
    for (var i = start; i < lines.length; i++) {
      var cells = splitCsvLine(lines[i]);
      var row = null;
      if (cells.length >= 11 && /^\d{4}-\d{2}-\d{2}$/.test(cells[0])) {
        row = {
          date: cells[0],
          stage: cells[1],
          group: "",
          match_id: cells[2],
          team_a: cells[3],
          team_b: cells[4],
          a1: cells[5],
          a2: cells[6],
          b1: cells[7],
          b2: cells[8],
          score_a: cells[9],
          score_b: cells[10],
        };
      } else if (cells.length >= 9) {
        row = {
          date: cells[0],
          stage: cells[1],
          group: cells[2],
          a1: cells[3],
          a2: cells[4],
          b1: cells[5],
          b2: cells[6],
          score_a: cells[7],
          score_b: cells[8],
        };
      } else {
        errors.push("第 " + (i + 1) + " 行列数不足，需要 9 列标准模板或 11 列现有 matches CSV");
        continue;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) errors.push("第 " + (i + 1) + " 行日期无效：" + row.date);
      if (!row.stage) errors.push("第 " + (i + 1) + " 行缺少 stage");
      ["a1", "a2", "b1", "b2"].forEach(function (k) {
        if (!row[k]) errors.push("第 " + (i + 1) + " 行缺少选手 " + k);
        else if (RATINGS_PLAYERS.length && !RATINGS_PLAYERS.some(function (p) { return p.name === row[k]; })) {
          errors.push("第 " + (i + 1) + " 行选手不在名单中：" + row[k]);
        }
      });
      var sa = parseScore(row.score_a), sb = parseScore(row.score_b);
      if (sa == null || sb == null) errors.push("第 " + (i + 1) + " 行比分必须是非负整数");
      else if (sa === sb) errors.push("第 " + (i + 1) + " 行比分不能相同");
      row.score_a = sa;
      row.score_b = sb;
      row.stage = normalizeStage(row.stage, row.group);
      rows.push(row);
    }
    if (!rows.length && !errors.length) errors.push("没有解析到有效比赛行");
    return { ok: errors.length === 0 && rows.length > 0, errors: errors, rows: rows };
  }

  function toRepoCsv(rows) {
    var lines = [REPO_HEADER.join(",")];
    rows.forEach(function (r, i) {
      var id = r.match_id || ("M" + (i + 1));
      lines.push([
        r.date, r.stage, id, r.team_a || "", r.team_b || "",
        r.a1, r.a2, r.b1, r.b2, r.score_a, r.score_b,
      ].map(csvCell).join(","));
    });
    return lines.join("\n") + "\n";
  }

  function csvCell(v) {
    var s = String(v == null ? "" : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function validateLive() {
    var parsed = parseMatches($("bwMatchPaste").value);
    var exportBtn = $("bwMatchExport");
    if (!parsed.rows.length && parsed.errors.length === 1 && parsed.errors[0].indexOf("还没有") === 0) {
      setMsg("bwMatchMsg", "等待粘贴或录入比分…");
      exportBtn.disabled = true;
      return parsed;
    }
    if (parsed.ok) {
      setMsg("bwMatchMsg", "校验通过：" + parsed.rows.length + " 场比赛，选手姓名与比分均有效。", "ok");
      exportBtn.disabled = false;
    } else {
      setMsg("bwMatchMsg", "发现 " + parsed.errors.length + " 处问题：" + parsed.errors.slice(0, 4).join("；"), "err");
      exportBtn.disabled = true;
    }
    return parsed;
  }

  function parsePlayersCsv(text) {
    var lines = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n").filter(function (l) { return l.trim(); });
    var header = splitCsvLine(lines[0]);
    var rows = lines.slice(1).map(function (line) {
      var cells = splitCsvLine(line);
      var obj = {};
      header.forEach(function (h, i) { obj[h] = cells[i] || ""; });
      return obj;
    });
    return { header: header, rows: rows };
  }

  function currentTool() {
    var hash = decodeURIComponent((location.hash || "").replace(/^#/, ""));
    var m = hash.match(/(?:^|&)tool=([a-z]+)/);
    return (m && TOOL_TITLES[m[1]]) ? m[1] : "";
  }

  function onAdminTab() {
    var hash = decodeURIComponent((location.hash || "").replace(/^#/, ""));
    if (/(?:^|&)tab=admin(?:&|$)/.test(hash)) return true;
    return !!(window.BWRole && typeof BWRole.currentTab === "function" && BWRole.currentTab() === "admin");
  }

  function setToolHash(tool) {
    if (!onAdminTab()) return;
    var next = tool ? "#tab=admin&tool=" + tool : "#tab=admin";
    if (history.replaceState) history.replaceState(null, "", next);
    else location.hash = next;
  }

  function showAdminHome() {
    var home = $("bwAdminHome");
    var work = $("bwAdminWorkspace");
    if (home) home.hidden = false;
    if (work) work.hidden = true;
    Array.prototype.forEach.call(document.querySelectorAll(".bw-admin-tool"), function (el) {
      el.hidden = true;
    });
    setToolHash("");
    refreshCardBadges();
    window.scrollTo(0, 0);
  }

  function showAdminTool(tool) {
    if (!TOOL_TITLES[tool]) return showAdminHome();
    var home = $("bwAdminHome");
    var work = $("bwAdminWorkspace");
    if (home) home.hidden = true;
    if (work) work.hidden = false;
    Array.prototype.forEach.call(document.querySelectorAll(".bw-admin-tool"), function (el) {
      el.hidden = el.getAttribute("data-tool") !== tool;
    });
    if ($("bwAdminWorkTitle")) $("bwAdminWorkTitle").textContent = TOOL_TITLES[tool];
    setToolHash(tool);
    window.scrollTo(0, 0);
  }

  function refreshCardBadges() {
    var roster = window.BWRole && BWRole.getSharedRoster ? BWRole.getSharedRoster() : "";
    if ($("bwCardRosterBadge")) {
      $("bwCardRosterBadge").textContent = roster.trim() ? "共享名单已保存" : "尚未保存共享名单";
    }
    var albums = window.BWRole && BWRole.readMergedAlbums ? BWRole.readMergedAlbums() : {};
    var pack = albums["2026-12-19"] || {};
    if ($("bwCardAlbumBadge")) {
      $("bwCardAlbumBadge").textContent = pack.pre ? "12/19 赛前大合影已上传" : "待上传赛前 / 领奖合影";
    }
    var unk = (RATINGS_PLAYERS || []).filter(function (p) { return p.gender === "未知"; }).length;
    if ($("bwCardGenderBadge")) {
      $("bwCardGenderBadge").textContent = RATINGS_PLAYERS.length ? ("剩余未知 " + unk + " 人") : "正在统计未知人数";
    }
  }

  function bootAdminLauncher() {
    var grid = $("bwAdminGrid");
    if (!grid) return;
    grid.onclick = function (e) {
      var card = e.target.closest("[data-tool]");
      if (card) showAdminTool(card.getAttribute("data-tool"));
    };
    if ($("bwAdminBack")) $("bwAdminBack").onclick = showAdminHome;
    window.addEventListener("hashchange", function () {
      if ((location.hash || "").indexOf("tab=admin") < 0) return;
      var tool = currentTool();
      if (tool) showAdminTool(tool);
      else showAdminHome();
    });
    var tool = currentTool();
    if (!onAdminTab()) return;
    if (tool) showAdminTool(tool);
    else showAdminHome();
  }

  function renderGenderList(players) {
    RATINGS_PLAYERS = players || [];
    if (window.BWRole && BWRole.applyGenderOverrides) BWRole.applyGenderOverrides({ players: RATINGS_PLAYERS });
    var unk = RATINGS_PLAYERS.filter(function (p) { return p.gender === "未知"; });
    $("bwGenderLead").textContent = "仍有 " + unk.length + " 名选手性别为「未知」。选择男/女后点保存，本地数据会立即更新。";
    refreshCardBadges();
    $("bwGenderList").innerHTML = unk.map(function (p) {
      var pick = GENDER_PICKS[p.name] || "";
      return '<div class="bw-gender-row"><b>' + p.name + "</b><span>#" + (p.rank_latest || "—") +
        '</span><select data-gender-name="' + p.name.replace(/"/g, "&quot;") + '">' +
        '<option value="">未选择</option>' +
        '<option value="男"' + (pick === "男" ? " selected" : "") + ">男</option>" +
        '<option value="女"' + (pick === "女" ? " selected" : "") + ">女</option>" +
        "</select></div>";
    }).join("") || "<p>当前没有性别未知的选手。</p>";
    Array.prototype.forEach.call(document.querySelectorAll("[data-gender-name]"), function (sel) {
      sel.onchange = function () {
        GENDER_PICKS[sel.getAttribute("data-gender-name")] = sel.value;
      };
    });
  }

  function selectedGenderRows(players) {
    return players.filter(function (p) { return p.gender === "未知"; }).map(function (p) {
      return { name: p.name, gender: GENDER_PICKS[p.name] || "" };
    });
  }

  var DATA_FILES = [
    {
      n: 1,
      title: "最新综合实力排名",
      desc: "latest_ranking.csv — 81 名选手最新 r 值与排名",
      files: [{ name: "latest_ranking.csv", kind: "csv", href: "../badminton-data/latest_ranking.csv" }]
    },
    {
      n: 2,
      title: "选手名单与性别档案",
      desc: "players.csv — 81 名选手性别与参战期数",
      files: [{ name: "players.csv", kind: "csv", href: "../badminton-data/players.csv" }]
    },
    {
      n: 3,
      title: "跨期成长历史记录",
      desc: "growth_history.csv — 每期 r 值、名次与涨跌",
      files: [{ name: "growth_history.csv", kind: "csv", href: "../badminton-data/growth_history.csv" }]
    },
    {
      n: 4,
      title: "2026-12-19 比赛原始比分",
      desc: "matches_2026-12-19.csv — 118 场：循环 A/B 组 + 八强淘汰赛",
      files: [{ name: "matches_2026-12-19.csv", kind: "csv", href: "../badminton-data/matches_2026-12-19.csv" }]
    },
    {
      n: 5,
      title: "2026-12-12 比赛原始比分",
      desc: "matches_2026-12-12.csv — 44 场无与伦比赛事",
      files: [{ name: "matches_2026-12-12.csv", kind: "csv", href: "../badminton-data/matches_2026-12-12.csv" }]
    },
    {
      n: 6,
      title: "完整结构化评分数据 & 分队脚本",
      desc: "ratings.json 与 team_split.py",
      files: [
        { name: "ratings.json", kind: "json", href: "../badminton-data/ratings.json" },
        { name: "team_split.py", kind: "text", href: "../badminton-data/team_split.py" }
      ]
    }
  ];
  var PREVIEW_ROWS = [];
  var PREVIEW_KIND = "";

  function parseCsvTable(text) {
    var raw = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    var lines = raw.split("\n").filter(function (l) { return l.trim(); });
    if (!lines.length) return { header: [], rows: [] };
    var header = splitCsvLine(lines[0]);
    var rows = lines.slice(1).map(splitCsvLine);
    return { header: header, rows: rows };
  }

  function ratingsPreviewTable(json) {
    var header = ["最新排名", "选手", "性别", "身份", "最新 r", "Δr", "场地"];
    var rows = (json.players || []).slice().sort(function (a, b) {
      return (a.rank_latest || 999) - (b.rank_latest || 999);
    }).map(function (p) {
      return [
        p.rank_latest, p.name, p.gender, p.status, p.r_latest,
        p.delta_r == null ? "" : p.delta_r, p.court
      ];
    });
    return { header: header, rows: rows };
  }

  function renderPreviewTable(header, rows, q) {
    var needle = String(q || "").trim().toLowerCase();
    var filtered = !needle ? rows : rows.filter(function (row) {
      return row.join(" ").toLowerCase().indexOf(needle) >= 0;
    });
    var html = "<table><thead><tr>" + header.map(function (h) {
      return "<th>" + String(h).replace(/[&<>]/g, "") + "</th>";
    }).join("") + "</tr></thead><tbody>";
    html += filtered.map(function (row) {
      return "<tr>" + header.map(function (_, i) {
        return "<td>" + String(row[i] == null ? "" : row[i]).replace(/[&<>]/g, "") + "</td>";
      }).join("") + "</tr>";
    }).join("") || '<tr><td colspan="' + header.length + '">没有匹配的记录</td></tr>';
    html += "</tbody></table>";
    html += '<p class="bw-lead" style="padding:8px 12px;margin:0">显示 ' + filtered.length + " / " + rows.length + " 行</p>";
    $("bwDataPreviewBody").innerHTML = html;
  }

  function openPreview(file) {
    var box = $("bwDataPreview");
    box.hidden = false;
    $("bwDataPreviewTitle").textContent = "在线预览 · " + file.name;
    $("bwDataPreviewQ").value = "";
    $("bwDataPreviewBody").innerHTML = "<p class='bw-lead' style='padding:12px'>正在载入 " + file.name + "…</p>";
    fetch(file.href).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return file.kind === "json" ? r.json() : r.text();
    }).then(function (payload) {
      PREVIEW_KIND = file.kind;
      if (file.kind === "csv") {
        var table = parseCsvTable(payload);
        PREVIEW_ROWS = table;
        renderPreviewTable(table.header, table.rows, "");
      } else if (file.kind === "json") {
        var jt = ratingsPreviewTable(payload);
        PREVIEW_ROWS = jt;
        renderPreviewTable(jt.header, jt.rows, "");
      } else {
        PREVIEW_ROWS = { header: [], rows: [], text: payload };
        $("bwDataPreviewBody").innerHTML = "<pre></pre>";
        $("bwDataPreviewBody").querySelector("pre").textContent = payload;
      }
      box.scrollIntoView({ behavior: "smooth", block: "start" });
    }).catch(function (err) {
      $("bwDataPreviewBody").innerHTML = "<p class='bw-lead' style='padding:12px'>无法预览：" + err.message + "</p>";
    });
  }

  function bootDataCatalog() {
    var list = $("bwDataList");
    if (!list) return;
    list.innerHTML = DATA_FILES.map(function (item) {
      var multi = item.files.length > 1;
      var actions = item.files.map(function (f) {
        var previewLabel = "在线预览";
        var downloadLabel = "下载";
        if (multi) {
          if (f.kind === "json") {
            previewLabel = "在线预览 JSON";
            downloadLabel = "下载 JSON";
          } else if (/\.py$/i.test(f.name)) {
            previewLabel = "在线预览脚本";
            downloadLabel = "下载脚本";
          }
        }
        return '<button type="button" class="bw-btn pri" data-preview="' + f.name + '">' + previewLabel + "</button>" +
          '<a class="bw-btn" download="' + f.name + '" href="' + f.href + '">' + downloadLabel + "</a>";
      }).join("");
      return '<li class="bw-data-item"><h4>' + item.n + ". " + item.title + "</h4><p>" + item.desc +
        '</p><div class="bw-data-actions">' + actions + "</div></li>";
    }).join("");
    list.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-preview]");
      if (!btn) return;
      var name = btn.getAttribute("data-preview");
      var file = null;
      DATA_FILES.forEach(function (item) {
        item.files.forEach(function (f) { if (f.name === name) file = f; });
      });
      if (file) openPreview(file);
    });
    $("bwDataPreviewClose").onclick = function () {
      $("bwDataPreview").hidden = true;
      if (window.BWRole) BWRole.closeModal($("bwDataPreview"));
    };
    $("bwDataPreviewQ").addEventListener("input", function () {
      if (PREVIEW_KIND === "text") {
        var q = $("bwDataPreviewQ").value.trim().toLowerCase();
        var text = PREVIEW_ROWS.text || "";
        if (!q) {
          $("bwDataPreviewBody").innerHTML = "<pre></pre>";
          $("bwDataPreviewBody").querySelector("pre").textContent = text;
          return;
        }
        var lines = text.split("\n").filter(function (line) { return line.toLowerCase().indexOf(q) >= 0; });
        $("bwDataPreviewBody").innerHTML = "<pre></pre>";
        $("bwDataPreviewBody").querySelector("pre").textContent = lines.join("\n") || "没有匹配的行";
        return;
      }
      if (PREVIEW_ROWS.header) renderPreviewTable(PREVIEW_ROWS.header, PREVIEW_ROWS.rows, $("bwDataPreviewQ").value);
    });
  }

  var ALBUM_DATE = "2026-12-19";

  function albumPack() {
    var all = (window.BWRole && BWRole.readAlbums) ? BWRole.readAlbums() : {};
    all[ALBUM_DATE] = all[ALBUM_DATE] || { extras: [] };
    all[ALBUM_DATE].extras = all[ALBUM_DATE].extras || [];
    return all;
  }

  function renderAlbumAdmin() {
    var pack = albumPack()[ALBUM_DATE] || {};
    function prev(id, src) {
      var el = $(id);
      if (!el) return;
      el.innerHTML = src ? '<img src="' + src + '" alt="预览">' : "<p class='bw-lead'>尚未上传</p>";
    }
    prev("bwAlbumPrePrev", pack.pre);
    prev("bwAlbumPodiumPrev", pack.podium);
    $("bwAlbumExtraPrev").innerHTML = (pack.extras || []).map(function (src, i) {
      return '<div><img src="' + src + '" alt="精彩瞬间 ' + (i + 1) + '"><button type="button" class="bw-btn" data-extra-del="' + i + '">删除这张</button></div>';
    }).join("") || "<p class='bw-lead'>还没有额外照片</p>";
  }

  function saveAlbumField(field, dataUrl) {
    var all = albumPack();
    all[ALBUM_DATE][field] = dataUrl;
    try {
      BWRole.writeAlbums(all);
      setMsg("bwAlbumMsg", "已保存「" + (field === "pre" ? "赛前大合影" : "冠亚季殿合影") + "」，赛事回顾页会立即显示。", "ok");
      refreshCardBadges();
    } catch (err) {
      setMsg("bwAlbumMsg", "写入相册失败：" + err.message + "。请换一张更小的图。", "err");
    }
    renderAlbumAdmin();
  }

  function bindAlbumUpload(inputId, field) {
    var input = $(inputId);
    if (!input) return;
    input.onchange = function () {
      var file = input.files && input.files[0];
      if (!file) return;
      setMsg("bwAlbumMsg", "正在压缩图片…");
      BWRole.compressImage(file, 1200, 0.78).then(function (dataUrl) {
        saveAlbumField(field, dataUrl);
        input.value = "";
      }).catch(function (err) {
        setMsg("bwAlbumMsg", err.message || String(err), "err");
      });
    };
  }

  function bootRosterAndAlbum() {
    var ta = $("bwSharedRoster");
    if (ta && window.BWRole) ta.value = BWRole.getSharedRoster() || "";
    if ($("bwSharedRosterFile")) {
      $("bwSharedRosterFile").onchange = function (e) {
        var f = e.target.files && e.target.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = function () {
          $("bwSharedRoster").value = String(reader.result || "");
          setMsg("bwSharedRosterMsg", "已读入 " + f.name + "，请点保存。");
        };
        reader.readAsText(f, "utf-8");
      };
    }
    if ($("bwSharedRosterSave")) {
      $("bwSharedRosterSave").onclick = function () {
        BWRole.setSharedRoster($("bwSharedRoster").value || "");
        setMsg("bwSharedRosterMsg", "已保存共享名单。打开无与伦比 / 南北大战 / 组内对抗赛会自动载入。", "ok");
        refreshCardBadges();
      };
    }
    if ($("bwSharedRosterClear")) {
      $("bwSharedRosterClear").onclick = function () {
        $("bwSharedRoster").value = "";
        BWRole.setSharedRoster("");
        setMsg("bwSharedRosterMsg", "已清除共享名单。", "ok");
        refreshCardBadges();
      };
    }
    Array.prototype.forEach.call(document.querySelectorAll("#bwAlbumDate button"), function (btn) {
      btn.onclick = function () {
        ALBUM_DATE = btn.getAttribute("data-d");
        Array.prototype.forEach.call(document.querySelectorAll("#bwAlbumDate button"), function (b) {
          b.classList.toggle("on", b === btn);
        });
        renderAlbumAdmin();
      };
    });
    bindAlbumUpload("bwAlbumPre", "pre");
    bindAlbumUpload("bwAlbumPodium", "podium");
    if ($("bwAlbumExtra")) {
      $("bwAlbumExtra").onchange = function () {
        var file = $("bwAlbumExtra").files && $("bwAlbumExtra").files[0];
        if (!file) return;
        BWRole.compressImage(file, 1200, 0.78).then(function (dataUrl) {
          var all = albumPack();
          all[ALBUM_DATE].extras.push(dataUrl);
          try {
            BWRole.writeAlbums(all);
            setMsg("bwAlbumMsg", "已加入一张精彩瞬间照片。", "ok");
          } catch (err) {
            all[ALBUM_DATE].extras.pop();
            setMsg("bwAlbumMsg", "写入失败：" + err.message, "err");
          }
          $("bwAlbumExtra").value = "";
          renderAlbumAdmin();
        });
      };
    }
    document.addEventListener("click", function (e) {
      var del = e.target.closest("[data-album-del]");
      if (del) {
        var all = albumPack();
        delete all[ALBUM_DATE][del.getAttribute("data-album-del")];
        BWRole.writeAlbums(all);
        renderAlbumAdmin();
        setMsg("bwAlbumMsg", "已删除该照片，可重新上传。", "ok");
      }
      var extra = e.target.closest("[data-extra-del]");
      if (extra) {
        var pack = albumPack();
        pack[ALBUM_DATE].extras.splice(Number(extra.getAttribute("data-extra-del")), 1);
        BWRole.writeAlbums(pack);
        renderAlbumAdmin();
      }
    });
    if ($("bwAlbumExport")) {
      $("bwAlbumExport").onclick = function () {
        download("yyjf_match_albums_v1.json", JSON.stringify(BWRole.readAlbums(), null, 2));
        setMsg("bwAlbumMsg", "已导出相册数据包 JSON。", "ok");
      };
    }
    renderAlbumAdmin();
    var shared = window.BWRole && BWRole.getSharedRoster();
    if (shared) setMsg("bwSharedRosterMsg", "当前已有共享名单，三个玩法页会自动载入。", "ok");
    if ($("bwPlusUrl") && window.BWRole && BWRole.readGalleryStore) {
      $("bwPlusUrl").value = (BWRole.readGalleryStore().photoplusUrl || "");
    }
    if ($("bwPlusSave")) {
      $("bwPlusSave").onclick = function () {
        var url = ($("bwPlusUrl").value || "").trim();
        if (window.BWRole && BWRole.savePhotoPlusUrl) BWRole.savePhotoPlusUrl(url);
        setMsg("bwAlbumMsg", url ? "已保存外部 PhotoPlus 直播链接，相册 Pro 会显示入口。" : "已清除外部直播链接。", "ok");
        refreshCardBadges();
      };
    }
    refreshCardBadges();
  }

  function boot() {
    if (!$("adminDesk")) return;
    bootAdminLauncher();
    bootRosterAndAlbum();
    bootDataCatalog();
    $("bwMatchPaste").addEventListener("input", validateLive);
    $("bwMatchTemplate").onclick = function () {
      download("matches_template.csv", MATCH_HEADER.join(",") + "\n2026-12-26,循环赛,A,张三,李四,王五,赵六,21,18\n");
    };
    $("bwMatchExport").onclick = function () {
      var parsed = validateLive();
      if (!parsed.ok) return;
      var date = parsed.rows[0].date;
      download("matches_" + date + ".csv", toRepoCsv(parsed.rows));
      setMsg("bwMatchMsg", "已导出 matches_" + date + ".csv，共 " + parsed.rows.length + " 场。请上传到 GitHub 数据目录或交给助手重算评分。", "ok");
    };

    Promise.all([
      fetch("../badminton-data/ratings.json").then(function (r) { return r.json(); }),
      fetch("../badminton-data/players.csv").then(function (r) { return r.text(); }),
    ]).then(function (xs) {
      PLAYERS_CSV = xs[1];
      renderGenderList(xs[0].players || []);
      if ($("bwMatchPaste") && ($("bwMatchPaste").value || "").trim()) validateLive();
    }).catch(function (err) {
      $("bwGenderLead").textContent = "无法载入选手资料：" + err.message;
    });

    if ($("bwGenderSave")) {
      $("bwGenderSave").onclick = function () {
        var map = (window.BWRole && BWRole.readGenderOverrides) ? BWRole.readGenderOverrides() : {};
        var changed = 0;
        Object.keys(GENDER_PICKS).forEach(function (name) {
          var pick = GENDER_PICKS[name];
          if (pick === "男" || pick === "女") {
            map[name] = pick;
            changed++;
          }
        });
        if (window.BWRole && BWRole.writeGenderOverrides) BWRole.writeGenderOverrides(map);
        RATINGS_PLAYERS.forEach(function (p) {
          if (map[p.name] === "男" || map[p.name] === "女") p.gender = map[p.name];
        });
        GENDER_PICKS = {};
        renderGenderList(RATINGS_PLAYERS);
        setMsg("bwGenderMsg", "已保存 " + changed + " 名选手性别，本地数据已立即更新。", changed ? "ok" : "");
      };
    }

    $("bwGenderExport").onclick = function () {
      if (!PLAYERS_CSV) { setMsg("bwGenderMsg", "players.csv 尚未载入", "err"); return; }
      var parsed = parsePlayersCsv(PLAYERS_CSV);
      var changed = 0;
      parsed.rows.forEach(function (row) {
        var pick = GENDER_PICKS[row.name];
        if (row.gender === "未知" && (pick === "男" || pick === "女")) {
          row.gender = pick;
          row.gender_source = "管理员补全";
          changed++;
        }
      });
      var lines = [parsed.header.join(",")].concat(parsed.rows.map(function (row) {
        return parsed.header.map(function (h) { return csvCell(row[h]); }).join(",");
      }));
      var saved = (window.BWRole && BWRole.readGenderOverrides) ? BWRole.readGenderOverrides() : {};
      parsed.rows.forEach(function (row) {
        if (saved[row.name] === "男" || saved[row.name] === "女") {
          row.gender = saved[row.name];
          row.gender_source = "管理员补全";
        }
      });
      download("players.csv", lines.join("\n") + "\n");
      setMsg("bwGenderMsg", "已导出 players.csv，本次补全 " + changed + " 人。未选择的未知性别保持原样。", changed ? "ok" : "");
    };

    $("bwGenderCopy").onclick = function () {
      fetch("../badminton-data/ratings.json").then(function (r) { return r.json(); }).then(function (j) {
        var rows = selectedGenderRows(j.players || []);
        var text = rows.map(function (r) { return r.name + "," + (r.gender || "未知"); }).join("\n");
        function ok() { setMsg("bwGenderMsg", "已复制补全清单，共 " + rows.length + " 人。", "ok"); }
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok).catch(function () { fallbackCopy(text); ok(); });
        else { fallbackCopy(text); ok(); }
      });
    };
  }

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
