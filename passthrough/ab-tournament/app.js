(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var RATINGS = null;
  var HIST = {};
  var REAL_MATCHES = [];
  var REAL_PAIRS = [];
  var STATE = {
    source: "real",
    pairs: [],
    mode: "real",
    seed: 20261219,
    groups: null,
    randomSnap: null,
    snakeSnap: null,
    scores: {},
    simulate: false,
    stage: 1,
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function f1(v) { return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1); }
  function f2(v) { return (Math.round(v * 100) / 100).toFixed(2); }
  function setMsg(text, cls) {
    $("rosterMsg").textContent = text;
    $("rosterMsg").className = "msg" + (cls ? " " + cls : "");
  }
  function tbl(cols, rows) {
    var h = '<div class="tw"><table><thead><tr>' + cols.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") + "</tr></thead><tbody>";
    rows.forEach(function (r) {
      var cls = r._cls ? ' class="' + r._cls + '"' : "";
      var attrs = r._attrs ? " " + r._attrs : "";
      h += "<tr" + cls + attrs + ">" + r.map(function (c) {
        if (c && typeof c === "object") return '<td class="' + (c.cls || "") + '">' + (c.h != null ? c.h : esc(c.t)) + "</td>";
        return "<td>" + esc(c) + "</td>";
      }).join("") + "</tr>";
    });
    return h + "</tbody></table></div>";
  }
  function H(s, cls) { return { h: s, cls: cls || "" }; }
  function cards(items) {
    return '<div class="cards">' + items.map(function (i) {
      return '<div class="card"><div class="k">' + esc(i[0]) + '</div><div class="v' + (i[2] ? " " + i[2] : "") + '">' + i[1] + "</div></div>";
    }).join("") + "</div>";
  }
  function playerCell(p) {
    var tag = p.isNew ? ' <span class="tag nw">新人 r=0</span>' : ' <span class="tag">历史 r ' + f1(p.r) + (p.rank ? " · #" + p.rank : "") + "</span>";
    return esc(p.name) + (p.gender === "女" ? "♀" : "") + tag;
  }
  function pairName(pair) { return pair.p1.name + "+" + pair.p2.name; }
  function pairAttrs(pair) {
    if (!pair) return "";
    return 'data-pair="' + esc(pairName(pair)) + '" data-p1="' + esc(pair.p1.name) + '" data-p2="' + esc(pair.p2.name) + '"';
  }
  function pairKey(pair) { return pair ? pairName(pair) : ""; }

  function currentGroups() {
    if (STATE.mode === "real") return AbTournament.realGroups(STATE.pairs);
    if (STATE.mode === "random") return STATE.randomSnap;
    return STATE.snakeSnap;
  }

  function refreshSnaps() {
    STATE.randomSnap = AbTournament.randomGroups(STATE.pairs, STATE.seed);
    var snake = AbTournament.snakeGroups(STATE.pairs);
    STATE.snakeSnap = AbTournament.greedyBalance(snake);
    STATE.snakeSnap.mode = "snake";
    STATE.snakeSnap.swaps = STATE.snakeSnap.swaps || [];
  }

  function rrBundle(groups) {
    var matchesA = AbTournament.roundRobinMatches(groups.A, "A");
    var matchesB = AbTournament.roundRobinMatches(groups.B, "B");
    var useReal = STATE.source === "real" && STATE.mode === "real";
    var simulate = !useReal;
    var scoreMap = {};
    if (useReal) {
      REAL_MATCHES.forEach(function (m) {
        if (String(m.stage).indexOf("循环") === 0) scoreMap[m.match_id] = [m.score_a, m.score_b];
      });
    }
    Object.keys(STATE.scores).forEach(function (k) { scoreMap[k] = STATE.scores[k]; });
    var playedA = AbTournament.applyScores(matchesA, scoreMap, simulate);
    var playedB = AbTournament.applyScores(matchesB, scoreMap, simulate);
    if (useReal) {
      playedA = REAL_MATCHES.filter(function (m) { return m.stage === "循环A组"; }).map(realToPlayed);
      playedB = REAL_MATCHES.filter(function (m) { return m.stage === "循环B组"; }).map(realToPlayed);
    }
    return {
      matchesA: playedA,
      matchesB: playedB,
      standA: AbTournament.standings(groups.A, playedA),
      standB: AbTournament.standings(groups.B, playedB),
    };
  }

  function realToPlayed(m) {
    var by = AbTournament.indexPairs(STATE.pairs);
    return {
      id: m.match_id,
      stage: m.stage,
      a: by[m.team_a_p1 + "||" + m.team_a_p2],
      b: by[m.team_b_p1 + "||" + m.team_b_p2],
      score_a: m.score_a,
      score_b: m.score_b,
      source: "实打",
    };
  }

  function knockoutBundle(groups, rr) {
    var seeds = AbTournament.seedQualifiers(rr.standA, rr.standB);
    var useReal = STATE.source === "real" && STATE.mode === "real";
    var scoreMap = {};
    if (useReal) {
      REAL_MATCHES.forEach(function (m) {
        if (String(m.stage).indexOf("循环") !== 0) scoreMap[m.match_id] = [m.score_a, m.score_b];
      });
    }
    Object.keys(STATE.scores).forEach(function (k) { scoreMap[k] = STATE.scores[k]; });
    var ko = AbTournament.buildKnockout(seeds, scoreMap, !useReal);
    if (useReal) {
      var by = AbTournament.indexPairs(STATE.pairs);
      ko.matches = REAL_MATCHES.filter(function (m) { return String(m.stage).indexOf("循环") !== 0; }).map(function (m) {
        var a = by[m.team_a_p1 + "||" + m.team_a_p2];
        var b = by[m.team_b_p1 + "||" + m.team_b_p2];
        return {
          id: m.match_id,
          stage: m.stage,
          aLabel: m.team_a,
          bLabel: m.team_b,
          a: a ? { seed: m.team_a, pair: a } : null,
          b: b ? { seed: m.team_b, pair: b } : null,
          score_a: m.score_a,
          score_b: m.score_b,
          source: "实打",
        };
      });
      var played = {};
      ko.matches.forEach(function (m) { played[m.id] = m; });
      function win(m) { return m && m.score_a > m.score_b ? m.a : m.b; }
      function lose(m) { return m && m.score_a > m.score_b ? m.b : m.a; }
      ko.podium = { champion: win(played.F), runner: lose(played.F), third: win(played["3P"]), fourth: lose(played["3P"]) };
    }
    return { seeds: seeds, ko: ko };
  }

  function renderStage1() {
    var rows = STATE.pairs.map(function (p, i) {
      var row = [
        String(i + 1),
        esc(pairName(p)),
        H(playerCell(p.p1), "wrapc"),
        H(playerCell(p.p2), "wrapc"),
        f1(p.p1.r),
        f1(p.p2.r),
        f1(p.r),
        p.realGroup ? p.realSeed : "—",
      ];
      row._attrs = pairAttrs(p);
      return row;
    });
    var nNew = 0;
    STATE.pairs.forEach(function (p) { if (p.p1.isNew) nNew++; if (p.p2.isNew) nNew++; });
    return "<p>共 " + STATE.pairs.length + " 对组合、" + (STATE.pairs.length * 2) + " 名选手。回归选手使用历史 r，新人默认 r=0。组合总 r = 两人 r 之和。</p>" +
      cards([["组合数", String(STATE.pairs.length)], ["新人", nNew + " 人"], ["数据来源", STATE.source === "real" ? "12/19 真实赛事" : "新上传名单"]]) +
      tbl(["#", "组合", "选手1", "选手2", "r1", "r2", "组合总 r", "12/19 原组"], rows);
  }

  function groupTable(title, list) {
    var rows = list.map(function (p, i) {
      var row = [String(i + 1), esc(pairName(p)), f1(p.r), f1(p.p1.r), f1(p.p2.r)];
      row._attrs = pairAttrs(p);
      return row;
    });
    return "<h3>" + title + "（" + list.length + " 对，总 r = " + f1(AbTournament.balanceOf(list, []).sumA) + "）</h3>" +
      tbl(["#", "组合", "组合总 r", "选手1 r", "选手2 r"], rows);
  }

  function renderStage2() {
    refreshSnaps();
    var groups = currentGroups();
    STATE.groups = groups;
    var bal = AbTournament.balanceOf(groups.A, groups.B);
    var randBal = AbTournament.balanceOf(STATE.randomSnap.A, STATE.randomSnap.B);
    var snakeBal = AbTournament.balanceOf(STATE.snakeSnap.A, STATE.snakeSnap.B);
    var realBal = STATE.source === "real" ? AbTournament.balanceOf(AbTournament.realGroups(STATE.pairs).A, AbTournament.realGroups(STATE.pairs).B) : null;
    var h = '<div class="modes">';
    if (STATE.source === "real") h += '<button type="button" data-mode="real"' + (STATE.mode === "real" ? ' class="on"' : "") + ">12/19 真实分组与实打赛果</button>";
    h += '<button type="button" data-mode="random"' + (STATE.mode === "random" ? ' class="on"' : "") + ">纯随机抽签分 A/B 组</button>";
    h += '<button type="button" data-mode="snake"' + (STATE.mode === "snake" ? ' class="on"' : "") + ">按实力值 r 均衡分 A/B 组</button>";
    if (STATE.mode === "random") h += '<button type="button" id="btnRedraw">重新随机抽签</button>';
    h += "</div>";
    h += cards([
      ["当前 A 组总 r", f1(bal.sumA)],
      ["当前 B 组总 r", f1(bal.sumB)],
      ["|sum(A) − sum(B)|", f2(bal.diff), bal.diff <= snakeBal.diff + 1e-9 ? "ok" : "warn"],
      ["A 组均值", f2(bal.meanA)],
      ["B 组均值", f2(bal.meanB)],
    ]);
    h += "<h3>分组方法对比</h3>";
    var cmp = [
      ["纯随机抽签", f1(randBal.sumA), f1(randBal.sumB), f2(randBal.diff)],
      ["蛇形分组 + 跨组微调", f1(snakeBal.sumA), f1(snakeBal.sumB), f2(snakeBal.diff)],
    ];
    if (realBal) cmp.unshift(["12/19 真实分组", f1(realBal.sumA), f1(realBal.sumB), f2(realBal.diff)]);
    h += tbl(["方法", "A 组总 r", "B 组总 r", "|sum(A)−sum(B)|"], cmp);
    var better = randBal.diff - snakeBal.diff;
    h += '<div class="call"><b>均衡对比</b>按 r 蛇形分组并做跨组微调后，两组总 r 差值是 ' + f2(snakeBal.diff) +
      "；同一次随机抽签的差值是 " + f2(randBal.diff) +
      (better > 0 ? "。均衡分组比这次随机抽签少了 " + f2(better) + "。" : "。") + "</div>";
    if (STATE.mode === "snake") {
      h += "<p>做法：全部组合按组合总 r 从高到低排序，再按 1A、2B、3B、4A、5A、6B … 蛇形放入；然后反复尝试单对跨组互换，直到 |sum(A)−sum(B)| 不能再下降。本次微调 " + (STATE.snakeSnap.swaps.length) + " 次。</p>";
    } else if (STATE.mode === "random") {
      h += "<p>纯随机抽签把组合洗牌后对半放入 A/B 组。可点「重新随机抽签」再抽一次，并立即看到新的总 r 与差值。</p>";
    } else {
      h += "<p>当前展示 12/19 当晚真实分组。可切换到随机抽签或按 r 均衡重分，对照两组实力是否更接近。</p>";
    }
    h += '<div class="two">' + groupTable("A 组", groups.A) + groupTable("B 组", groups.B) + "</div>";
    return h;
  }

  function rankBadge(rank) {
    if (window.BWRecap && BWRecap.rankBadge) return BWRecap.rankBadge(rank);
    return String(rank);
  }

  function standingTable(title, rows) {
    var body = rows.map(function (r) {
      var seed = r.qualify ? ((title.indexOf("A") === 0 ? "A" : "B") + r.rank) : "—";
      var rankHtml = rankBadge(r.rank) + " " + r.rank + (r.qualify ? ' <span class="bw-qual-tag">晋级八强</span>' : "");
      var row = [H(rankHtml), esc(pairName(r.pair)), String(r.w), String(r.l), (r.net > 0 ? "+" : "") + r.net, String(r.pf), String(r.pa), r.qualify ? ("晋级八强 " + seed) : "—"];
      if (r.qualify) row._cls = "qual";
      row._attrs = pairAttrs(r.pair);
      return row;
    });
    return "<h3>" + title + "</h3>" + tbl(["排名", "组合", "胜", "负", "净胜分", "得分", "失分", "出线"], body);
  }

  function matchTable(matches, editable) {
    var rows = matches.map(function (m) {
      var score = m.score_a == null ? "—" : (m.score_a + " : " + m.score_b);
      if (editable) {
        score = '<input class="sc" data-mid="' + esc(m.id) + '" data-side="a" value="' + (m.score_a == null ? "" : m.score_a) + '" inputmode="numeric"> : ' +
          '<input class="sc" data-mid="' + esc(m.id) + '" data-side="b" value="' + (m.score_b == null ? "" : m.score_b) + '" inputmode="numeric">';
      }
      var row = [esc(m.id), H(esc(pairName(m.a))), H(score), H(esc(pairName(m.b))), m.source || "—"];
      row._attrs = 'data-pair="' + esc(pairKey(m.a) + "||" + pairKey(m.b)) + '" data-p1="' + esc((m.a && m.a.p1.name) || "") + '" data-p2="' + esc((m.a && m.a.p2.name) || "") + '" data-p3="' + esc((m.b && m.b.p1.name) || "") + '" data-p4="' + esc((m.b && m.b.p2.name) || "") + '"';
      return row;
    });
    return tbl(["场次", "组合 A", "比分", "组合 B", "来源"], rows);
  }

  function renderRoundRobin() {
    var groups = currentGroups();
    STATE.groups = groups;
    var rr = rrBundle(groups);
    var admin = window.BWRole && window.BWRole.isAdmin();
    var editable = !!admin && !(STATE.source === "real" && STATE.mode === "real");
    var h = "<p>A 组与 B 组各 11 对，组内单循环。排名先看胜场，再看净胜分，再看得分数。每组前 4 名出线，记为 A1–A4、B1–B4。</p>";
    if (editable) {
      h += '<div class="row"><button type="button" class="pri" id="btnSim">按实力模拟循环赛</button><span class="small">也可直接改比分，积分榜和出线会立即重算。</span></div>';
    } else if (STATE.source === "real" && STATE.mode === "real") {
      h += "<p>当前使用 12/19 实打的 110 场循环赛比分。</p>";
    }
    h += '<div class="two">' + groupTable("A 组", groups.A) + groupTable("B 组", groups.B) + "</div>";
    var group = STATE.groupView || "A";
    h += '<div class="bw-group-toggle" id="abGroupToggle"><button type="button" data-g="A"' + (group !== "B" ? ' class="on"' : "") + '>A 组</button><button type="button" data-g="B"' + (group === "B" ? ' class="on"' : "") + ">B 组</button></div>";
    h += '<div class="ab-stand-a bw-stand-panel' + (group === "B" ? " is-off" : "") + '">' + standingTable("A 组积分榜（11 队）", rr.standA) + "</div>";
    h += '<div class="ab-stand-b bw-stand-panel' + (group === "B" ? "" : " is-off") + '">' + standingTable("B 组积分榜（11 队）", rr.standB) + "</div>";
    h += "<h3>A 组循环赛对阵</h3>" + matchTable(rr.matchesA, editable);
    h += "<h3>B 组循环赛对阵</h3>" + matchTable(rr.matchesB, editable);
    return h;
  }

  function koCard(m) {
    var left = m.a ? pairName(m.a.pair) : "待定";
    var right = m.b ? pairName(m.b.pair) : "待定";
    var score = m.score_a == null ? "vs" : (m.score_a + " : " + m.score_b);
    var winL = m.score_a != null && m.score_a > m.score_b;
    var winR = m.score_a != null && m.score_b > m.score_a;
    var names = [];
    if (m.a && m.a.pair) names.push(m.a.pair.p1.name, m.a.pair.p2.name, pairName(m.a.pair));
    if (m.b && m.b.pair) names.push(m.b.pair.p1.name, m.b.pair.p2.name, pairName(m.b.pair));
    return '<div class="ko" data-players="' + esc(names.join("|")) + '"><div class="ko-h">' + esc(m.id) + " · " + esc(m.aLabel) + " vs " + esc(m.bLabel) +
      '</div><div class="ko-b' + (winL ? " win" : "") + '">' + esc(left) + '</div><div class="ko-s">' + esc(score) +
      '</div><div class="ko-b' + (winR ? " win" : "") + '">' + esc(right) + "</div></div>";
  }

  function koColumn(title, matches) {
    return '<div class="bracket-col"><h3>' + title + "</h3>" + matches.map(koCard).join("") + "</div>";
  }

  function matchById(matches, id) {
    for (var i = 0; i < matches.length; i++) if (matches[i].id === id) return matches[i];
    return null;
  }

  function halfBlock(title, note, matches) {
    return '<div class="bracket-half"><h4>' + title + "</h4>" +
      (note ? '<p class="small">' + note + "</p>" : "") +
      matches.filter(Boolean).map(koCard).join("") + "</div>";
  }

  function renderKnockout() {
    var groups = currentGroups();
    var rr = rrBundle(groups);
    var pack = knockoutBundle(groups, rr);
    var ko = pack.ko.matches;
    var qf1 = matchById(ko, "QF1"), qf2 = matchById(ko, "QF2");
    var qf3 = matchById(ko, "QF3"), qf4 = matchById(ko, "QF4");
    var sf1 = matchById(ko, "SF1"), sf2 = matchById(ko, "SF2");
    var fin = matchById(ko, "F"), third = matchById(ko, "3P");
    var h = "<p>循环赛每组前 4 名进入淘汰赛。对阵按真实赛程从左到右推进：上半区 QF1 / QF2 → SF1，下半区 QF3 / QF4 → SF2；半决赛胜者进入决赛，负者进入季军赛。最终名次放在对阵图最后。</p>";
    h += cards([
      ["A1", pack.seeds.A[0] ? esc(pairName(pack.seeds.A[0].pair)) : "—"],
      ["A2", pack.seeds.A[1] ? esc(pairName(pack.seeds.A[1].pair)) : "—"],
      ["A3", pack.seeds.A[2] ? esc(pairName(pack.seeds.A[2].pair)) : "—"],
      ["A4", pack.seeds.A[3] ? esc(pairName(pack.seeds.A[3].pair)) : "—"],
      ["B1", pack.seeds.B[0] ? esc(pairName(pack.seeds.B[0].pair)) : "—"],
      ["B2", pack.seeds.B[1] ? esc(pairName(pack.seeds.B[1].pair)) : "—"],
      ["B3", pack.seeds.B[2] ? esc(pairName(pack.seeds.B[2].pair)) : "—"],
      ["B4", pack.seeds.B[3] ? esc(pairName(pack.seeds.B[3].pair)) : "—"],
    ]);
    var p = pack.ko.podium;
    h += '<div class="bracket-cols" id="koBracket">' +
      '<div class="bracket-col" data-round="qf"><h3>1. 八进四</h3>' +
        halfBlock("上半区", "QF1、QF2", [qf1, qf2]) +
        halfBlock("下半区", "QF3、QF4", [qf3, qf4]) +
      "</div>" +
      '<div class="bracket-col" data-round="sf"><h3>2. 四进二（半决赛）</h3>' +
        halfBlock("上半区", "SF1 = QF1 胜 vs QF2 胜", [sf1]) +
        halfBlock("下半区", "SF2 = QF3 胜 vs QF4 胜", [sf2]) +
      "</div>" +
      '<div class="bracket-col" data-round="final"><h3>3. 二进一（决赛与季军赛）</h3>' +
        halfBlock("冠亚军决赛", "SF1 胜 vs SF2 胜", [fin]) +
        halfBlock("三四名季军赛", "SF1 负 vs SF2 负", [third]) +
      "</div>" +
      '<div class="bracket-col" data-round="podium"><h3>阶段 4 · 最终结果</h3>' +
        '<div class="bw-medal-grid">' +
          '<article class="bw-medal gold"><div class="kicker">🥇 冠军</div><div class="who">' + (p.champion ? esc(pairName(p.champion.pair)) : "—") + "</div></article>" +
          '<article class="bw-medal silver"><div class="kicker">🥈 亚军</div><div class="who">' + (p.runner ? esc(pairName(p.runner.pair)) : "—") + "</div></article>" +
          '<article class="bw-medal bronze"><div class="kicker">🥉 季军</div><div class="who">' + (p.third ? esc(pairName(p.third.pair)) : "—") + "</div></article>" +
          '<article class="bw-medal teal"><div class="kicker">' + ((window.BWRecap && BWRecap.fourthMedalKicker) ? BWRecap.fourthMedalKicker() : "殿军 · 第四名") + '</div><div class="who">' + (p.fourth ? esc(pairName(p.fourth.pair)) : "—") + "</div></article>" +
        "</div>" +
      "</div>" +
      "</div>";
    if (STATE.source === "real" && STATE.mode === "real") {
      h += '<div class="call"><b>12/19 实打赛果</b>QF ·+范欣慰 21:17 Lucky+Lucky代，小贺+古古 21:15 季先生+Jj代，娟子+娟子代 21:12 Jacky+混双菜鸟，Linda+匆匆 21:10 大邱+书亚；SF ·+范欣慰 21:12 小贺+古古，Linda+匆匆 21:14 娟子+娟子代；决赛 ·+范欣慰 21:20 Linda+匆匆，冠军 ·+范欣慰；季军赛 小贺+古古 21:20 娟子+娟子代，季军 小贺+古古。</div>';
    }
    return h;
  }

  function findStanding(pair, rr) {
    var key = pairName(pair);
    var i;
    for (i = 0; i < rr.standA.length; i++) if (pairName(rr.standA[i].pair) === key) return { group: "A", row: rr.standA[i] };
    for (i = 0; i < rr.standB.length; i++) if (pairName(rr.standB[i].pair) === key) return { group: "B", row: rr.standB[i] };
    return null;
  }

  function applySearch() {
    var input = $("abSearch");
    var box = $("abHits");
    if (!input || !box) return;
    var q = (input.value || "").trim().toLowerCase();
    Array.prototype.forEach.call(document.querySelectorAll("tr.hit, .ko.hit"), function (el) { el.classList.remove("hit"); });
    if (!q) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    var groups = currentGroups();
    var rr = rrBundle(groups);
    var hits = STATE.pairs.filter(function (p) {
      return p.p1.name.toLowerCase().indexOf(q) >= 0 || p.p2.name.toLowerCase().indexOf(q) >= 0 || pairName(p).toLowerCase().indexOf(q) >= 0;
    });
    if (!hits.length) {
      box.hidden = false;
      box.innerHTML = '<div class="ab-pill">没有找到匹配的选手或组合</div>';
      return;
    }
    box.hidden = false;
    box.innerHTML = hits.map(function (p) {
      var found = findStanding(p, rr);
      var group = found ? found.group + " 组" : "未分组";
      var partner = p.p1.name.toLowerCase().indexOf(q) >= 0 ? p.p2.name : p.p1.name;
      if (p.p1.name.toLowerCase().indexOf(q) >= 0 && p.p2.name.toLowerCase().indexOf(q) >= 0) partner = p.p1.name + " / " + p.p2.name;
      var rec = found ? (found.row.w + " 胜 " + found.row.l + " 负，组内第 " + found.row.rank + " 名") : "暂无循环赛成绩";
      var qual = found && found.row.qualify ? ("已出线，八强席位 " + found.group + found.row.rank) : "未进入八强淘汰赛";
      return '<div class="ab-pill"><b>' + esc(pairName(p)) + "</b> · " + esc(group) +
        "<br>搭档：" + esc(partner) + " · 循环赛 " + esc(rec) + "<br>" + esc(qual) + "</div>";
    }).join("");
    var keys = hits.map(pairName);
    Array.prototype.forEach.call(document.querySelectorAll("[data-pair], [data-players], [data-p1]"), function (el) {
      var blob = [el.getAttribute("data-pair"), el.getAttribute("data-players"), el.getAttribute("data-p1"), el.getAttribute("data-p2"), el.getAttribute("data-p3"), el.getAttribute("data-p4")].join("|").toLowerCase();
      var hit = keys.some(function (k) { return blob.indexOf(k.toLowerCase()) >= 0; }) || blob.indexOf(q) >= 0;
      if (hit) el.classList.add("hit");
    });
  }

  function render() {
    var html = "";
    if (STATE.stage === 1) html = renderRoundRobin();
    else if (STATE.stage === 2) html = renderKnockout();
    else if (STATE.stage === 3) html = renderStage2();
    else html = renderStage1();
    $("content").innerHTML = html;
    var gal = $("abGallery");
    if (gal && window.BWRecap) {
      gal.innerHTML = BWRecap.galleryHtml("2026-12-19");
      BWRecap.bindGallery(gal);
    }
    $("ttl").textContent = [
      "",
      "1. A/B 分组与循环赛（每组 11 队）",
      "2. 淘汰赛（8 进 4 → 4 进 2 → 2 进 1）",
      "3. 分组算法对比（随机抽签 vs 按 r 均衡）",
      "4. 参赛组合与历史实力",
    ][STATE.stage];
    Array.prototype.forEach.call($("seg").children, function (b, i) { b.className = i + 1 === STATE.stage ? "on" : ""; });
    bindStage();
    applySearch();
    Array.prototype.forEach.call(document.querySelectorAll("#abGroupToggle button"), function (btn) {
      btn.onclick = function () {
        STATE.groupView = btn.getAttribute("data-g");
        render();
      };
    });
  }

  function bindStage() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-mode]"), function (btn) {
      btn.onclick = function () {
        STATE.mode = btn.getAttribute("data-mode");
        STATE.scores = {};
        render();
      };
    });
    var redraw = $("btnRedraw");
    if (redraw) redraw.onclick = function () {
      STATE.seed = (STATE.seed + 1) >>> 0;
      STATE.mode = "random";
      STATE.scores = {};
      refreshSnaps();
      render();
    };
    var sim = $("btnSim");
    if (sim) sim.onclick = function () {
      STATE.scores = {};
      render();
      setMsg("已按组合实力模拟循环赛比分，可继续手动改分。", "ok");
    };
    Array.prototype.forEach.call(document.querySelectorAll("input.sc"), function (inp) {
      inp.onchange = function () {
        var mid = inp.getAttribute("data-mid");
        var row = inp.parentNode.querySelectorAll("input.sc");
        var sa = Number(row[0].value), sb = Number(row[1].value);
        if (!isFinite(sa) || !isFinite(sb)) return;
        STATE.scores[mid] = [sa, sb];
        render();
      };
    });
  }

  function loadReal() {
    STATE.source = "real";
    STATE.mode = "real";
    STATE.pairs = AbTournament.enrichPairs(REAL_PAIRS, HIST);
    STATE.scores = {};
    STATE.stage = 1;
    refreshSnaps();
    render();
    setMsg("已载入 12/19 真实 22 对组合、110 场循环赛与 8 场淘汰赛。", "ok");
  }

  function applyUpload() {
    var raw = AbTournament.parsePairText($("rosterText").value);
    STATE.pairs = AbTournament.enrichPairs(raw, HIST);
    STATE.source = "upload";
    STATE.mode = "snake";
    STATE.scores = {};
    STATE.stage = 1;
    refreshSnaps();
    render();
    var nNew = 0;
    STATE.pairs.forEach(function (p) { if (p.p1.isNew) nNew++; if (p.p2.isNew) nNew++; });
    setMsg("已对照 " + STATE.pairs.length + " 对组合：新人 " + nNew + " 人按 r=0 计入。默认使用按 r 均衡分组，可再切换随机抽签。", "ok");
  }

  function boot() {
    Promise.all([
      fetch("../badminton-data/ratings.json").then(function (r) { if (!r.ok) throw new Error("ratings.json HTTP " + r.status); return r.json(); }),
      fetch("../badminton-data/matches_2026-12-19.csv").then(function (r) { if (!r.ok) throw new Error("matches CSV HTTP " + r.status); return r.text(); }),
    ]).then(function (xs) {
      RATINGS = xs[0];
      HIST = AbTournament.historyFromRatings(RATINGS);
      REAL_MATCHES = AbTournament.parseMatchesCsv(xs[1]);
      REAL_PAIRS = AbTournament.pairsFromMatches(REAL_MATCHES);
      loadReal();
      if (window.BWRole && BWRole.autoloadSharedRoster) BWRole.autoloadSharedRoster();
    }).catch(function (err) {
      setMsg("无法载入默认赛事数据：" + err.message + "。请通过网站打开本页。", "err");
    });
  }

  [
    "1. A/B 分组与循环赛（每组 11 队）",
    "2. 淘汰赛（8 进 4 → 4 进 2 → 2 进 1）",
    "3. 分组算法对比（随机抽签 vs 按 r 均衡）",
    "4. 参赛组合与历史实力",
  ].forEach(function (label, i) {
    var b = document.createElement("button");
    b.textContent = label;
    b.onclick = function () { STATE.stage = i + 1; render(); window.scrollTo(0, 0); };
    $("seg").appendChild(b);
  });
  $("abSearch").addEventListener("input", applySearch);
  $("rosterFile").onchange = function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () { $("rosterText").value = String(reader.result || ""); setMsg("已读入文件 " + f.name + "，请解析并生成赛程。"); };
    reader.readAsText(f, "utf-8");
  };
  $("btnLookup").onclick = function () {
    try {
      var raw = AbTournament.parsePairText($("rosterText").value);
      var pairs = AbTournament.enrichPairs(raw, HIST);
      var rows = pairs.map(function (p) {
        return [pairName(p), p.p1.isNew ? "新人 r=0" : ("#" + p.p1.rank + " / " + f1(p.p1.r)), p.p2.isNew ? "新人 r=0" : ("#" + p.p2.rank + " / " + f1(p.p2.r)), f1(p.r)];
      });
      $("lookupBox").innerHTML = "<h3>历史对照</h3>" + tbl(["组合", "选手1", "选手2", "组合总 r"], rows);
      setMsg("已对照 " + pairs.length + " 对组合。", "ok");
    } catch (err) { setMsg(err.message || String(err), "err"); }
  };
  $("btnRun").onclick = function () {
    try { applyUpload(); } catch (err) { setMsg(err.message || String(err), "err"); }
  };
  $("btnReset").onclick = function () { $("lookupBox").innerHTML = ""; loadReal(); };
  document.addEventListener("bw-role-change", function () {
    if (!(window.BWRole && window.BWRole.isAdmin())) {
      if (STATE.source !== "real") loadReal();
      else {
        STATE.mode = "real";
        render();
      }
    } else {
      render();
    }
  });
  boot();
})();
