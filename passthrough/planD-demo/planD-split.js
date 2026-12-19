/* Browser live runner for 无与伦比分队演示 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.PlanDSplit = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function InputError(message) {
    this.name = "InputError";
    this.message = message;
  }
  InputError.prototype = Object.create(Error.prototype);

  function round2(v) {
    return Math.round(v * 100) / 100;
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
      if (header) {
        var rec = {};
        for (var c = 0; c < header.length; c++) rec[header[c]] = cells[c] || "";
        parsed.push({
          name: pick(rec, ["name", "姓名", "选手", "player"]) || "",
          gender: pick(rec, ["gender", "性别"]),
          partner: pick(rec, ["fixed_partner", "固定搭档", "partner", "搭档"]) || "",
        });
      } else {
        parsed.push({
          name: cells[0] || "",
          gender: cells[1] || "",
          partner: cells[2] || "",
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
    return hist;
  }

  function lookupRoster(rawPlayers, hist) {
    var notes = [];
    var names = rawPlayers.map(function (p) { return p.name; });
    var dup = names.filter(function (n, i) { return names.indexOf(n) !== i; });
    if (dup.length) throw new InputError("名单中姓名重复：" + dup.filter(function (n, i, a) { return a.indexOf(n) === i; }).join("、"));
    var preview = [];
    var players = [];
    rawPlayers.forEach(function (p) {
      var h = hist[p.name] || null;
      var rosterGender = p.gender ? normGender(p.gender) : null;
      var histGender = h && h.gender ? h.gender : null;
      var g = rosterGender || histGender;
      if (rosterGender && histGender && rosterGender !== histGender) {
        notes.push(p.name + " 名单性别(" + rosterGender + ")与历史库(" + histGender + ")不同，按名单为准");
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
    return { players: players, preview: preview, notes: notes };
  }

  function chooseShape(n) {
    if (n % 5 === 0) return { nTeams: n / 5, teamSize: 5 };
    if (n % 4 === 0) return { nTeams: n / 4, teamSize: 4 };
    var nTeams = Math.max(2, Math.round(n / 5));
    return { nTeams: nTeams, teamSize: n / nTeams };
  }

  function womenRange(nWomen, nTeams) {
    if (!nWomen) return { lo: 0, hi: 0, active: false };
    if (nWomen >= nTeams && nWomen <= 2 * nTeams) return { lo: 1, hi: 2, active: true };
    return { lo: Math.floor(nWomen / nTeams), hi: Math.ceil(nWomen / nTeams), active: true };
  }

  function snakeTeam(k, nTeams) {
    var r = Math.floor((k - 1) / nTeams), p = (k - 1) % nTeams;
    return r % 2 === 0 ? p : nTeams - 1 - p;
  }

  function cloneAsg(asg) {
    return asg.slice();
  }

  function frameOf(players, asg, nTeams, range) {
    var sums = [], women = [], sizes = [], i, k;
    for (i = 0; i < nTeams; i++) { sums.push(0); women.push(0); sizes.push(0); }
    for (k = 1; k <= players.length; k++) {
      var t = asg[k];
      sums[t] += players[k - 1].r;
      sizes[t] += 1;
      if (players[k - 1].gender === "女") women[t] += 1;
    }
    var means = sums.map(function (s, idx) { return sizes[idx] ? round2(s / sizes[idx]) : 0; });
    var spread = means.length ? round2(Math.max.apply(null, means) - Math.min.apply(null, means)) : 0;
    var ok = 0, viol = 0;
    for (i = 0; i < nTeams; i++) {
      var good = !range.active || (women[i] >= range.lo && women[i] <= range.hi);
      if (good) ok += 1;
      else viol += 1;
    }
    return { asg: cloneAsg(asg), sums: sums, means: means, women: women, sizes: sizes, spread: spread, ok: ok, viol: viol };
  }

  function better(a, b) {
    if (a.viol !== b.viol) return a.viol < b.viol;
    if (Math.abs(a.spread - b.spread) > 1e-9) return a.spread < b.spread;
    return false;
  }

  function run(players) {
    var ranked = players.slice().sort(function (a, b) {
      if (b.r !== a.r) return b.r - a.r;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });
    ranked.forEach(function (p, i) { p.seed = i + 1; });
    var n = ranked.length;
    var shape = chooseShape(n);
    var nTeams = shape.nTeams;
    if (nTeams < 2) throw new InputError("至少需要分成 2 组");
    var nWomen = ranked.filter(function (p) { return p.gender === "女"; }).length;
    var range = womenRange(nWomen, nTeams);
    var protect = Math.min(nTeams, n);
    var asg = [-1];
    var k;
    for (k = 1; k <= n; k++) asg.push(snakeTeam(k, nTeams));
    var frames = [frameOf(ranked, asg, nTeams, range)];
    var swaps = [];
    var target = 2;
    var guard = 0;
    while (guard++ < 24) {
      var cur = frames[frames.length - 1];
      if (cur.viol === 0 && cur.spread < target - 1e-9) break;
      var best = null, bestFrame = null, xBest = 0, yBest = 0;
      var x, y;
      for (x = protect + 1; x <= n; x++) {
        for (y = x + 1; y <= n; y++) {
          if (asg[x] === asg[y]) continue;
          var next = cloneAsg(asg);
          var tmp = next[x]; next[x] = next[y]; next[y] = tmp;
          var fr = frameOf(ranked, next, nTeams, range);
          if (!bestFrame || better(fr, bestFrame) || (fr.viol === bestFrame.viol && fr.spread === bestFrame.spread && (x < xBest || (x === xBest && y < yBest)))) {
            if (!bestFrame || better(fr, bestFrame)) {
              bestFrame = fr;
              xBest = x;
              yBest = y;
              best = next;
            }
          }
        }
      }
      if (!bestFrame || !better(bestFrame, cur)) break;
      swaps.push({ x: xBest, y: yBest, from: [asg[xBest], asg[yBest]], before: cur, after: bestFrame });
      asg = best;
      frames.push(bestFrame);
    }
    var members = [];
    var t;
    for (t = 0; t < nTeams; t++) members.push([]);
    for (k = 1; k <= n; k++) members[asg[k]].push(ranked[k - 1]);
    members.forEach(function (team) {
      team.sort(function (a, b) { return a.seed - b.seed; });
    });
    return {
      players: ranked,
      nPlayers: n,
      nTeams: nTeams,
      teamSize: shape.teamSize,
      nWomen: nWomen,
      womenRange: range,
      protect: protect,
      frames: frames,
      swaps: swaps,
      finalAsg: asg,
      teams: members,
      snakeSpread: frames[0].spread,
      finalSpread: frames[frames.length - 1].spread,
      target: target,
    };
  }

  function splitFromText(text, ratings) {
    var hist = historyFromRatings(ratings);
    var raw = parseRosterText(text);
    var looked = lookupRoster(raw, hist);
    var result = run(looked.players);
    result.notes = looked.notes;
    result.preview = looked.preview;
    return result;
  }

  function exportTeamsCsv(result) {
    var lines = ["组,选手,性别,实力值r,本次名次,历史名次,身份"];
    result.teams.forEach(function (team, i) {
      team.forEach(function (p) {
        lines.push([
          i + 1,
          p.name,
          p.gender,
          p.r,
          p.seed,
          p.rank == null ? "" : p.rank,
          p.new ? "新选手 r=0" : "回归选手",
        ].join(","));
      });
    });
    return lines.join("\n") + "\n";
  }

  return {
    InputError: InputError,
    parseRosterText: parseRosterText,
    historyFromRatings: historyFromRatings,
    lookupRoster: lookupRoster,
    run: run,
    splitFromText: splitFromText,
    exportTeamsCsv: exportTeamsCsv,
    normGender: normGender,
  };
});
