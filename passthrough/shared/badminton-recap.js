/* Shared match recap: standings, knockout timeline, medal cards, album gallery */
(function (global) {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function f1(v) {
    if (v === null || v === undefined || v === "") return "—";
    var n = Number(v);
    return (n > 0 ? "+" : "") + n.toFixed(1);
  }

  function fourthMedalSvg(size) {
    var px = size || 22;
    var h = Math.round(px * 1.22);
    return '<svg class="bw-medal-4" viewBox="0 0 32 40" width="' + px + '" height="' + h + '" role="img" aria-label="殿军第四名奖牌" focusable="false">' +
      '<path d="M7.2 1.4h6.1L16 12.6 18.7 1.4h6.1L19.4 16.2h-6.8L7.2 1.4z" fill="#0f766e"/>' +
      '<path d="M8.6 1.4h3.3L16 11.2 13.4 1.4H8.6z" fill="#5eead4" opacity=".55"/>' +
      '<path d="M20.1 1.4h3.3L19.2 16.2h-2.4L20.1 1.4z" fill="#115e59"/>' +
      '<circle cx="16" cy="25.2" r="12.2" fill="#0f766e"/>' +
      '<circle cx="16" cy="25.2" r="12.2" fill="none" stroke="#99f6e4" stroke-width="1.15"/>' +
      '<circle cx="16" cy="25.2" r="9.35" fill="#115e59"/>' +
      '<circle cx="16" cy="25.2" r="9.35" fill="none" stroke="#ccfbf1" stroke-width="1.05"/>' +
      '<ellipse cx="12.4" cy="21.1" rx="4.1" ry="2.35" fill="#ecfdf5" opacity=".42"/>' +
      '<text x="16" y="29.1" text-anchor="middle" fill="#f0fdfa" font-size="12.5" font-weight="800" font-family="ui-sans-serif,system-ui,sans-serif">4</text>' +
      "</svg>";
  }

  function fourthMedalKicker() {
    return fourthMedalSvg(20) + " 殿军";
  }

  function rankBadge(rank) {
    if (rank === 1) return '<span class="bw-rank bw-rank-1" title="第1名">🥇</span>';
    if (rank === 2) return '<span class="bw-rank bw-rank-2" title="第2名">🥈</span>';
    if (rank === 3) return '<span class="bw-rank bw-rank-3" title="第3名">🥉</span>';
    if (rank === 4) return '<span class="bw-rank bw-rank-4" title="第4名 殿军">' + fourthMedalSvg(22) + "</span>";
    return '<span class="bw-rank">' + rank + "</span>";
  }

  function placeholderSvg(label) {
    return '<svg viewBox="0 0 320 180" role="img" aria-label="' + esc(label) + '">' +
      '<rect width="320" height="180" fill="#166534"/>' +
      '<rect x="18" y="16" width="284" height="148" fill="none" stroke="#bbf7d0" stroke-width="3"/>' +
      '<line x1="160" y1="16" x2="160" y2="164" stroke="#bbf7d0" stroke-width="2"/>' +
      '<rect x="18" y="62" width="70" height="56" fill="none" stroke="#86efac" stroke-width="2"/>' +
      '<rect x="232" y="62" width="70" height="56" fill="none" stroke="#86efac" stroke-width="2"/>' +
      '<circle cx="160" cy="90" r="18" fill="none" stroke="#fde68a" stroke-width="2"/>' +
      '<text x="160" y="168" text-anchor="middle" fill="#ecfdf3" font-size="12">' + esc(label) + "</text>" +
      "</svg>";
  }

  function albums() {
    if (global.BWRole && global.BWRole.readMergedAlbums) return global.BWRole.readMergedAlbums();
    return (global.BWRole && global.BWRole.readAlbums) ? global.BWRole.readAlbums() : {};
  }

  function galleryHtml(date) {
    var pack = albums()[date] || {};
    function slot(key, title, empty) {
      var src = pack[key];
      var inner = src
        ? '<img src="' + src + '" alt="' + esc(title) + '">'
        : placeholderSvg(empty);
      return '<figure class="bw-photo-slot" data-photo="' + (src ? "1" : "0") + '" data-title="' + esc(title) + '">' +
        inner + '<figcaption class="cap">' + esc(title) + (src ? "" : " · " + empty) + "</figcaption></figure>";
    }
    var extras = (pack.extras || []).map(function (src, i) {
      return '<figure class="bw-photo-slot" data-photo="1" data-title="精彩瞬间 ' + (i + 1) + '">' +
        '<img src="' + src + '" alt="精彩瞬间 ' + (i + 1) + '"><figcaption class="cap">精彩瞬间 ' + (i + 1) + "</figcaption></figure>";
    }).join("");
    return '<section class="bw-gallery" id="match-gallery">' +
      "<h3>赛事精彩相册集</h3>" +
      '<div class="bw-gallery-grid">' +
      slot("pre", "赛前大合影", "待管理员上传赛前大合影") +
      slot("podium", "冠亚季殿领奖合影", "待管理员上传冠亚季殿合影") +
      extras +
      "</div>" +
      '<p class="note">后续支持扩展更多精彩瞬间照片 / 视频。球友视图仅可查看，不能上传。</p>' +
      '<p class="bw-gallery-cta"><a class="bw-btn pri" href="../photo-gallery/?date=' + encodeURIComponent(date) + '">打开赛事相册 Pro（含二维码海报与找自己）</a></p>' +
      "</section>";
  }

  function bindGallery(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll(".bw-photo-slot"), function (fig) {
      fig.onclick = function () {
        var img = fig.querySelector("img");
        var title = fig.getAttribute("data-title") || "赛事照片";
        var html = "<h3 style='margin:0 28px 8px 0'>" + esc(title) + "</h3>";
        if (img) html += '<img src="' + img.getAttribute("src") + '" alt="' + esc(title) + '" style="width:100%;border-radius:12px">';
        else html += fig.querySelector("svg") ? fig.querySelector("svg").outerHTML : "<p>暂无照片</p>";
        if (global.BWRole && global.BWRole.openLightbox) global.BWRole.openLightbox(html);
      };
    });
  }

  function groupStandings(matches, stage) {
    var g = matches.filter(function (m) { return m.stage === stage; });
    var teams = {};
    g.forEach(function (m) {
      [[m.team_a, m.a], [m.team_b, m.b]].forEach(function (pair) {
        var t = pair[0], pl = pair[1];
        teams[t] = teams[t] || { t: t, pl: pl, w: 0, l: 0, net: 0, pf: 0, pa: 0 };
      });
    });
    g.forEach(function (m) {
      var A = teams[m.team_a], B = teams[m.team_b];
      A.net += m.pa - m.pb; B.net += m.pb - m.pa;
      A.pf += m.pa; A.pa += m.pb; B.pf += m.pb; B.pa += m.pa;
      if (m.pa > m.pb) { A.w++; B.l++; } else { B.w++; A.l++; }
    });
    var order = Object.keys(teams).sort(function (a, b) {
      return teams[b].w - teams[a].w || teams[b].net - teams[a].net || teams[b].pf - teams[a].pf;
    });
    return order.map(function (t, i) {
      var T = teams[t];
      T.rank = i + 1;
      return T;
    });
  }

  function team1212Standings(matches) {
    var by = {};
    matches.forEach(function (m) {
      (by[m.match_id] = by[m.match_id] || []).push(m);
    });
    var teams = {};
    Object.keys(by).forEach(function (mid) {
      var segs = by[mid];
      var ta = segs[0].team_a, tb = segs[0].team_b;
      var pa = 0, pb = 0;
      segs.forEach(function (m) { pa += Number(m.pa) || 0; pb += Number(m.pb) || 0; });
      teams[ta] = teams[ta] || { t: ta, w: 0, l: 0, net: 0, pf: 0, pa: 0, pl: [] };
      teams[tb] = teams[tb] || { t: tb, w: 0, l: 0, net: 0, pf: 0, pa: 0, pl: [] };
      teams[ta].pf += pa; teams[ta].pa += pb; teams[ta].net += pa - pb;
      teams[tb].pf += pb; teams[tb].pa += pa; teams[tb].net += pb - pa;
      if (pa > pb) { teams[ta].w++; teams[tb].l++; }
      else if (pb > pa) { teams[tb].w++; teams[ta].l++; }
    });
    return Object.keys(teams).sort(function (a, b) {
      return teams[b].w - teams[a].w || teams[b].net - teams[a].net;
    }).map(function (t, i) {
      teams[t].rank = i + 1;
      return teams[t];
    });
  }

  function hitClass(query, names) {
    if (!query) return "";
    var q = query.toLowerCase();
    var blob = (names || []).join(" ").toLowerCase();
    return blob.indexOf(q) >= 0 ? " bw-hit" : "";
  }

  function standingsTable(rows, query, groupLabel) {
    var html = '<div class="scroll"><table class="grp"><thead><tr>' +
      '<th>排名</th><th class="name">组合</th><th>胜-负</th><th>净胜分</th><th>出线</th></tr></thead><tbody>';
    rows.forEach(function (T) {
      var names = T.pl || [];
      html += '<tr class="' + hitClass(query, names.concat([T.t, groupLabel])).trim() + '" data-players="' + esc(names.join("|")) + '">' +
        "<td>" + rankBadge(T.rank) + " " + T.rank + "</td>" +
        '<td class="name">' + esc(names.join(" + ") || T.t) +
        (T.rank <= 4 && names.length ? ' <span class="bw-qual-tag">晋级八强</span>' : "") + "</td>" +
        "<td>" + T.w + "-" + T.l + "</td>" +
        "<td>" + f1(T.net) + "</td>" +
        "<td>" + (T.rank <= 4 && names.length ? "晋级八强" : "—") + "</td></tr>";
    });
    html += "</tbody></table></div>";
    return html;
  }

  function koBox(m, label, query) {
    if (!m) return "";
    var aw = m.pa > m.pb;
    var names = (m.a || []).concat(m.b || []);
    return '<div class="bm' + hitClass(query, names) + '"><div class="lab">' + esc(label) + "</div>" +
      '<div class="side ' + (aw ? "w" : "") + '"><span><span class="seed">' + esc(m.team_a) + "</span>" + esc((m.a || []).join(" + ")) + '</span><span class="sc">' + m.pa + "</span></div>" +
      '<div class="side ' + (!aw ? "w" : "") + '"><span><span class="seed">' + esc(m.team_b) + "</span>" + esc((m.b || []).join(" + ")) + '</span><span class="sc">' + m.pb + "</span></div></div>";
  }

  function medalCards(F, P3) {
    if (!F || !P3) return "";
    var champ = F.pa > F.pb ? F.a : F.b;
    var runner = F.pa > F.pb ? F.b : F.a;
    var third = P3.pa > P3.pb ? P3.a : P3.b;
    var fourth = P3.pa > P3.pb ? P3.b : P3.a;
    function card(cls, kicker, pair) {
      return '<article class="bw-medal ' + cls + '"><div class="kicker">' + kicker + '</div><div class="who">' + esc((pair || []).join(" + ")) + "</div></article>";
    }
    return '<div class="bw-medal-grid">' +
      card("gold", "🥇 冠军", champ) +
      card("silver", "🥈 亚军", runner) +
      card("bronze", "🥉 季军", third) +
      card("teal", fourthMedalKicker(), fourth) +
      "</div>";
  }

  function recap1219(DATA, query, group) {
    var ms = DATA.matches.filter(function (m) { return m.event_date === "2026-12-19"; });
    var standA = groupStandings(ms, "循环A组");
    var standB = groupStandings(ms, "循环B组");
    var K = function (id) { return ms.find(function (m) { return m.match_id === id; }); };
    var html = '<div class="panel" id="event-2026-12-19"><h2>2026-12-19 · 组内对抗赛</h2>' +
      '<p class="note">A/B 组各 11 队循环赛，按胜场再按净胜分排出 1–11 名。前 4 名晋级八强。</p></div>';
    html += '<div class="bw-group-toggle" id="groupToggle">' +
      '<button type="button" data-g="A"' + (group !== "B" ? ' class="on"' : "") + ">A 组</button>" +
      '<button type="button" data-g="B"' + (group === "B" ? ' class="on"' : "") + ">B 组</button></div>";
    html += '<div class="panel bw-stand-panel' + (group === "B" ? " is-off" : "") + '" id="standA"><h3>A 组积分榜（11 队）</h3>' + standingsTable(standA, query, "A") + "</div>";
    html += '<div class="panel bw-stand-panel' + (group === "B" ? "" : " is-off") + '" id="standB"><h3>B 组积分榜（11 队）</h3>' + standingsTable(standB, query, "B") + "</div>";

    html += '<div class="bw-ko-stage"><h3>阶段 1 · 八进四</h3><div class="bw-ko-halves">' +
      "<div><h4>上半区（QF1 / QF2）</h4>" + koBox(K("QF1"), "QF1", query) + koBox(K("QF2"), "QF2", query) + "</div>" +
      "<div><h4>下半区（QF3 / QF4）</h4>" + koBox(K("QF3"), "QF3", query) + koBox(K("QF4"), "QF4", query) + "</div>" +
      "</div></div>";
    html += '<div class="bw-ko-stage"><h3>阶段 2 · 半决赛（四进二）</h3><div class="bw-ko-halves">' +
      "<div><h4>上半区（SF1）</h4>" + koBox(K("SF1"), "SF1", query) + "</div>" +
      "<div><h4>下半区（SF2）</h4>" + koBox(K("SF2"), "SF2", query) + "</div>" +
      "</div></div>";
    html += '<div class="bw-ko-stage"><h3>阶段 3 · 冠亚军决赛 &amp; 季军/殿军决赛</h3>' +
      koBox(K("F"), "冠亚军决赛", query) + koBox(K("3P"), "季军/殿军决赛", query) + "</div>";
    html += '<div class="bw-ko-stage"><h3>阶段 4 · 最终结果</h3>' + medalCards(K("F"), K("3P")) + "</div>";

    var q = (query || "").trim().toLowerCase();
    if (q) {
      var mine = ms.filter(function (m) {
        return (m.a || []).concat(m.b || []).join(" ").toLowerCase().indexOf(q) >= 0;
      });
      html += '<div class="panel"><h3>「' + esc(query) + '」相关场次</h3><div class="scroll"><table><thead><tr><th>阶段</th><th class="name">对阵</th><th>比分</th></tr></thead><tbody>';
      html += mine.map(function (m) {
        return '<tr class="bw-hit"><td>' + esc(m.stage) + '</td><td class="name">' + esc((m.a || []).join(" + ")) + " vs " + esc((m.b || []).join(" + ")) + "</td><td>" + m.pa + " : " + m.pb + "</td></tr>";
      }).join("") || '<tr><td colspan="3">没有匹配场次</td></tr>';
      html += "</tbody></table></div></div>";
    }
    html += galleryHtml("2026-12-19");
    return html;
  }

  function recap1212(DATA, query) {
    var ms = DATA.matches.filter(function (m) { return m.event_date === "2026-12-12"; });
    var stand = team1212Standings(ms);
    var html = '<div class="panel" id="event-2026-12-12"><h2>2026-12-12 · 无与伦比</h2>' +
      '<p class="note">10 支队伍循环赛。排名按胜场、净胜分排列。本场没有八强淘汰赛。</p></div>';
    html += '<div class="panel"><h3>队伍积分榜</h3><div class="scroll"><table><thead><tr><th>排名</th><th>队伍</th><th>胜-负</th><th>净胜分</th></tr></thead><tbody>';
    stand.forEach(function (T) {
      html += "<tr><td>" + rankBadge(T.rank) + " " + T.rank + "</td><td>" + esc(T.t) + "</td><td>" + T.w + "-" + T.l + "</td><td>" + f1(T.net) + "</td></tr>";
    });
    html += "</tbody></table></div></div>";
    var by = {};
    ms.forEach(function (m) { (by[m.match_id] = by[m.match_id] || []).push(m); });
    html += '<div class="panel"><h3>全部场次</h3><div class="scroll"><table><thead><tr><th>场次</th><th class="name">对阵</th><th>比分</th></tr></thead><tbody>';
    Object.keys(by).forEach(function (mid) {
      var arr = by[mid];
      var pa = 0, pb = 0, names = [];
      arr.forEach(function (m) {
        pa += Number(m.pa) || 0; pb += Number(m.pb) || 0;
        names = names.concat(m.a || [], m.b || []);
      });
      html += '<tr class="' + hitClass(query, names).trim() + '"><td>' + esc(mid) + '</td><td class="name">' +
        esc(arr[0].team_a) + " vs " + esc(arr[0].team_b) + "</td><td>" + pa + " : " + pb + "</td></tr>";
    });
    html += "</tbody></table></div></div>";
    html += galleryHtml("2026-12-12");
    return html;
  }

  function mount(el, DATA, state) {
    state = state || {};
    var date = state.date || "2026-12-19";
    var query = state.query || "";
    var group = state.group || "A";
    var html = '<div class="bw-recap-switch" id="recapSwitch">' +
      '<button type="button" data-d="2026-12-19"' + (date === "2026-12-19" ? ' class="on"' : "") + ">2026-12-19 组内对抗赛</button>" +
      '<button type="button" data-d="2026-12-12"' + (date === "2026-12-12" ? ' class="on"' : "") + ">2026-12-12 无与伦比</button>" +
      "</div>";
    html += '<div class="ab-search"><label for="recapSearch">在赛事回顾中搜索选手</label>' +
      '<input id="recapSearch" type="search" placeholder="输入姓名，例如 赵留阳" value="' + esc(query) + '" autocomplete="off"></div>';
    html += date === "2026-12-12" ? recap1212(DATA, query) : recap1219(DATA, query, group);
    el.innerHTML = html;
    bindGallery(el);
    if (query) {
      var hit = el.querySelector("tr.bw-hit, .bw-hit");
      if (hit) hit.scrollIntoView({ block: "center" });
    }
    return { date: date, query: query, group: group };
  }

  global.BWRecap = {
    mount: mount,
    galleryHtml: galleryHtml,
    bindGallery: bindGallery,
    groupStandings: groupStandings,
    rankBadge: rankBadge,
    fourthMedalSvg: fourthMedalSvg,
    fourthMedalKicker: fourthMedalKicker
  };
})(window);
