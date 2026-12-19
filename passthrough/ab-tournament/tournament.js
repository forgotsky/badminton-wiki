/* 组内对抗赛：名单解析、历史 r 对照、A/B 分组、循环赛与八强淘汰赛 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AbTournament = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function InputError(message) {
    this.name = "InputError";
    this.message = message;
  }
  InputError.prototype = Object.create(Error.prototype);

  function round2(v) { return Math.round(v * 100) / 100; }

  function splitCsvLine(line, delim) {
    var out = [], cur = "", inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (inQ) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = false;
        } else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === delim) { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(function (s) { return s.trim(); });
  }

  function detectDelim(line) {
    if (line.indexOf("\t") >= 0) return "\t";
    if (line.indexOf(",") >= 0) return ",";
    if (line.indexOf("，") >= 0) return "，";
    if (line.indexOf("+") >= 0) return "+";
    return null;
  }

  function looksLikeHeader(cells) {
    return /选手|姓名|name|player|队名|team/.test(cells.join(" ").toLowerCase());
  }

  function parsePairText(text) {
    var raw = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    var lines = raw.split("\n").map(function (l) { return l.trim(); }).filter(function (l) { return l && l[0] !== "#"; });
    if (!lines.length) throw new InputError("组合名单是空的");
    var delim = detectDelim(lines[0]) || ",";
    var rows = lines.map(function (line) {
      var use = detectDelim(line) || delim;
      if (use === "+") return line.split("+").map(function (s) { return s.trim(); });
      return splitCsvLine(line.replace(/，/g, ","), use === "，" ? "," : use);
    });
    var start = looksLikeHeader(rows[0]) ? 1 : 0;
    var pairs = [];
    for (var i = start; i < rows.length; i++) {
      var cells = rows[i].filter(Boolean);
      if (!cells.length) continue;
      var team = "", p1 = "", p2 = "";
      if (cells.length >= 3) { team = cells[0]; p1 = cells[1]; p2 = cells[2]; }
      else if (cells.length === 2) { p1 = cells[0]; p2 = cells[1]; }
      else throw new InputError("第 " + (i + 1) + " 行无法识别，请使用「选手1, 选手2」或「队名, 选手1, 选手2」");
      if (!p1 || !p2) throw new InputError("第 " + (i + 1) + " 行缺少选手姓名");
      if (p1 === p2) throw new InputError(p1 + " 不能和自己组成双打");
      pairs.push({ team: team, p1: p1, p2: p2 });
    }
    if (pairs.length < 8) throw new InputError("至少需要 8 对组合，才能分成 A/B 组并决出八强");
    var names = [];
    pairs.forEach(function (p) { names.push(p.p1, p.p2); });
    var dup = names.filter(function (n, i) { return names.indexOf(n) !== i; });
    if (dup.length) throw new InputError("选手重复出现：" + dup.filter(function (n, i, a) { return a.indexOf(n) === i; }).join("、"));
    return pairs;
  }

  function historyFromRatings(ratings) {
    var hist = {};
    var players = ratings && ratings.players ? ratings.players : [];
    if (Array.isArray(ratings) || (ratings && !ratings.players && typeof ratings === "object")) {
      Object.keys(ratings).forEach(function (name) {
        var v = ratings[name];
        hist[name] = { r: Number(v.r), rank: v.rank == null ? null : Number(v.rank), gender: v.gender && v.gender !== "未知" ? v.gender : null };
      });
    } else {
      players.forEach(function (p) {
        hist[p.name] = {
          r: Number(p.r_latest),
          rank: p.rank_latest == null ? null : Number(p.rank_latest),
          gender: p.gender && p.gender !== "未知" ? p.gender : null,
        };
      });
    }
    return hist;
  }

  function lookupPlayer(name, hist) {
    var h = hist[name] || null;
    return {
      name: name,
      r: h ? h.r : 0,
      rank: h ? h.rank : null,
      gender: h && h.gender ? h.gender : "",
      isNew: !h,
    };
  }

  function enrichPairs(rawPairs, hist) {
    return rawPairs.map(function (pair, i) {
      var a = lookupPlayer(pair.p1, hist);
      var b = lookupPlayer(pair.p2, hist);
      var label = pair.team || (pair.p1 + "+" + pair.p2);
      return {
        id: pair.id || ("P" + (i + 1)),
        team: label,
        p1: a,
        p2: b,
        r: round2(a.r + b.r),
        realGroup: pair.realGroup || "",
        realSeed: pair.realSeed || "",
      };
    });
  }

  function parseMatchesCsv(text) {
    var lines = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n").filter(Boolean);
    if (lines.length < 2) throw new InputError("比赛记录是空的");
    var header = splitCsvLine(lines[0], ",");
    var rows = [];
    for (var i = 1; i < lines.length; i++) {
      var cells = splitCsvLine(lines[i], ",");
      var rec = {};
      header.forEach(function (h, j) { rec[h] = cells[j] || ""; });
      rec.score_a = Number(rec.score_a);
      rec.score_b = Number(rec.score_b);
      rows.push(rec);
    }
    return rows;
  }

  function pairsFromMatches(matches) {
    var seen = {};
    var pairs = [];
    matches.forEach(function (m) {
      if (String(m.stage).indexOf("循环") !== 0) return;
      [["team_a", "team_a_p1", "team_a_p2"], ["team_b", "team_b_p1", "team_b_p2"]].forEach(function (keys) {
        var id = m[keys[0]];
        if (seen[id]) return;
        seen[id] = true;
        pairs.push({
          id: id,
          team: m[keys[1]] + "+" + m[keys[2]],
          p1: m[keys[1]],
          p2: m[keys[2]],
          realGroup: id.charAt(0),
          realSeed: id,
        });
      });
    });
    pairs.sort(function (a, b) {
      if (a.realGroup !== b.realGroup) return a.realGroup < b.realGroup ? -1 : 1;
      return Number(a.id.slice(1)) - Number(b.id.slice(1));
    });
    return pairs;
  }

  function sumR(list) {
    return round2(list.reduce(function (s, p) { return s + p.r; }, 0));
  }

  function balanceOf(groupA, groupB) {
    var sumA = sumR(groupA), sumB = sumR(groupB);
    return {
      sumA: sumA,
      sumB: sumB,
      meanA: groupA.length ? round2(sumA / groupA.length) : 0,
      meanB: groupB.length ? round2(sumB / groupB.length) : 0,
      diff: round2(Math.abs(sumA - sumB)),
      nA: groupA.length,
      nB: groupB.length,
    };
  }

  function mulberry32(seed) {
    var t = seed >>> 0;
    return function () {
      t += 0x6D2B79F5;
      var r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(list, seed) {
    var a = list.slice();
    var rnd = mulberry32(seed == null ? Date.now() : seed);
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  function splitCounts(n) {
    var nA = Math.ceil(n / 2);
    return { nA: nA, nB: n - nA };
  }

  function randomGroups(pairs, seed) {
    var shuffled = shuffle(pairs, seed);
    var c = splitCounts(shuffled.length);
    return { A: shuffled.slice(0, c.nA), B: shuffled.slice(c.nA), seed: seed, mode: "random" };
  }

  function snakeGroups(pairs) {
    var ranked = pairs.slice().sort(function (a, b) {
      if (b.r !== a.r) return b.r - a.r;
      return a.team < b.team ? -1 : 1;
    });
    var A = [], B = [];
    ranked.forEach(function (p, i) {
      var pos = i + 1;
      var cycle = (pos - 1) % 4;
      if (cycle === 0 || cycle === 3) A.push(p);
      else B.push(p);
    });
    return { A: A, B: B, ranked: ranked, mode: "snake" };
  }

  function greedyBalance(groups) {
    var A = groups.A.slice(), B = groups.B.slice();
    var swaps = [];
    var guard = 0;
    while (guard++ < 40) {
      var cur = Math.abs(sumR(A) - sumR(B));
      var best = cur, bi = -1, bj = -1;
      for (var i = 0; i < A.length; i++) {
        for (var j = 0; j < B.length; j++) {
          var next = Math.abs((sumR(A) - A[i].r + B[j].r) - (sumR(B) - B[j].r + A[i].r));
          if (next + 1e-9 < best) { best = next; bi = i; bj = j; }
        }
      }
      if (bi < 0) break;
      var pa = A[bi], pb = B[bj];
      A[bi] = pb; B[bj] = pa;
      swaps.push({ a: pa, b: pb, diff: round2(best) });
    }
    A.sort(function (a, b) { return b.r - a.r; });
    B.sort(function (a, b) { return b.r - a.r; });
    return { A: A, B: B, swaps: swaps, mode: groups.mode };
  }

  function realGroups(pairs) {
    return {
      A: pairs.filter(function (p) { return p.realGroup === "A"; }),
      B: pairs.filter(function (p) { return p.realGroup === "B"; }),
      mode: "real",
    };
  }

  function simulateScore(ra, rb) {
    if (Math.abs(ra - rb) < 1e-9) return [21, 19];
    var gap = Math.abs(ra - rb);
    var lose = Math.max(6, Math.min(20, Math.round(21 - Math.min(15, 4 + gap * 0.7))));
    return ra > rb ? [21, lose] : [lose, 21];
  }

  function pairKey(a, b) {
    return a.id < b.id ? a.id + "||" + b.id : b.id + "||" + a.id;
  }

  function roundRobinMatches(group, prefix) {
    var matches = [];
    for (var i = 0; i < group.length; i++) {
      for (var j = i + 1; j < group.length; j++) {
        matches.push({
          id: prefix + (i + 1) + "-vs-" + prefix + (j + 1),
          a: group[i],
          b: group[j],
          stage: "循环" + prefix + "组",
        });
      }
    }
    return matches;
  }

  function applyScores(matches, scoreMap, simulate) {
    return matches.map(function (m) {
      var key = m.id;
      var alt = pairKey(m.a, m.b);
      var sc = scoreMap[key] || scoreMap[alt];
      var sa, sb, source;
      if (sc) { sa = sc[0]; sb = sc[1]; source = "录入"; }
      else if (simulate) {
        var sim = simulateScore(m.a.r, m.b.r);
        sa = sim[0]; sb = sim[1]; source = "模拟";
      } else { sa = null; sb = null; source = ""; }
      return {
        id: m.id,
        stage: m.stage,
        a: m.a,
        b: m.b,
        score_a: sa,
        score_b: sb,
        source: source,
      };
    });
  }

  function h2hWinner(matches, idA, idB) {
    for (var i = 0; i < matches.length; i++) {
      var m = matches[i];
      if (m.score_a == null || m.score_b == null) continue;
      var ids = [m.a.id, m.b.id];
      if (ids.indexOf(idA) < 0 || ids.indexOf(idB) < 0) continue;
      if (m.score_a === m.score_b) return 0;
      var winId = m.score_a > m.score_b ? m.a.id : m.b.id;
      return winId === idA ? -1 : 1;
    }
    return 0;
  }

  function standings(group, matches) {
    var rec = {};
    group.forEach(function (p) {
      rec[p.id] = { pair: p, w: 0, l: 0, pf: 0, pa: 0, played: 0 };
    });
    matches.forEach(function (m) {
      if (m.score_a == null || m.score_b == null || !m.a || !m.b) return;
      var A = rec[m.a.id], B = rec[m.b.id];
      if (!A || !B) return;
      A.pf += m.score_a; A.pa += m.score_b; A.played += 1;
      B.pf += m.score_b; B.pa += m.score_a; B.played += 1;
      if (m.score_a > m.score_b) { A.w += 1; B.l += 1; }
      else { B.w += 1; A.l += 1; }
    });
    var rows = group.map(function (p) {
      var r = rec[p.id];
      r.net = r.pf - r.pa;
      return r;
    });
    rows.sort(function (a, b) {
      if (b.w !== a.w) return b.w - a.w;
      var h2h = h2hWinner(matches, a.pair.id, b.pair.id);
      if (h2h) return h2h;
      if (b.net !== a.net) return b.net - a.net;
      if (b.pf !== a.pf) return b.pf - a.pf;
      return a.pair.team < b.pair.team ? -1 : 1;
    });
    rows.forEach(function (r, i) { r.rank = i + 1; r.qualify = i < 4; });
    return rows;
  }

  function seedQualifiers(rowsA, rowsB) {
    function take(rows, prefix) {
      return rows.slice(0, 4).map(function (r, i) {
        return { seed: prefix + (i + 1), pair: r.pair, standing: r };
      });
    }
    return { A: take(rowsA, "A"), B: take(rowsB, "B") };
  }

  function findSeed(seeds, label) {
    var g = label.charAt(0);
    var n = Number(label.slice(1));
    return seeds[g][n - 1];
  }

  var KO_PLAN = [
    { id: "QF1", stage: "八进四", a: "A1", b: "B4" },
    { id: "QF2", stage: "八进四", a: "A3", b: "B2" },
    { id: "QF3", stage: "八进四", a: "B1", b: "A4" },
    { id: "QF4", stage: "八进四", a: "A2", b: "B3" },
    { id: "SF1", stage: "半决赛", a: "QF1", b: "QF2" },
    { id: "SF2", stage: "半决赛", a: "QF3", b: "QF4" },
    { id: "F", stage: "决赛", a: "SF1", b: "SF2" },
    { id: "3P", stage: "季军赛", a: "SF1L", b: "SF2L" },
  ];

  function winnerOf(match) {
    if (!match || match.score_a == null) return null;
    return match.score_a > match.score_b ? match.a : match.b;
  }
  function loserOf(match) {
    if (!match || match.score_a == null) return null;
    return match.score_a > match.score_b ? match.b : match.a;
  }

  function resolveSide(token, seeds, played) {
    if (token === "SF1L") return loserOf(played.SF1);
    if (token === "SF2L") return loserOf(played.SF2);
    if (/^[AB][1-4]$/.test(token)) {
      var s = findSeed(seeds, token);
      return s ? { seed: token, pair: s.pair } : null;
    }
    var prev = played[token];
    var w = winnerOf(prev);
    return w ? { seed: token + "胜", pair: w.pair } : null;
  }

  function buildKnockout(seeds, scoreMap, simulate) {
    var played = {};
    var out = [];
    KO_PLAN.forEach(function (plan) {
      var left = resolveSide(plan.a, seeds, played);
      var right = resolveSide(plan.b, seeds, played);
      var match = {
        id: plan.id,
        stage: plan.stage,
        aLabel: plan.a,
        bLabel: plan.b,
        a: left,
        b: right,
        score_a: null,
        score_b: null,
        source: "",
      };
      if (left && right) {
        var sc = scoreMap[plan.id];
        if (sc) { match.score_a = sc[0]; match.score_b = sc[1]; match.source = "录入"; }
        else if (simulate) {
          var sim = simulateScore(left.pair.r, right.pair.r);
          match.score_a = sim[0]; match.score_b = sim[1]; match.source = "模拟";
        }
      }
      played[plan.id] = {
        a: left,
        b: right,
        score_a: match.score_a,
        score_b: match.score_b,
      };
      out.push(match);
    });
    var podium = {
      champion: winnerOf(played.F),
      runner: loserOf(played.F),
      third: winnerOf(played["3P"]),
      fourth: loserOf(played["3P"]),
    };
    return { matches: out, podium: podium };
  }

  function scoresFromRealMatches(matches, pairByPlayers) {
    var map = {};
    matches.forEach(function (m) {
      var a = pairByPlayers[m.team_a_p1 + "||" + m.team_a_p2] || pairByPlayers[m.team_a_p2 + "||" + m.team_a_p1];
      var b = pairByPlayers[m.team_b_p1 + "||" + m.team_b_p2] || pairByPlayers[m.team_b_p2 + "||" + m.team_b_p1];
      if (String(m.stage).indexOf("循环") === 0 && a && b) {
        var key = a.id + "||" + b.id;
        if (a.id === m.team_a || (a.p1.name === m.team_a_p1 && a.p2.name === m.team_a_p2)) map[key] = [m.score_a, m.score_b];
        else map[key] = [m.score_b, m.score_a];
        map[m.match_id] = [m.score_a, m.score_b];
      } else if (m.match_id) {
        map[m.match_id] = [m.score_a, m.score_b];
      }
    });
    return map;
  }

  function indexPairs(pairs) {
    var byPlayers = {};
    pairs.forEach(function (p) {
      byPlayers[p.p1.name + "||" + p.p2.name] = p;
      byPlayers[p.p2.name + "||" + p.p1.name] = p;
    });
    return byPlayers;
  }

  return {
    InputError: InputError,
    parsePairText: parsePairText,
    historyFromRatings: historyFromRatings,
    enrichPairs: enrichPairs,
    parseMatchesCsv: parseMatchesCsv,
    pairsFromMatches: pairsFromMatches,
    balanceOf: balanceOf,
    randomGroups: randomGroups,
    snakeGroups: snakeGroups,
    greedyBalance: greedyBalance,
    realGroups: realGroups,
    simulateScore: simulateScore,
    roundRobinMatches: roundRobinMatches,
    applyScores: applyScores,
    standings: standings,
    seedQualifiers: seedQualifiers,
    buildKnockout: buildKnockout,
    scoresFromRealMatches: scoresFromRealMatches,
    indexPairs: indexPairs,
    pairKey: pairKey,
    KO_PLAN: KO_PLAN,
  };
});
