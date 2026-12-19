/* Hub admin workbench: match CSV validation/export + unknown gender completion */
(function () {
  "use strict";

  var MATCH_HEADER = ["date", "stage", "group", "a1", "a2", "b1", "b2", "score_a", "score_b"];
  var REPO_HEADER = ["event_date", "stage", "match_id", "team_a", "team_b", "team_a_p1", "team_a_p2", "team_b_p1", "team_b_p2", "score_a", "score_b"];
  var PLAYERS_CSV = "";
  var GENDER_PICKS = {};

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

  function renderGenderList(players) {
    var unk = players.filter(function (p) { return p.gender === "未知"; });
    $("bwGenderLead").textContent = "仍有 " + unk.length + " 名选手性别为「未知」。请当场选择男/女，再导出 players.csv 或复制补全清单。";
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
      var actions = item.files.map(function (f) {
        return '<button type="button" class="bw-btn pri" data-preview="' + f.name + '">在线预览 ' + f.name + "</button>" +
          '<a class="bw-btn" download="' + f.name + '" href="' + f.href + '">下载 ' + f.name + "</a>";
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
    $("bwDataPreviewClose").onclick = function () { $("bwDataPreview").hidden = true; };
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

  function boot() {
    if (!$("adminDesk")) return;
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
    }).catch(function (err) {
      $("bwGenderLead").textContent = "无法载入选手资料：" + err.message;
    });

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
