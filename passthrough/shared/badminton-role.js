/* Zero-backend Player View / Admin View + 我是谁 binding */
(function (global) {
  "use strict";

  var ROLE_KEY = "bw-admin-role";
  var WHO_KEY = "bw-whoami";
  var ADMIN_HASH = "0d7cf35645cb32b2c862789dd2e999ffadcb1d510136dfb99e3641571e79f3fa";
  var RATINGS = null;
  var RATINGS_PROMISE = null;

  function $(id) { return document.getElementById(id); }
  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function pageId() {
    var p = (location.pathname || "").replace(/\\/g, "/");
    if (/\/hub\/?$/.test(p) || /\/hub\/index\.html$/.test(p)) return "hub";
    if (/player-cards/.test(p)) return "cards";
    if (/planD-demo/.test(p)) return "pland";
    if (/nanbeidazhan/.test(p)) return "nanbei";
    if (/ab-tournament/.test(p)) return "ab";
    return "other";
  }

  function basePrefix() {
    var id = pageId();
    return id === "hub" ? ".." : "..";
  }

  function isAdmin() {
    try { return localStorage.getItem(ROLE_KEY) === "admin"; } catch (e) { return false; }
  }

  function setAdmin(on) {
    try {
      if (on) localStorage.setItem(ROLE_KEY, "admin");
      else localStorage.removeItem(ROLE_KEY);
    } catch (e) {}
    applyRole();
    document.dispatchEvent(new CustomEvent("bw-role-change", { detail: { admin: !!on } }));
  }

  function whoami() {
    try { return localStorage.getItem(WHO_KEY) || ""; } catch (e) { return ""; }
  }

  function setWhoami(name) {
    try {
      if (name) localStorage.setItem(WHO_KEY, name);
      else localStorage.removeItem(WHO_KEY);
    } catch (e) {}
    document.dispatchEvent(new CustomEvent("bw-whoami-change", { detail: { name: name || "" } }));
    renderWhoami();
  }

  function sha256Hex(text) {
    var enc = new TextEncoder().encode(text);
    return crypto.subtle.digest("SHA-256", enc).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ("0" + b.toString(16)).slice(-2);
      }).join("");
    });
  }

  function ratingsUrl() {
    return "../badminton-data/ratings.json";
  }

  function loadRatings() {
    if (RATINGS) return Promise.resolve(RATINGS);
    if (RATINGS_PROMISE) return RATINGS_PROMISE;
    RATINGS_PROMISE = fetch(ratingsUrl()).then(function (r) {
      if (!r.ok) throw new Error("ratings.json HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      RATINGS = j;
      return j;
    }).catch(function () {
      RATINGS_PROMISE = null;
      return { players: [] };
    });
    return RATINGS_PROMISE;
  }

  function findPlayer(name) {
    if (!RATINGS || !name) return null;
    for (var i = 0; i < RATINGS.players.length; i++) {
      if (RATINGS.players[i].name === name) return RATINGS.players[i];
    }
    return null;
  }

  function fmtR(v) {
    if (v === null || v === undefined || v === "") return "—";
    var n = Number(v);
    return (n > 0 ? "+" : "") + n.toFixed(1);
  }

  function toast(msg) {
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

  function navItems() {
    var prefix = "../";
    var hub = pageId() === "hub";
    return [
      { id: "hub", href: hub ? "./" : prefix + "hub/", label: "首页" },
      { id: "cards", href: prefix + "player-cards/", label: "选手能力卡片" },
      { id: "pland", href: prefix + "planD-demo/", label: "无与伦比", adminOnly: true },
      { id: "nanbei", href: prefix + "nanbeidazhan/", label: "南北大战", adminOnly: true },
      { id: "ab", href: prefix + "ab-tournament/", label: "组内对抗赛" },
      { id: "wiki", href: prefix, label: "新手与百科" }
    ];
  }

  function mountNav() {
    var current = pageId();
    var nav = document.createElement("nav");
    nav.className = "bw-topnav";
    nav.setAttribute("aria-label", "羽翼渐丰站点导航");
    var html = '<span class="bw-brand">羽翼渐丰</span>';
    navItems().forEach(function (it) {
      if (it.adminOnly && !isAdmin()) return;
      var cur = it.id === current;
      html += '<a href="' + it.href + '"' + (cur ? ' aria-current="page"' : "") + (it.adminOnly ? ' class="bw-admin-nav"' : "") + ">" + it.label + "</a>";
    });
    nav.innerHTML = html;
    var old = qs(".bw-algo-nav") || qs(".bw-topnav");
    if (old) old.replaceWith(nav);
    else document.body.insertBefore(nav, document.body.firstChild);
  }

  function mountChrome() {
    if (!$("bwAdminPill")) {
      var pill = document.createElement("div");
      pill.id = "bwAdminPill";
      pill.className = "bw-admin-pill";
      pill.innerHTML = '<span>管理员模式</span><button type="button" id="bwExitAdmin">切回球友视图</button>';
      var nav = qs(".bw-topnav");
      if (nav && nav.nextSibling) nav.parentNode.insertBefore(pill, nav.nextSibling);
      else document.body.insertBefore(pill, document.body.firstChild);
      $("bwExitAdmin").onclick = function () { setAdmin(false); };
    }
    if (!$("bwAdminModal")) {
      var modal = document.createElement("div");
      modal.id = "bwAdminModal";
      modal.className = "bw-modal";
      modal.innerHTML = '<div class="box" role="dialog" aria-modal="true" aria-labelledby="bwAdminTitle">' +
        '<h2 id="bwAdminTitle">管理员入口</h2>' +
        "<p>输入管理员口令后，可使用名单上传、重算与数据导出。口令只在本机校验。</p>" +
        '<input type="password" id="bwAdminPass" autocomplete="current-password" placeholder="管理员口令">' +
        '<p class="err" id="bwAdminErr"></p>' +
        '<div class="row"><button type="button" class="bw-btn" id="bwAdminCancel">取消</button>' +
        '<button type="button" class="bw-btn pri" id="bwAdminOk">进入管理员视图</button></div></div>';
      document.body.appendChild(modal);
      $("bwAdminCancel").onclick = closeAdminModal;
      modal.addEventListener("click", function (e) { if (e.target === modal) closeAdminModal(); });
      $("bwAdminOk").onclick = tryUnlock;
      $("bwAdminPass").addEventListener("keydown", function (e) {
        if (e.key === "Enter") tryUnlock();
        if (e.key === "Escape") closeAdminModal();
      });
    }
    if (!$("bwFooter")) {
      var footer = document.createElement("footer");
      footer.id = "bwFooter";
      footer.className = "bw-footer";
      footer.innerHTML = '<button type="button" class="bw-linkish" id="bwAdminEntry">管理员入口</button> · 球友默认只读视图';
      document.body.appendChild(footer);
      $("bwAdminEntry").onclick = openAdminModal;
    }
  }

  function openAdminModal() {
    var modal = $("bwAdminModal");
    modal.classList.add("on");
    $("bwAdminErr").textContent = "";
    $("bwAdminPass").value = "";
    setTimeout(function () { $("bwAdminPass").focus(); }, 30);
  }
  function closeAdminModal() {
    $("bwAdminModal").classList.remove("on");
  }
  function tryUnlock() {
    var val = $("bwAdminPass").value || "";
    sha256Hex(val).then(function (hex) {
      if (hex === ADMIN_HASH) {
        setAdmin(true);
        closeAdminModal();
        toast("已进入管理员模式");
      } else {
        $("bwAdminErr").textContent = "口令不正确";
      }
    }).catch(function () {
      $("bwAdminErr").textContent = "当前浏览器无法校验口令";
    });
  }

  function wrapAdminDrawers() {
    var targets = [];
    var panel = $("rosterPanel");
    if (panel) targets.push(panel);
    qsa(".roster").forEach(function (el) {
      if (panel && panel.contains(el)) return;
      targets.push(el);
    });
    targets.forEach(function (target) {
      if (target.closest("details.bw-admin-drawer")) return;
      var details = document.createElement("details");
      details.className = "bw-admin-drawer bw-admin-only";
      details.id = "roster";
      var summary = document.createElement("summary");
      summary.textContent = "管理员工具：上传名单 / 重算 / 导出";
      target.parentNode.insertBefore(details, target);
      details.appendChild(summary);
      details.appendChild(target);
    });
  }

  function applyRole() {
    document.body.classList.toggle("bw-admin", isAdmin());
    document.body.classList.toggle("bw-player", !isAdmin());
    var entry = $("bwAdminEntry");
    if (entry) entry.style.display = isAdmin() ? "none" : "";
    if (qs(".bw-topnav")) mountNav();
  }

  function pickerHtml(idPrefix) {
    return '<div class="bw-who-row">' +
      '<div class="bw-suggest" style="flex:1;min-width:200px">' +
      '<input type="search" id="' + idPrefix + 'Q" placeholder="搜索 81 名选手，绑定我是谁…" autocomplete="off">' +
      '<div class="bw-suggest-list" id="' + idPrefix + 'List"></div></div>' +
      '<button type="button" class="bw-btn pri" id="' + idPrefix + 'Bind">绑定我是谁</button></div>';
  }

  function bindPicker(idPrefix, onPick) {
    var input = $(idPrefix + "Q");
    var list = $(idPrefix + "List");
    var bindBtn = $(idPrefix + "Bind");
    if (!input || !list) return;
    function renderList() {
      var q = (input.value || "").trim().toLowerCase();
      var players = (RATINGS && RATINGS.players) || [];
      var hits = players.filter(function (p) {
        return !q || String(p.name).toLowerCase().indexOf(q) >= 0;
      }).slice(0, 12);
      list.innerHTML = hits.map(function (p) {
        return '<button type="button" data-n="' + String(p.name).replace(/"/g, "&quot;") + '">' +
          p.name + " · #" + p.rank_latest + " · r " + fmtR(p.r_latest) + "</button>";
      }).join("") || '<button type="button" disabled>没有匹配的选手</button>';
      list.classList.add("on");
    }
    input.addEventListener("focus", renderList);
    input.addEventListener("input", renderList);
    list.addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-n]");
      if (!btn) return;
      input.value = btn.getAttribute("data-n");
      list.classList.remove("on");
      onPick(btn.getAttribute("data-n"));
    });
    if (bindBtn) bindBtn.onclick = function () {
      var name = (input.value || "").trim();
      if (!findPlayer(name)) {
        toast("请从名单中选择一位选手");
        renderList();
        return;
      }
      onPick(name);
    };
    document.addEventListener("click", function (e) {
      if (!e.target.closest(".bw-suggest")) list.classList.remove("on");
    });
  }

  function pinCardHtml(p, opts) {
    opts = opts || {};
    var total = (RATINGS && RATINGS.players && RATINGS.players.length) || 81;
    var jump = opts.jumpHref || ("../player-cards/?q=" + encodeURIComponent(p.name));
    var delta = (p.delta_r === null || p.delta_r === undefined || p.delta_r === "")
      ? "—"
      : fmtR(p.delta_r);
    return '<div class="bw-pin bw-pin-spotlight">' +
      '<div class="bw-pin-kicker">我的当前排名</div>' +
      '<div class="bw-pin-rank">#' + p.rank_latest + " / " + total + "</div>" +
      '<div class="nm">' + p.name + "</div>" +
      '<div class="bw-pin-metrics">' +
      '<div><span>实力分 r</span><b>' + fmtR(p.r_latest) + "</b></div>" +
      '<div><span>涨跌 Δr</span><b>' + delta + "</b></div>" +
      '<div><span>场地</span><b>' + (p.court || "—") + "</b></div>" +
      "</div>" +
      '<div class="meta">' + (p.gender || "") + (p.status ? " · " + p.status : "") + "</div>" +
      '<div class="bw-who-row">' +
      '<a class="bw-go" href="' + jump + '">查看完整个人战绩</a>' +
      '<button type="button" class="bw-btn" data-who-switch>切换/解绑</button>' +
      "</div></div>";
  }

  function renderWhoami() {
    var mounts = qsa("[data-bw-who]");
    if (!mounts.length) return;
    loadRatings().then(function () {
      mounts.forEach(function (mount) {
        var name = whoami();
        var p = findPlayer(name);
        var page = pageId();
        if (p) {
          var jump = page === "cards"
            ? ("?who=" + encodeURIComponent(p.name))
            : ("../player-cards/?who=" + encodeURIComponent(p.name));
          mount.innerHTML = pinCardHtml(p, { jumpHref: jump });
          var sw = mount.querySelector("[data-who-switch]");
          if (sw) sw.onclick = function () { setWhoami(""); };
          var go = mount.querySelector("a.bw-go");
          if (go && page === "cards") {
            go.addEventListener("click", function (e) {
              e.preventDefault();
              if (typeof global.openPlayer === "function") global.openPlayer(p.name);
              else location.search = "?who=" + encodeURIComponent(p.name);
            });
          }
        } else {
          mount.innerHTML = "<p class='bw-lead' style='margin:0 0 8px'>先选出你自己，立刻看到当前排名、实力分 r、涨跌 Δr 和场地分级。</p>" + pickerHtml(mount.id || "bwWho");
          bindPicker(mount.id || "bwWho", function (n) { setWhoami(n); toast("已绑定：" + n); });
        }
      });
      renderHubAdminStatus();
    });
  }

  function renderHubAdminStatus() {
    var box = $("bwAdminStatus");
    if (!box || !RATINGS) return;
    var unk = (RATINGS.players || []).filter(function (p) { return p.gender === "未知"; });
    box.innerHTML = "<h3 style='margin:0 0 6px'>管理员状态</h3>" +
      "<p style='margin:0;color:var(--bw-muted)'>仍有 <b>" + unk.length + "</b> 名选手性别为「未知」，分队时需要人工确认。</p>" +
      "<ul>" + unk.map(function (p) { return "<li>" + p.name + " · #" + p.rank_latest + "</li>"; }).join("") + "</ul>";
  }

  function copyNoviceLink() {
    var url = location.origin + location.pathname.replace(/index\.html$/, "") + "#novice";
    if (pageId() !== "hub") {
      url = location.origin + location.pathname.replace(/\/[^/]*\/?$/, "/hub/") + "#novice";
    }
    function ok() { toast("已复制新手资料链接"); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(ok).catch(function () { fallbackCopy(url); ok(); });
    } else {
      fallbackCopy(url); ok();
    }
  }
  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
  }

  function openWhoFromQuery() {
    if (pageId() !== "cards") return;
    var params = new URLSearchParams(location.search);
    var name = params.get("who") || whoami();
    if (!name) return;
    var tries = 0;
    (function wait() {
      if (typeof global.openPlayer === "function") {
        global.openPlayer(name);
        return;
      }
      if (++tries < 40) setTimeout(wait, 50);
    })();
  }

  function boot() {
    mountNav();
    mountChrome();
    wrapAdminDrawers();
    applyRole();
    if (location.hash === "#roster") {
      var drawer = document.getElementById("roster");
      if (drawer && isAdmin()) {
        drawer.open = true;
        drawer.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
    var copyBtn = $("bwCopyNovice");
    if (copyBtn) copyBtn.onclick = copyNoviceLink;
    loadRatings().then(function () {
      renderWhoami();
      renderHubAdminStatus();
    });
    openWhoFromQuery();
  }

  global.BWRole = {
    isAdmin: isAdmin,
    setAdmin: setAdmin,
    whoami: whoami,
    setWhoami: setWhoami,
    loadRatings: loadRatings,
    toast: toast
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(window);
