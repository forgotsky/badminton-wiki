/* Zero-backend Player View / Admin View + 4-menu chrome + 我是谁 binding */
(function (global) {
  "use strict";

  var ROLE_KEY = "bw-admin-role";
  var WHO_KEY = "bw-whoami";
  var ADMIN_HASH = "0d7cf35645cb32b2c862789dd2e999ffadcb1d510136dfb99e3641571e79f3fa";
  var ROSTER_KEY = "yyjf_shared_roster_csv";
  var ALBUM_KEY = "yyjf_match_albums_v1";
  var RATINGS = null;
  var RATINGS_PROMISE = null;
  var SCROLL_LOCKS = 0;
  var SCROLL_Y = 0;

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

  function assetBase() {
    if (global.BW_ASSET_BASE) return global.BW_ASSET_BASE;
    var id = pageId();
    if (id !== "other") return "../";
    var tag = qs('script[src*="badminton-role.js"]');
    if (tag) {
      var src = tag.getAttribute("src") || "";
      return src.replace(/shared\/badminton-role\.js.*$/, "");
    }
    return "./";
  }

  function hubHref(tab) {
    var base = assetBase();
    var hub = pageId() === "hub" ? "./" : base + "hub/";
    return hub + (tab ? "#tab=" + tab : "");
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
    return assetBase() + "badminton-data/ratings.json";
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

  function lockScroll() {
    if (SCROLL_LOCKS === 0) {
      SCROLL_Y = window.scrollY || window.pageYOffset || 0;
      document.body.classList.add("bw-modal-open");
      document.body.style.top = "-" + SCROLL_Y + "px";
      document.body.style.position = "fixed";
      document.body.style.width = "100%";
    }
    SCROLL_LOCKS++;
  }

  function unlockScroll() {
    SCROLL_LOCKS = Math.max(0, SCROLL_LOCKS - 1);
    if (SCROLL_LOCKS === 0) {
      document.body.classList.remove("bw-modal-open");
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.width = "";
      window.scrollTo(0, SCROLL_Y);
    }
  }

  function openModal(el) {
    if (!el) return;
    if (!el.classList.contains("on")) lockScroll();
    el.classList.add("on");
  }

  function closeModal(el) {
    if (!el) return;
    if (el.classList.contains("on")) unlockScroll();
    el.classList.remove("on");
  }

  function closeAllModals() {
    qsa(".bw-modal.on, .modal.on, .bw-lightbox.on").forEach(closeModal);
  }

  function currentTab() {
    var params = new URLSearchParams(location.search);
    var qTab = (params.get("tab") || "").trim();
    var hash = decodeURIComponent((location.hash || "").replace(/^#/, ""));
    var m = hash.match(/(?:^|&)tab=([a-z]+)/);
    var tab = (m && m[1]) || qTab;
    if (!tab) {
      if (hash === "novice") tab = "novice";
      else if (hash === "adminHub" || hash === "roster" || hash === "tools") tab = "admin";
      else if (hash === "records" || hash === "event-history") tab = "archive";
    }
    if (tab === "admin" && !isAdmin()) tab = "archive";
    if (["archive", "modes", "novice", "admin"].indexOf(tab) < 0) tab = "archive";
    return tab;
  }

  function menuItems() {
    var items = [
      { id: "archive", label: "历史档案" },
      { id: "modes", label: "玩法" },
      { id: "novice", label: "新手资料" }
    ];
    if (isAdmin()) items.push({ id: "admin", label: "管理员" });
    return items;
  }

  function activeMenuId() {
    var page = pageId();
    if (page === "hub") return currentTab();
    if (page === "cards" || page === "ab") return "archive";
    if (page === "pland" || page === "nanbei") return "modes";
    var hash = (location.hash || "");
    if (hash.indexOf("novice") >= 0) return "novice";
    return "novice";
  }

  function menuHref(id) {
    if (pageId() === "hub") return "#tab=" + id;
    return hubHref(id);
  }

  function mountNav() {
    var bar = qs(".bw-topbar");
    if (!bar) {
      bar = document.createElement("header");
      bar.className = "bw-topbar";
    }
    bar.innerHTML = '<a class="bw-brand" href="' + hubHref("archive") + '">羽翼渐丰羽毛球俱乐部</a>' +
      '<span class="bw-topbar-sub">' + (isAdmin() ? "管理员视图" : "球友视图") + "</span>";

    var tabs = qs(".bw-seg-tabs");
    if (!tabs) {
      tabs = document.createElement("nav");
      tabs.className = "bw-seg-tabs";
      tabs.setAttribute("aria-label", "主菜单");
    }
    var tabbar = qs(".bw-tabbar");
    if (!tabbar) {
      tabbar = document.createElement("nav");
      tabbar.className = "bw-tabbar";
      tabbar.setAttribute("aria-label", "底部菜单");
    }

    var active = activeMenuId();
    var html = "";
    menuItems().forEach(function (it) {
      var on = it.id === active;
      html += '<a href="' + menuHref(it.id) + '" data-tab="' + it.id + '"' +
        (on ? ' class="on" aria-current="page"' : "") + ">" + it.label + "</a>";
    });
    tabs.innerHTML = html;
    tabbar.innerHTML = html;

    var old = qs(".bw-algo-nav") || qs(".bw-topnav");
    if (old && old !== bar) old.replaceWith(bar);
    else if (!bar.parentNode) document.body.insertBefore(bar, document.body.firstChild);
    if (!tabs.parentNode) bar.parentNode.insertBefore(tabs, bar.nextSibling);
    if (!tabbar.parentNode) document.body.appendChild(tabbar);
    document.body.classList.add("bw-has-tabbar");

    function onTabClick(e) {
      var a = e.target.closest("[data-tab]");
      if (!a) return;
      if (pageId() !== "hub") return;
      e.preventDefault();
      var tab = a.getAttribute("data-tab");
      if (history.pushState) history.pushState(null, "", "#tab=" + tab);
      else location.hash = "tab=" + tab;
      applyHubTab();
      mountNav();
    }
    tabs.onclick = onTabClick;
    tabbar.onclick = onTabClick;
  }

  function applyHubTab() {
    if (pageId() !== "hub") return;
    var tab = currentTab();
    qsa(".bw-part").forEach(function (el) {
      el.classList.toggle("on", el.getAttribute("data-part") === tab);
    });
    window.scrollTo(0, 0);
  }

  function mountChrome() {
    if (!$("bwAdminPill")) {
      var pill = document.createElement("div");
      pill.id = "bwAdminPill";
      pill.className = "bw-admin-pill";
      pill.innerHTML = '<span>管理员模式</span><button type="button" id="bwExitAdmin">切回球友视图</button>';
      var tabs = qs(".bw-seg-tabs") || qs(".bw-topbar");
      if (tabs && tabs.nextSibling) tabs.parentNode.insertBefore(pill, tabs.nextSibling);
      else document.body.insertBefore(pill, document.body.firstChild);
      $("bwExitAdmin").onclick = function () { setAdmin(false); };
    }
    if (!$("bwAdminModal")) {
      var modal = document.createElement("div");
      modal.id = "bwAdminModal";
      modal.className = "bw-modal";
      modal.innerHTML = '<div class="box" role="dialog" aria-modal="true" aria-labelledby="bwAdminTitle">' +
        '<button type="button" class="bw-modal-close" id="bwAdminClose" aria-label="关闭">✕</button>' +
        '<h2 id="bwAdminTitle">管理员入口</h2>' +
        "<p>输入管理员口令后，可使用名单上传、相册与数据维护。口令只在本机校验。</p>" +
        '<input type="password" id="bwAdminPass" autocomplete="current-password" placeholder="管理员口令">' +
        '<p class="err" id="bwAdminErr"></p>' +
        '<div class="row"><button type="button" class="bw-btn" id="bwAdminCancel">取消</button>' +
        '<button type="button" class="bw-btn pri" id="bwAdminOk">进入管理员视图</button></div></div>';
      document.body.appendChild(modal);
      $("bwAdminCancel").onclick = closeAdminModal;
      $("bwAdminClose").onclick = closeAdminModal;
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
    if (!$("bwLightbox")) {
      var lb = document.createElement("div");
      lb.id = "bwLightbox";
      lb.className = "bw-lightbox";
      lb.innerHTML = '<div class="box" role="dialog" aria-modal="true">' +
        '<button type="button" class="close" id="bwLightboxClose" aria-label="关闭">✕</button>' +
        '<div id="bwLightboxBody"></div></div>';
      document.body.appendChild(lb);
      $("bwLightboxClose").onclick = closeLightbox;
      lb.addEventListener("click", function (e) { if (e.target === lb) closeLightbox(); });
    }
  }

  function openLightbox(html) {
    $("bwLightboxBody").innerHTML = html;
    openModal($("bwLightbox"));
  }
  function closeLightbox() { closeModal($("bwLightbox")); }

  function openAdminModal() {
    openModal($("bwAdminModal"));
    $("bwAdminErr").textContent = "";
    $("bwAdminPass").value = "";
    setTimeout(function () { $("bwAdminPass").focus(); }, 30);
  }
  function closeAdminModal() { closeModal($("bwAdminModal")); }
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
    mountNav();
    applyHubTab();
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

  function bestPartner(p) {
    var hist = p.history || {};
    var latest = hist[p.latest_event] || hist["2026-12-19"] || hist["2026-12-12"];
    if (latest && latest.partners && latest.partners.length) return latest.partners.join("、");
    return "—";
  }

  function pinCardHtml(p, opts) {
    opts = opts || {};
    var total = (RATINGS && RATINGS.players && RATINGS.players.length) || 81;
    var jump = opts.jumpHref || ("../player-cards/?q=" + encodeURIComponent(p.name));
    var delta = (p.delta_r === null || p.delta_r === undefined || p.delta_r === "")
      ? "—"
      : fmtR(p.delta_r);
    return '<div class="bw-gold-card">' +
      '<div class="bw-pin-kicker">我的黑金战绩卡</div>' +
      '<div class="bw-pin-rank">#' + p.rank_latest + " / " + total + "</div>" +
      '<div class="nm" style="font-size:22px;font-weight:800">' + p.name + "</div>" +
      '<div class="bw-pin-metrics">' +
      '<div><span>实力分 r</span><b>' + fmtR(p.r_latest) + "</b></div>" +
      '<div><span>涨跌 Δr</span><b>' + delta + "</b></div>" +
      '<div><span>场地</span><b>' + (p.court || "—") + "</b></div>" +
      "</div>" +
      '<div class="meta">最佳搭档：' + bestPartner(p) + (p.gender ? " · " + p.gender : "") + "</div>" +
      '<div class="bw-who-row" style="margin-top:10px">' +
      '<a class="bw-go" href="' + jump + '">查看完整战绩</a>' +
      '<button type="button" class="bw-btn" data-who-detail>打开详情</button>' +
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
            : (assetBase() + "player-cards/?who=" + encodeURIComponent(p.name));
          mount.innerHTML = pinCardHtml(p, { jumpHref: jump });
          var sw = mount.querySelector("[data-who-switch]");
          if (sw) sw.onclick = function () { setWhoami(""); };
          var detail = mount.querySelector("[data-who-detail]");
          if (detail) detail.onclick = function () {
            if (typeof global.openPlayer === "function") global.openPlayer(p.name);
            else location.href = jump;
          };
          var go = mount.querySelector("a.bw-go");
          if (go && page === "cards") {
            go.addEventListener("click", function (e) {
              e.preventDefault();
              if (typeof global.openPlayer === "function") global.openPlayer(p.name);
              else location.search = "?who=" + encodeURIComponent(p.name);
            });
          }
        } else {
          mount.innerHTML = "<div class='bw-gold-card'><h3>我的黑金战绩卡</h3><p class='bw-lead' style='margin:0 0 8px'>先选出你自己，立刻看到当前排名、实力分 r、涨跌 Δr、场地和最佳搭档。</p>" + pickerHtml(mount.id || "bwWho") + "</div>";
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
    var url = location.origin + location.pathname.replace(/\/hub\/?$/, "/hub/").replace(/index\.html$/, "");
    if (pageId() !== "hub") url = location.origin + location.pathname.replace(/\/[^/]*\/?$/, "/hub/");
    if (url.slice(-1) !== "/") url += "/";
    url += "#tab=novice";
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
    var name = params.get("who") || "";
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

  function getSharedRoster() {
    try { return localStorage.getItem(ROSTER_KEY) || ""; } catch (e) { return ""; }
  }
  function setSharedRoster(text) {
    try { localStorage.setItem(ROSTER_KEY, text || ""); } catch (e) {}
    document.dispatchEvent(new CustomEvent("yyjf-roster-change"));
  }

  function autoloadSharedRoster() {
    var ta = $("rosterText");
    if (!ta) return;
    var shared = getSharedRoster();
    if (!shared) return;
    if ((ta.value || "").trim()) return;
    ta.value = shared;
    var msg = $("rosterMsg");
    if (msg) {
      msg.textContent = "已自动载入管理员共享报名名单，可直接解析或重算。本页仍可单独上传覆盖。";
      msg.className = "msg ok";
    }
  }

  function readAlbums() {
    try { return JSON.parse(localStorage.getItem(ALBUM_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function writeAlbums(data) {
    localStorage.setItem(ALBUM_KEY, JSON.stringify(data || {}));
    document.dispatchEvent(new CustomEvent("yyjf-albums-change"));
  }

  function compressImage(file, maxW, quality) {
    maxW = maxW || 1200;
    quality = quality == null ? 0.78 : quality;
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        var scale = Math.min(1, maxW / img.width);
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        var ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("无法读取图片"));
      };
      img.src = url;
    });
  }

  function boot() {
    mountNav();
    mountChrome();
    wrapAdminDrawers();
    applyRole();
    applyHubTab();
    autoloadSharedRoster();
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
    window.addEventListener("hashchange", function () {
      applyRole();
    });
    window.addEventListener("popstate", function () {
      applyRole();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeAllModals();
    });
    document.addEventListener("nav", function () {
      setTimeout(function () {
        mountNav();
        mountChrome();
        applyRole();
      }, 20);
    });
    document.addEventListener("bw-role-change", function () {
      applyHubTab();
      mountNav();
    });
  }

  global.BWRole = {
    isAdmin: isAdmin,
    setAdmin: setAdmin,
    whoami: whoami,
    setWhoami: setWhoami,
    loadRatings: loadRatings,
    toast: toast,
    openModal: openModal,
    closeModal: closeModal,
    openLightbox: openLightbox,
    closeLightbox: closeLightbox,
    getSharedRoster: getSharedRoster,
    setSharedRoster: setSharedRoster,
    autoloadSharedRoster: autoloadSharedRoster,
    readAlbums: readAlbums,
    writeAlbums: writeAlbums,
    compressImage: compressImage,
    currentTab: currentTab,
    assetBase: assetBase
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(window);
