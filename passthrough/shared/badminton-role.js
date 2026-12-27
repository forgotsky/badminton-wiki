/* Zero-backend Player View / Admin View + 4-menu chrome + 我是谁 binding */
(function (global) {
  "use strict";

  var ROLE_KEY = "bw-admin-role";
  var PASS_KEY = "bw-admin-passcode";
  var WHO_KEY = "bw-whoami";
  var ADMIN_HASH = "0d7cf35645cb32b2c862789dd2e999ffadcb1d510136dfb99e3641571e79f3fa";
  var ROSTER_KEY = "yyjf_shared_roster_csv";
  var ALBUM_KEY = "yyjf_match_albums_v1";
  var GALLERY_KEY = "yyjf_photo_gallery_pro_v1";
  var GENDER_KEY = "yyjf_gender_overrides_v1";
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
    if (/photo-gallery/.test(p)) return "gallery";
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

  function getAdminPasscode() {
    try {
      var fromLocal = localStorage.getItem(PASS_KEY);
      if (fromLocal) return fromLocal;
    } catch (e) {}
    try { return sessionStorage.getItem(PASS_KEY) || ""; } catch (e2) { return ""; }
  }

  function setAdminPasscode(pass) {
    var val = pass ? String(pass) : "";
    try {
      if (val) localStorage.setItem(PASS_KEY, val);
      else localStorage.removeItem(PASS_KEY);
      try { sessionStorage.removeItem(PASS_KEY); } catch (eSession) {}
      return;
    } catch (e) {}
    try {
      if (val) sessionStorage.setItem(PASS_KEY, val);
      else sessionStorage.removeItem(PASS_KEY);
    } catch (e2) {}
  }

  function clearAdminPasscode() {
    try { localStorage.removeItem(PASS_KEY); } catch (e) {}
    try { sessionStorage.removeItem(PASS_KEY); } catch (e2) {}
  }

  function verifyAdminPasscode(pass) {
    return sha256Hex(String(pass || "")).then(function (hex) {
      return hex === ADMIN_HASH;
    });
  }

  function setAdmin(on) {
    try {
      if (on) localStorage.setItem(ROLE_KEY, "admin");
      else {
        localStorage.removeItem(ROLE_KEY);
        clearAdminPasscode();
      }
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
      applyGenderOverrides(j);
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
    return (n > 0 ? "+" : "") + n.toFixed(2);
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
      { id: "archive", label: "赛事战绩" },
      { id: "modes", label: "玩法" },
      { id: "novice", label: "新手资料" }
    ];
    if (isAdmin()) items.push({ id: "admin", label: "管理员" });
    return items;
  }

  function activeMenuId() {
    var page = pageId();
    if (page === "hub") return currentTab();
    if (page === "cards" || page === "ab" || page === "gallery") return "archive";
    if (page === "pland" || page === "nanbei") return "modes";
    var hash = (location.hash || "");
    if (hash.indexOf("novice") >= 0) return "novice";
    return "novice";
  }

  function menuHref(id) {
    if (pageId() === "hub") return "#tab=" + id;
    return hubHref(id);
  }

  function svgIcon(inner, filled) {
    if (filled) {
      return '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">' +
        inner + "</svg>";
    }
    return '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      inner + "</svg>";
  }

  function tabIconPair(id) {
    var off = "";
    var on = "";
    if (id === "archive") {
      off = svgIcon(
        '<path d="M8 4h8v4.2a4 4 0 0 1-8 0V4z"/>' +
        '<path d="M8 5.6H6.1A2.1 2.1 0 0 0 8.2 9"/>' +
        '<path d="M16 5.6h1.9A2.1 2.1 0 0 1 15.8 9"/>' +
        '<path d="M12 12.2v3.2"/>' +
        '<path d="M9.2 20h5.6"/>' +
        '<path d="M10.2 15.4h3.6V18a1 1 0 0 1-1 1h-1.6a1 1 0 0 1-1-1v-2.6z"/>',
        false
      );
      on = svgIcon(
        '<path fill="currentColor" d="M7.1 3.1h9.8v5.2a4.9 4.9 0 0 1-3.9 4.8v2.15h2.15c.5 0 .9.4.9.9V18H7.95v-1.85c0-.5.4-.9.9-.9H11v-2.15A4.9 4.9 0 0 1 7.1 8.3V3.1z"/>' +
        '<path fill="currentColor" d="M4.4 5.15h2.5v2.55A3.55 3.55 0 0 1 4.4 5.15zm15.2 0a3.55 3.55 0 0 1-2.5 2.55V5.15h2.5z"/>' +
        '<path fill="currentColor" d="M8.2 19.15h7.6V21.1H8.2z"/>',
        true
      );
    } else if (id === "modes") {
      off = svgIcon(
        '<path d="M4.3 4.1C6.5 2.7 9.1 2 12 2s5.5.7 7.7 2.1L16.3 13.5H7.7L4.3 4.1z"/>' +
        '<path d="M8.35 13.9h7.3c0 2.85-1.65 5.15-3.65 5.15s-3.65-2.3-3.65-5.15z"/>' +
        '<path d="M12 2.3v11"/>' +
        '<path d="M8.15 4.55 9.55 13.4"/>' +
        '<path d="M15.85 4.55 14.45 13.4"/>',
        false
      );
      on = svgIcon(
        '<path fill="currentColor" fill-rule="evenodd" d="M3.95 3.7C6.3 2.2 9.05 1.45 12 1.45s5.7.75 8.05 2.25c.32.2.45.6.34.95L16.7 13.7H7.3L3.61 4.65c-.11-.35.02-.75.34-.95zM11.25 3.05h1.5v9.7h-1.5V3.05zM8.05 4.15l1.35.42-1.2 8.55-1.4-.28 1.25-8.69zm7.9 0-1.35.42 1.2 8.55 1.4-.28-1.25-8.69z"/>' +
        '<path fill="currentColor" d="M8.2 14.35h7.6c.28 0 .5.24.47.52-.2 2.85-1.95 5.05-4.27 5.05s-4.07-2.2-4.27-5.05a.5.5 0 0 1 .47-.52z"/>',
        true
      );
    } else if (id === "novice") {
      off = svgIcon(
        '<path d="M12 6.4C10.3 5.2 8.1 4.7 5.2 5.2v12.1c2.9-.5 5.1 0 6.8 1.2 1.7-1.2 3.9-1.7 6.8-1.2V5.2c-2.9-.5-5.1 0-6.8 1.2z"/>' +
        '<path d="M12 6.4v12.1"/>',
        false
      );
      on = svgIcon(
        '<path fill="currentColor" d="M11.15 6.55C9.5 5.45 7.45 5 4.7 5.45A.9.9 0 0 0 4 6.33v11.2c0 .55.5.97 1.04.88 2.4-.4 4.3.02 5.86 1.05V6.55z"/>' +
        '<path fill="currentColor" d="M12.85 6.55c1.65-1.1 3.7-1.55 6.45-1.1A.9.9 0 0 1 20 6.33v11.2c0 .55-.5.97-1.04.88-2.4-.4-4.3.02-5.86 1.05V6.55z"/>',
        true
      );
    } else {
      off = svgIcon(
        '<path d="M12 3.3 18.6 5.7v5.3c0 4.2-2.7 7.2-6.6 8.6-3.9-1.4-6.6-4.4-6.6-8.6V5.7L12 3.3z"/>' +
        '<path d="M9.1 12.1 11.1 14.1 15.2 10"/>',
        false
      );
      on = svgIcon(
        '<path fill="currentColor" fill-rule="evenodd" d="M12 2.6 19.4 5.3v5.7c0 4.7-3 8.1-7.4 9.6-4.4-1.5-7.4-4.9-7.4-9.6V5.3L12 2.6zm-2.55 9.55 1.7 1.7 4.05-4.05 1.2 1.2-5.25 5.25-2.9-2.9 1.2-1.2z"/>',
        true
      );
    }
    return { off: off, on: on };
  }

  function tabbarItemHtml(it, on) {
    var ic = tabIconPair(it.id);
    return '<a href="' + menuHref(it.id) + '" data-tab="' + it.id + '"' +
      (on ? ' class="on" aria-current="page"' : "") + ">" +
      '<span class="bw-tab-ic" aria-hidden="true">' +
      '<span class="bw-tab-ic-off">' + ic.off + "</span>" +
      '<span class="bw-tab-ic-on">' + ic.on + "</span></span>" +
      '<span class="bw-tab-lb">' + it.label + "</span></a>";
  }

  function mountNav() {
    var bar = qs(".bw-topbar");
    if (!bar) {
      bar = document.createElement("header");
      bar.className = "bw-topbar";
    }
    bar.innerHTML = '<a class="bw-brand" href="' + hubHref("archive") + '">羽翼渐丰羽毛球俱乐部</a>' +
      '<span class="bw-topbar-actions">' +
      (isAdmin()
        ? '<button type="button" class="bw-cmt-toggle" id="bwCmtToggle" aria-label="评论">💬 评论<span class="bw-cmt-badge" id="bwCmtBadge" hidden>0</span></button>'
        : "") +
      '<button type="button" class="bw-role-btn" id="bwRoleBtn">' +
      (isAdmin() ? "管理员 · 退出" : "管理员登录") + "</button></span>";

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
    var tabbarHtml = "";
    menuItems().forEach(function (it) {
      var on = it.id === active;
      html += '<a href="' + menuHref(it.id) + '" data-tab="' + it.id + '"' +
        (on ? ' class="on" aria-current="page"' : "") + ">" + it.label + "</a>";
      tabbarHtml += tabbarItemHtml(it, on);
    });
    tabs.innerHTML = html;
    tabbar.innerHTML = tabbarHtml;

    var old = qs(".bw-algo-nav") || qs(".bw-topnav");
    if (old && old !== bar) old.replaceWith(bar);
    else if (!bar.parentNode) document.body.insertBefore(bar, document.body.firstChild);
    if (!tabs.parentNode) bar.parentNode.insertBefore(tabs, bar.nextSibling);
    if (!tabbar.parentNode) document.body.appendChild(tabbar);
    document.body.classList.add("bw-has-tabbar");
    var roleBtn = $("bwRoleBtn");
    if (roleBtn) {
      roleBtn.onclick = function () {
        if (isAdmin()) setAdmin(false);
        else openAdminModal();
      };
    }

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
    verifyAdminPasscode(val).then(function (ok) {
      if (ok) {
        setAdminPasscode(val);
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
    mountNav();
    applyHubTab();
    syncChromeMetrics();
    syncComments();
  }

  function syncChromeMetrics() {
    var mobile = window.matchMedia("(max-width: 768px)").matches;
    var tabbar = qs(".bw-tabbar");
    var bar = qs(".bar");
    var tabH = 0;
    if (mobile && tabbar) {
      var shown = window.getComputedStyle(tabbar).display !== "none";
      if (shown) tabH = Math.round(tabbar.getBoundingClientRect().height);
      if (tabH < 40) tabH = 0;
    }
    if (mobile && tabH > 0) {
      document.documentElement.style.setProperty("--bw-tabbar-h", tabH + "px");
    } else if (!mobile) {
      document.documentElement.style.setProperty("--bw-tabbar-h", "0px");
    } else {
      document.documentElement.style.removeProperty("--bw-tabbar-h");
    }
    var barH = 0;
    if (bar) barH = Math.round(bar.getBoundingClientRect().height);
    document.documentElement.style.setProperty("--bw-bar-h", (barH || 0) + "px");
  }

  function novicePdfUrl() {
    return assetBase() + "badminton-data/yyjf-novice-guide.pdf";
  }

  function isWeChatBrowser() {
    return /MicroMessenger/i.test(navigator.userAgent || "");
  }

  function isMobileBrowser() {
    return /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent || "");
  }

  function triggerAnchorDownload(url, filename) {
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.target = "_blank";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function exportNovicePdf(e) {
    if (e && e.preventDefault) e.preventDefault();
    var url = novicePdfUrl();
    var filename = "羽毛球入门百科3件套.pdf";
    toast("正在打开新手资料 PDF…");

    // WeChat / iOS / Android built-in viewers ignore window.print() and often
    // ignore the download attribute. Opening the real PDF URL is the reliable path.
    if (isWeChatBrowser() || isMobileBrowser()) {
      var opened = null;
      try { opened = window.open(url, "_blank"); } catch (err) { opened = null; }
      if (!opened) location.href = url;
      return;
    }

    fetch(url).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.blob();
    }).then(function (blob) {
      var obj = URL.createObjectURL(blob);
      triggerAnchorDownload(obj, filename);
      setTimeout(function () { URL.revokeObjectURL(obj); }, 1500);
      toast("已开始下载新手资料 PDF");
    }).catch(function () {
      triggerAnchorDownload(url, filename);
      toast("已打开新手资料 PDF");
    });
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
  function readGalleryStore() {
    try { return JSON.parse(localStorage.getItem(GALLERY_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function writeGalleryStore(data) {
    localStorage.setItem(GALLERY_KEY, JSON.stringify(data || {}));
    document.dispatchEvent(new CustomEvent("yyjf-gallery-change"));
  }
  function readMergedAlbums() {
    var albums = readAlbums();
    var out = {};
    Object.keys(albums || {}).forEach(function (date) {
      var pack = albums[date] || {};
      out[date] = {
        pre: pack.pre || "",
        podium: pack.podium || "",
        extras: (pack.extras || []).slice()
      };
    });
    ((readGalleryStore().uploads) || []).forEach(function (u) {
      if (!u || !u.date || !u.src) return;
      out[u.date] = out[u.date] || { extras: [] };
      out[u.date].extras = out[u.date].extras || [];
      if (u.cat === "pre") {
        if (!out[u.date].pre) out[u.date].pre = u.src;
      } else if (u.cat === "podium") {
        if (!out[u.date].podium) out[u.date].podium = u.src;
      } else if (out[u.date].pre !== u.src && out[u.date].podium !== u.src && out[u.date].extras.indexOf(u.src) < 0) {
        out[u.date].extras.push(u.src);
      }
    });
    return out;
  }
  function syncGalleryUploadToAlbums(upload) {
    if (!upload || !upload.date || !upload.src) return;
    var all = readAlbums();
    all[upload.date] = all[upload.date] || { extras: [] };
    all[upload.date].extras = all[upload.date].extras || [];
    if (upload.cat === "pre") all[upload.date].pre = upload.src;
    else if (upload.cat === "podium") all[upload.date].podium = upload.src;
    else if (all[upload.date].extras.indexOf(upload.src) < 0) all[upload.date].extras.push(upload.src);
    writeAlbums(all);
  }
  function savePhotoPlusUrl(url) {
    var s = readGalleryStore();
    s.photoplusUrl = String(url || "").trim();
    writeGalleryStore(s);
    return s.photoplusUrl;
  }
  function readGenderOverrides() {
    try { return JSON.parse(localStorage.getItem(GENDER_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function writeGenderOverrides(map) {
    localStorage.setItem(GENDER_KEY, JSON.stringify(map || {}));
    document.dispatchEvent(new CustomEvent("yyjf-gender-change"));
  }
  function applyGenderOverrides(data) {
    var map = readGenderOverrides();
    var players = (data && data.players) || data || [];
    if (!players || !players.forEach) return data;
    players.forEach(function (p) {
      if (p && map[p.name] && (map[p.name] === "男" || map[p.name] === "女")) p.gender = map[p.name];
    });
    return data;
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

  var PENDING_CMT_TOGGLE = false;
  var CMT_TOGGLE_BOUND = false;

  function withCommentsVersion(url) {
    var raw = String(url || "");
    if (/[?&]v=34(?:&|$)/.test(raw)) return raw;
    return raw + (raw.indexOf("?") >= 0 ? "&" : "?") + "v=34";
  }

  function commentsSrc() {
    var tag = qs('script[src*="badminton-role.js"]');
    var src = "";
    if (tag) src = tag.getAttribute("src") || tag.src || "";
    if (src) {
      try {
        var abs = new URL(src, location.href);
        abs.pathname = abs.pathname.replace(/badminton-role\.js$/i, "badminton-comments.js");
        abs.search = "v=34";
        abs.hash = "";
        return abs.href;
      } catch (e) {
        return withCommentsVersion(src.replace(/badminton-role\.js.*$/i, "badminton-comments.js"));
      }
    }
    try {
      return withCommentsVersion(new URL(assetBase() + "shared/badminton-comments.js", location.href).href);
    } catch (e2) {
      return withCommentsVersion(assetBase() + "shared/badminton-comments.js");
    }
  }

  function consumePendingCommentToggle() {
    if (!PENDING_CMT_TOGGLE) return;
    if (!global.BWComments || typeof global.BWComments.toggleMode !== "function") return;
    PENDING_CMT_TOGGLE = false;
    global.BWComments.toggleMode();
  }

  function syncComments() {
    if (global.BWComments && typeof global.BWComments.sync === "function") global.BWComments.sync();
    consumePendingCommentToggle();
  }

  function bindCommentToggleQueue() {
    if (CMT_TOGGLE_BOUND) return;
    CMT_TOGGLE_BOUND = true;
    document.addEventListener("click", function (e) {
      var btn = e.target && e.target.closest ? e.target.closest("#bwCmtToggle") : null;
      if (!btn) return;
      if (global.BWComments && typeof global.BWComments.toggleMode === "function") return;
      e.preventDefault();
      e.stopPropagation();
      PENDING_CMT_TOGGLE = true;
    }, true);
  }

  function loadComments() {
    bindCommentToggleQueue();
    if (global.BWComments) {
      syncComments();
      return;
    }
    if (qs("script[data-bw-comments]")) return;
    var s = document.createElement("script");
    s.src = commentsSrc();
    s.setAttribute("data-bw-comments", "1");
    s.onload = function () { syncComments(); };
    s.onerror = function () {
      try {
        s.src = withCommentsVersion(assetBase() + "shared/badminton-comments.js");
      } catch (e) {}
    };
    document.head.appendChild(s);
  }

  function boot() {
    loadComments();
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
    var pdfBtn = $("bwExportNovicePdf");
    if (pdfBtn) {
      if (!pdfBtn.getAttribute("href")) pdfBtn.setAttribute("href", novicePdfUrl());
      pdfBtn.setAttribute("download", "羽毛球入门百科3件套.pdf");
      pdfBtn.setAttribute("target", "_blank");
      pdfBtn.setAttribute("rel", "noopener");
      pdfBtn.onclick = exportNovicePdf;
    }
    syncChromeMetrics();
    if (window.requestAnimationFrame) requestAnimationFrame(syncChromeMetrics);
    window.addEventListener("resize", syncChromeMetrics);
    window.addEventListener("orientationchange", syncChromeMetrics);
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
        syncChromeMetrics();
        syncComments();
      }, 20);
    });
    document.addEventListener("bw-role-change", function () {
      applyHubTab();
      mountNav();
      syncChromeMetrics();
      syncComments();
    });
  }

  global.BWRole = {
    isAdmin: isAdmin,
    setAdmin: setAdmin,
    getAdminPasscode: getAdminPasscode,
    setAdminPasscode: setAdminPasscode,
    clearAdminPasscode: clearAdminPasscode,
    verifyAdminPasscode: verifyAdminPasscode,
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
    readMergedAlbums: readMergedAlbums,
    readGalleryStore: readGalleryStore,
    writeGalleryStore: writeGalleryStore,
    syncGalleryUploadToAlbums: syncGalleryUploadToAlbums,
    savePhotoPlusUrl: savePhotoPlusUrl,
    readGenderOverrides: readGenderOverrides,
    writeGenderOverrides: writeGenderOverrides,
    applyGenderOverrides: applyGenderOverrides,
    compressImage: compressImage,
    currentTab: currentTab,
    assetBase: assetBase
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(window);
