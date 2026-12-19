/* Browser/Node port of passthrough/badminton-data/team_split.py */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.NanbeiTeamSplit = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var EPS = 1e-9;

  function InputError(message) {
    this.name = "InputError";
    this.message = message;
  }
  InputError.prototype = Object.create(Error.prototype);

  function round6(v) {
    return Math.round(v * 1e6) / 1e6;
  }
  function round2(v) {
    return Math.round(v * 100) / 100;
  }
  function round3(v) {
    return Math.round(v * 1000) / 1000;
  }

  function median(values) {
    var a = values.slice().sort(function (x, y) { return x - y; });
    var n = a.length;
    if (!n) return 0;
    if (n % 2) return a[(n - 1) / 2];
    return (a[n / 2 - 1] + a[n / 2]) / 2;
  }

  function combinations(arr, k) {
    var out = [];
    function rec(start, path) {
      if (path.length === k) {
        out.push(path.slice());
        return;
      }
      for (var i = start; i < arr.length; i++) {
        path.push(arr[i]);
        rec(i + 1, path);
        path.pop();
      }
    }
    rec(0, []);
    return out;
  }

  function normGender(g) {
    if (g == null) return null;
    var s = String(g).trim().toLowerCase();
    if (!s) return null;
    if (s === "男" || s === "m" || s === "male" || s === "man" || s === "♂") return "男";
    if (s === "女" || s === "f" || s === "female" || s === "woman" || s === "w" || s === "♀" || s === "★女" || s === "★") return "女";
    throw new InputError("无法识别的性别：" + g + "（请填 男 / 女 或 M / F）");
  }

  function pick(row, keys) {
    var names = Object.keys(row);
    for (var i = 0; i < keys.length; i++) {
      var want = keys[i].toLowerCase();
      for (var j = 0; j < names.length; j++) {
        if (names[j] != null && String(names[j]).trim().toLowerCase() === want) {
          var v = row[names[j]];
          return v == null ? "" : String(v).trim();
        }
      }
    }
    return null;
  }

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

  function detectDelim(headerLine) {
    if (headerLine.indexOf("\t") >= 0) return "\t";
    if (headerLine.indexOf(",") >= 0) return ",";
    if (headerLine.indexOf("，") >= 0) return "，";
    return null;
  }

  function looksLikeHeader(cells) {
    var joined = cells.join(" ").toLowerCase();
    return /姓名|name|选手|player|性别|gender/.test(joined);
  }

  function parseRosterText(text) {
    var raw = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    var lines = raw.split("\n").map(function (l) { return l.trim(); }).filter(function (l) { return l && l[0] !== "#"; });
    if (!lines.length) throw new InputError("名单是空的");
    var delim = detectDelim(lines[0]);
    var rows;
    if (delim) {
      rows = lines.map(function (line) { return splitCsvLine(line.replace(/，/g, delim === "," ? "," : "，"), delim); });
    } else {
      rows = lines.map(function (line) { return line.split(/\s+/); });
    }
    var start = 0;
    var header = null;
    if (looksLikeHeader(rows[0])) {
      header = rows[0];
      start = 1;
    }
    var parsed = [];
    for (var i = start; i < rows.length; i++) {
      var cells = rows[i];
      var rec;
      if (header) {
        rec = {};
        for (var c = 0; c < header.length; c++) rec[header[c]] = cells[c] || "";
        parsed.push({
          name: pick(rec, ["name", "姓名", "选手", "player"]) || "",
          gender: pick(rec, ["gender", "性别"]),
          partner: pick(rec, ["fixed_partner", "固定搭档", "partner", "搭档"]) || "",
          pair_id: pick(rec, ["pair_id", "固定搭档编号", "搭档编号", "pair"]) || "",
        });
      } else {
        parsed.push({
          name: cells[0] || "",
          gender: cells[1] || "",
          partner: cells[2] || "",
          pair_id: "",
        });
      }
    }
    return parsed.filter(function (p) { return p.name; });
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
    var missingRank = Object.keys(hist).some(function (n) { return hist[n].rank == null; });
    if (missingRank) {
      Object.keys(hist).sort(function (a, b) { return hist[b].r - hist[a].r; }).forEach(function (n, i) {
        if (hist[n].rank == null) hist[n].rank = i + 1;
      });
    }
    return hist;
  }

  function lookupRoster(rawPlayers, hist) {
    var notes = [];
    var names = rawPlayers.map(function (p) { return p.name; });
    var dup = names.filter(function (n, i) { return names.indexOf(n) !== i; });
    if (dup.length) throw new InputError("名单中姓名重复：" + dup.filter(function (n, i, a) { return a.indexOf(n) === i; }).join("、"));
    var byname = {};
    rawPlayers.forEach(function (p) { byname[p.name] = p; });

    var pid = {};
    rawPlayers.forEach(function (p) {
      if (p.pair_id) {
        if (!pid[p.pair_id]) pid[p.pair_id] = [];
        pid[p.pair_id].push(p.name);
      }
    });
    Object.keys(pid).forEach(function (k) {
      var members = pid[k];
      if (members.length !== 2) throw new InputError("pair_id=" + k + " 有 " + members.length + " 人（" + members.join("、") + "），固定搭档必须恰好两人");
      var a = members[0], b = members[1];
      [[a, b], [b, a]].forEach(function (pair) {
        var x = pair[0], y = pair[1];
        if (byname[x].partner && byname[x].partner !== y) throw new InputError(x + " 的 fixed_partner 与 pair_id 不一致");
        byname[x].partner = y;
      });
    });

    rawPlayers.forEach(function (p) {
      var q = p.partner;
      if (!q) return;
      if (q === p.name) throw new InputError(p.name + " 的固定搭档写成了自己");
      if (!byname[q]) throw new InputError(p.name + " 的固定搭档 " + q + " 不在本次名单中");
      var back = byname[q].partner;
      if (back && back !== p.name) throw new InputError("固定搭档不互相匹配：" + p.name + " → " + q + "，但 " + q + " → " + back);
      if (!back) {
        byname[q].partner = p.name;
        notes.push(q + " 未填写固定搭档，已按 " + p.name + " 的填写自动补为 " + p.name);
      }
    });

    var preview = [];
    var players = [];
    rawPlayers.forEach(function (p) {
      var h = hist[p.name] || null;
      var rosterGender = null;
      try { rosterGender = p.gender ? normGender(p.gender) : null; }
      catch (err) { throw err; }
      var histGender = h && h.gender ? h.gender : null;
      var g = rosterGender || histGender;
      var genderNote = "";
      if (rosterGender && histGender && rosterGender !== histGender) {
        genderNote = "名单性别(" + rosterGender + ")与历史库(" + histGender + ")不同，按名单为准";
        notes.push(p.name + " " + genderNote);
      }
      if (!g) throw new InputError(p.name + " 没有性别，且历史库中也查不到");
      var rec = {
        name: p.name,
        gender: g,
        rosterGender: rosterGender,
        histGender: histGender,
        genderMismatch: !!(rosterGender && histGender && rosterGender !== histGender),
        r: h ? h.r : 0,
        rank: h ? h.rank : null,
        isNew: !h,
        partner: p.partner || "",
        status: h ? "回归选手" : "新选手，默认 r=0",
      };
      preview.push(rec);
      players.push({
        name: rec.name,
        gender: rec.gender,
        r: rec.r,
        rank: rec.rank,
        new: rec.isNew,
        partner: rec.partner,
      });
    });
    if (players.length < 4) throw new InputError("参赛人数太少（至少 4 人）");
    if (players.length % 2) throw new InputError("参赛人数为奇数（" + players.length + " 人），双打无法全部两两成队");
    return { players: players, preview: preview, notes: notes };
  }

  var uid = 0;
  function makeUnit(members, fixed, bucket) {
    uid += 1;
    members = members.slice().sort(function (a, b) { return b.r - a.r; });
    var genders = members.map(function (p) { return p.gender; }).join("");
    var kind = genders.indexOf("男") >= 0 && genders.indexOf("女") >= 0 ? "男女" : genders === "男男" ? "男男" : "女女";
    return {
      id: uid,
      members: members,
      fixed: fixed,
      bucket: bucket || null,
      r: round6(members.reduce(function (s, p) { return s + p.r; }, 0)),
      kind: kind,
    };
  }
  function refresh(u) {
    u.members = u.members.slice().sort(function (a, b) { return b.r - a.r; });
    var genders = u.members.map(function (p) { return p.gender; }).join("");
    u.kind = genders.indexOf("男") >= 0 && genders.indexOf("女") >= 0 ? "男女" : genders === "男男" ? "男男" : "女女";
    u.r = round6(u.members.reduce(function (s, p) { return s + p.r; }, 0));
    return u;
  }
  function isFf(u) { return u.kind === "女女"; }
  function ffCount(units) { return units.filter(isFf).length; }
  function pJson(p) {
    return { name: p.name, gender: p.gender, r: p.r, rank: p.rank, new: p.new, court: p.r > 0 ? "高手场" : "新手场" };
  }
  function uJson(u, label) {
    return {
      id: u.id,
      label: label || u.label,
      fixed: u.fixed,
      bucket: u.bucket,
      kind: u.kind,
      r: round2(u.r),
      avg: round2(u.r / 2),
      women: u.members.filter(function (p) { return p.gender === "女"; }).length,
      court: u.r / 2 > 0 ? "高手场" : "新手场",
      members: u.members.map(pJson),
    };
  }
  function labelUnits(units) {
    units.slice().sort(function (a, b) { return b.r - a.r || a.id - b.id; }).forEach(function (u, i) {
      u.label = "U" + (i + 1);
    });
  }

  function run(players, threshold, snake) {
    threshold = threshold == null ? 2.0 : threshold;
    snake = snake || "snake";
    uid = 0;
    var trace = {};
    var byname = {};
    players.forEach(function (p) { byname[p.name] = p; });
    var nPlayers = players.length;

    var fixedUnits = [], freePlayers = [], seen = {};
    players.forEach(function (p) {
      if (seen[p.name]) return;
      if (p.partner) {
        var q = byname[p.partner];
        seen[p.name] = true;
        seen[q.name] = true;
        fixedUnits.push(makeUnit([p, q], true));
      } else {
        seen[p.name] = true;
        freePlayers.push(p);
      }
    });
    if (freePlayers.length % 2) throw new InputError("自由球员人数为奇数（" + freePlayers.length + " 人），无法全部两两成队");
    var totalUnits = fixedUnits.length + freePlayers.length / 2;
    fixedUnits.slice().sort(function (a, b) { return b.r - a.r || a.id - b.id; }).forEach(function (u, i) {
      u.label = "F" + (i + 1);
    });
    trace.step1 = {
      fixed: fixedUnits.slice().sort(function (a, b) { return b.r - a.r; }).map(function (u) { return uJson(u); }),
      free: freePlayers.slice().sort(function (a, b) { return b.r - a.r; }).map(pJson),
      total_units: totalUnits,
    };

    var rs = players.map(function (p) { return p.r; });
    var med = median(rs);
    fixedUnits.forEach(function (u) {
      u.bucket = u.r / 2 > med + EPS ? "高" : "低";
    });
    var fh = fixedUnits.filter(function (u) { return u.bucket === "高"; }).length;
    var fl = fixedUnits.length - fh;
    var targetHigh = Math.floor((totalUnits + 1) / 2);
    var targetLow = totalUnits - targetHigh;
    var needHigh = targetHigh - fh;
    var needLow = targetLow - fl;
    var overflowNote = null;
    if (needHigh < 0 || needLow < 0) {
      overflowNote = "有一个桶的固定队数已超过目标队数，该桶不再放入自由队，其余自由队全部进入另一个桶。";
      needHigh = Math.max(0, needHigh);
      needLow = freePlayers.length / 2 - needHigh;
      if (needLow < 0) {
        needLow = 0;
        needHigh = freePlayers.length / 2;
      }
    }
    var sortedPlayers = players.slice().sort(function (a, b) { return b.r - a.r; });
    trace.step2 = {
      median: round3(med),
      n: nPlayers,
      high_players: sortedPlayers.filter(function (p) { return p.r > med + EPS; }).map(pJson),
      low_players: sortedPlayers.filter(function (p) { return !(p.r > med + EPS); }).map(pJson),
      fixed_high: fixedUnits.filter(function (u) { return u.bucket === "高"; }).map(function (u) { return uJson(u); }),
      fixed_low: fixedUnits.filter(function (u) { return u.bucket === "低"; }).map(function (u) { return uJson(u); }),
      total_units: totalUnits,
      target_high: targetHigh,
      target_low: targetLow,
      need_high: needHigh,
      need_low: needLow,
      note: overflowNote,
    };

    var freeSorted = freePlayers.slice().sort(function (a, b) { return b.r - a.r || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
    var groups = { 高: freeSorted.slice(0, 2 * needHigh), 低: freeSorted.slice(2 * needHigh) };
    var freeUnits = [];
    var pairingLog = {};
    ["高", "低"].forEach(function (b) {
      var g = groups[b];
      var men = g.filter(function (p) { return p.gender === "男"; });
      var women = g.filter(function (p) { return p.gender === "女"; });
      var log = [];
      var unpairedW = women.slice();
      var leftM = [];
      men.forEach(function (m) {
        if (!unpairedW.length) {
          leftM.push(m);
          return;
        }
        var best = unpairedW[0];
        unpairedW.forEach(function (w) {
          var keyA = [round6(Math.abs(w.r - m.r)), -w.r];
          var keyB = [round6(Math.abs(best.r - m.r)), -best.r];
          if (keyA[0] < keyB[0] || (keyA[0] === keyB[0] && keyA[1] < keyB[1])) best = w;
        });
        unpairedW.splice(unpairedW.indexOf(best), 1);
        var u = makeUnit([m, best], false, b);
        freeUnits.push(u);
        log.push({ type: "男女", a: pJson(m), b: pJson(best), diff: round2(Math.abs(m.r - best.r)), unit: u.id });
      });
      [[leftM, "男男"], [unpairedW, "女女"]].forEach(function (pair) {
        var rest = pair[0].slice().sort(function (a, b) { return b.r - a.r; });
        var kind = pair[1];
        for (var i = 0; i < rest.length - 1; i += 2) {
          var u = makeUnit([rest[i], rest[i + 1]], false, b);
          freeUnits.push(u);
          log.push({ type: kind, a: pJson(rest[i]), b: pJson(rest[i + 1]), diff: round2(Math.abs(rest[i].r - rest[i + 1].r)), unit: u.id });
        }
      });
      pairingLog[b] = log;
    });
    freeUnits.slice().sort(function (a, b) { return b.r - a.r || a.id - b.id; }).forEach(function (u, i) {
      u.label = "P" + (i + 1);
    });
    var step3Units = freeUnits.map(function (u) { return uJson(u); });
    var step3ById = {};
    freeUnits.forEach(function (u) { step3ById[u.id] = u.label; });
    trace.step3 = {
      high_group: groups["高"].map(pJson),
      low_group: groups["低"].map(pJson),
      log: pairingLog,
      units: step3Units,
      ff: ffCount(freeUnits),
    };

    var swaps4 = [];
    var guard = 0;
    while (ffCount(freeUnits) > 0) {
      guard += 1;
      if (guard > 100) break;
      var ffUnits = freeUnits.filter(function (u) { return u.kind === "女女"; });
      var mmUnits = freeUnits.filter(function (u) { return u.kind === "男男" && !u.fixed; });
      if (!mmUnits.length) break;
      var best = null;
      ffUnits.forEach(function (fu) {
        mmUnits.forEach(function (mu) {
          fu.members.forEach(function (w) {
            mu.members.forEach(function (m) {
              var key = [fu.bucket === mu.bucket ? 0 : 1, round6(Math.abs(w.r - m.r)), fu.id, mu.id];
              if (!best || keyLess(key, best.key)) best = { key: key, fu: fu, mu: mu, w: w, m: m };
            });
          });
        });
      });
      var fu = best.fu, mu = best.mu, w = best.w, m = best.m;
      var before = [uJson(fu), uJson(mu)];
      fu.members = fu.members.filter(function (x) { return x !== w; }).concat([m]);
      mu.members = mu.members.filter(function (x) { return x !== m; }).concat([w]);
      refresh(fu);
      refresh(mu);
      [fu, mu].forEach(function (u) { u.bucket = u.r / 2 > med + EPS ? "高" : "低"; });
      swaps4.push({ woman: pJson(w), man: pJson(m), before: before, after: [uJson(fu), uJson(mu)], ff_after: ffCount(freeUnits.concat(fixedUnits)) });
    }
    var allUnits = fixedUnits.concat(freeUnits);
    var pre4 = {};
    freeUnits.forEach(function (u) { pre4[u.id] = u.label; });
    labelUnits(allUnits);
    var unresolvedFf = ffCount(allUnits);
    step3Units.forEach(function (d) { d.label = step3ById[d.id]; });
    trace.step3.units = step3Units;
    swaps4.forEach(function (sw) {
      sw.before.forEach(function (d) { d.label = pre4[d.id] || d.label; });
    });
    trace.step4 = {
      swaps: swaps4,
      units: allUnits.slice().sort(function (a, b) { return b.r - a.r; }).map(function (u) { return uJson(u); }),
      ff: unresolvedFf,
      fixed_ff: fixedUnits.filter(isFf).length,
    };

    var order = allUnits.slice().sort(function (a, b) { return b.r - a.r || a.id - b.id; });
    var A = [], B = [];
    var placement = [];
    order.forEach(function (u, i) {
      var g;
      if (snake === "alternate") g = i % 2 === 0 ? "A" : "B";
      else g = i % 4 === 0 || i % 4 === 3 ? "A" : "B";
      (g === "A" ? A : B).push(u);
      placement.push({ pos: i + 1, group: g, unit: uJson(u) });
    });

    function totals(AA, BB) {
      var sa = round6(AA.reduce(function (s, u) { return s + u.r; }, 0));
      var sb = round6(BB.reduce(function (s, u) { return s + u.r; }, 0));
      return [sa, sb, round6(Math.abs(sa - sb))];
    }
    function snap(AA, BB, k, swap) {
      var t = totals(AA, BB);
      return {
        k: k,
        A: round2(t[0]),
        B: round2(t[1]),
        diff: round2(t[2]),
        ff: ffCount(AA.concat(BB)),
        swap: swap || null,
        unitsA: AA.map(function (u) { return u.id; }),
        unitsB: BB.map(function (u) { return u.id; }),
      };
    }
    var conv = [snap(A, B, 0)];
    trace.step5 = { order: placement, snake: snake, state: conv[0] };

    var swapLog = [];
    function converged(AA, BB) {
      return ffCount(AA.concat(BB)) === 0 && totals(AA, BB)[2] < threshold - EPS;
    }
    function candidates(AA, BB) {
      var cur = totals(AA, BB)[2];
      var out = [];
      AA.forEach(function (a) {
        BB.forEach(function (b) {
          var t = totals(AA, BB);
          var nd = Math.abs((t[0] - a.r + b.r) - (t[1] - b.r + a.r));
          out.push([round6(nd), a, b]);
        });
      });
      out.sort(function (x, y) { return x[0] - y[0] || x[1].id - y[1].id || x[2].id - y[2].id; });
      return [cur, out];
    }

    var greedyStuck = false;
    guard = 0;
    while (!converged(A, B) && guard < 200) {
      guard += 1;
      var cc = candidates(A, B);
      var cur = cc[0], cands = cc[1];
      var improving = cands.filter(function (c) { return c[0] < cur - EPS; });
      if (ffCount(A.concat(B)) > 0) break;
      if (!improving.length) {
        greedyStuck = true;
        break;
      }
      var nd = improving[0][0], a = improving[0][1], b = improving[0][2];
      A = A.map(function (u) { return u === a ? b : u; });
      B = B.map(function (u) { return u === b ? a : u; });
      var rec = { a: uJson(a), b: uJson(b), from: "A", method: "贪心" };
      swapLog.push(rec);
      conv.push(snap(A, B, swapLog.length, rec));
    }

    if (greedyStuck && !converged(A, B)) {
      var found = null;
      var t0 = totals(A, B);
      var sa0 = t0[0], sb0 = t0[1];
      for (var k = 2; k <= Math.min(A.length, B.length); k++) {
        var bestK = null;
        combinations(A, k).forEach(function (xa) {
          combinations(B, k).forEach(function (xb) {
            var nd2 = Math.abs(
              sa0 - xa.reduce(function (s, u) { return s + u.r; }, 0) + xb.reduce(function (s, u) { return s + u.r; }, 0)
              - (sb0 - xb.reduce(function (s, u) { return s + u.r; }, 0) + xa.reduce(function (s, u) { return s + u.r; }, 0))
            );
            if (nd2 < threshold - EPS && (!bestK || nd2 < bestK[0])) bestK = [nd2, xa, xb];
          });
        });
        if (bestK) { found = bestK; break; }
        if (k >= 4) break;
      }
      if (found) {
        var xa = found[1].slice().sort(function (u, v) { return v.r - u.r; });
        var xb = found[2].slice().sort(function (u, v) { return u.r - v.r; });
        xa.forEach(function (aUnit, idx) {
          var bUnit = xb[idx];
          A = A.map(function (u) { return u === aUnit ? bUnit : u; });
          B = B.map(function (u) { return u === bUnit ? aUnit : u; });
          var rec2 = { a: uJson(aUnit), b: uJson(bUnit), from: "A", method: "最少互换搜索" };
          swapLog.push(rec2);
          conv.push(snap(A, B, swapLog.length, rec2));
        });
      }
    }

    var tf = totals(A, B);
    var sa = tf[0], sb = tf[1], diff = tf[2];
    var ok = converged(A, B);
    A = A.slice().sort(function (a, b) { return b.r - a.r; });
    B = B.slice().sort(function (a, b) { return b.r - a.r; });
    function courtSplit(units) {
      return {
        hi: units.filter(function (u) { return u.r / 2 > 0; }),
        lo: units.filter(function (u) { return u.r / 2 <= 0; }),
      };
    }
    var courts = {};
    [["A", A], ["B", B]].forEach(function (pair) {
      var split = courtSplit(pair[1]);
      courts[pair[0]] = {
        高手场: split.hi.map(function (u) { return uJson(u); }),
        新手场: split.lo.map(function (u) { return uJson(u); }),
      };
    });
    var indiv = { 高手场: [], 新手场: [] };
    players.slice().sort(function (a, b) { return b.r - a.r; }).forEach(function (p) {
      indiv[p.r > 0 ? "高手场" : "新手场"].push(pJson(p));
    });
    var unitsJson = {};
    allUnits.forEach(function (u) { unitsJson[u.id] = uJson(u); });

    return {
      threshold: threshold,
      players: players.slice().sort(function (a, b) { return b.r - a.r; }).map(pJson),
      n_players: nPlayers,
      n_units: totalUnits,
      n_fixed: fixedUnits.length,
      n_new: players.filter(function (p) { return p.new; }).length,
      n_women: players.filter(function (p) { return p.gender === "女"; }).length,
      median: round3(med),
      trace: trace,
      convergence: conv,
      swaps: swapLog,
      converged: ok,
      final: {
        A: A.map(function (u) { return uJson(u); }),
        B: B.map(function (u) { return uJson(u); }),
        sumA: round2(sa),
        sumB: round2(sb),
        diff: round2(diff),
        ff: ffCount(A.concat(B)),
        ff_units: A.concat(B).filter(isFf).map(function (u) { return uJson(u); }),
      },
      courts: courts,
      individual_courts: indiv,
      units: unitsJson,
    };
  }

  function keyLess(a, b) {
    for (var i = 0; i < a.length; i++) {
      if (a[i] < b[i]) return true;
      if (a[i] > b[i]) return false;
    }
    return false;
  }

  function splitFromText(text, ratings, threshold) {
    var hist = historyFromRatings(ratings);
    var raw = parseRosterText(text);
    var looked = lookupRoster(raw, hist);
    var result = run(looked.players, threshold == null ? 2.0 : threshold, "snake");
    result.notes = looked.notes;
    result.preview = looked.preview;
    return result;
  }

  return {
    InputError: InputError,
    parseRosterText: parseRosterText,
    historyFromRatings: historyFromRatings,
    lookupRoster: lookupRoster,
    run: run,
    splitFromText: splitFromText,
    normGender: normGender,
  };
});
