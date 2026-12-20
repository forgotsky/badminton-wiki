/* 赛事相册 Pro — offline PhotoPlus-style live gallery */
(function () {
  "use strict";

  var STORE_KEY = "yyjf_photo_gallery_pro_v1";
  var DATES = {
    "2026-12-19": { title: "羽翼渐丰 · 2026-12-19 组内对抗赛 精彩图集", name: "2026-12-19 组内对抗赛" },
    "2026-12-12": { title: "羽翼渐丰 · 2026-12-12 无与伦比 精彩图集", name: "2026-12-12 无与伦比" }
  };
  var SAMPLE_PLAYERS = ["赵留阳", "Linda", "范欣慰", "小贺", "星落刘途", "娟子", "古古", "匆匆"];
  var FACE_COLORS = ["#166534", "#0f766e", "#b45309", "#1d4ed8", "#be185d", "#7c3aed", "#0369a1", "#3f6212"];

  var state = {
    date: "2026-12-19",
    filter: "all",
    player: "",
    photos: [],
    visible: [],
    lbIndex: 0,
    roster: SAMPLE_PLAYERS.slice(),
    posterUrl: "",
    collageUrl: "",
    shareUrl: ""
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function toast(msg) {
    var el = $("pgToast");
    el.textContent = msg;
    el.classList.add("on");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove("on"); }, 1800);
    if (window.BWRole && BWRole.toast) BWRole.toast(msg);
  }
  function loadStore() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function saveStore(data) {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
  }
  function store() {
    var s = loadStore();
    s.likes = s.likes || {};
    s.favs = s.favs || {};
    s.likeBoost = s.likeBoost || {};
    s.uploads = s.uploads || [];
    s.views = s.views || {};
    s.photoplusUrl = s.photoplusUrl || "";
    return s;
  }
  function persist(mut) {
    var s = store();
    mut(s);
    saveStore(s);
    return s;
  }

  function hashHue(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return FACE_COLORS[h % FACE_COLORS.length];
  }
  function initial(name) { return String(name || "?").slice(0, 1); }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawCourt(ctx, w, h, sky, floor) {
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, sky);
    g.addColorStop(0.42, sky);
    g.addColorStop(0.43, floor);
    g.addColorStop(1, "#14532d");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(236,253,243,.55)";
    ctx.lineWidth = 3;
    ctx.strokeRect(w * 0.08, h * 0.48, w * 0.84, h * 0.42);
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.48);
    ctx.lineTo(w * 0.5, h * 0.9);
    ctx.stroke();
    ctx.strokeRect(w * 0.08, h * 0.62, w * 0.18, h * 0.16);
    ctx.strokeRect(w * 0.74, h * 0.62, w * 0.18, h * 0.16);
    ctx.fillStyle = "rgba(255,255,255,.08)";
    ctx.fillRect(0, h * 0.43, w, 8);
  }

  function drawPerson(ctx, x, y, scale, shirt, skin, pose) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = skin || "#f1c7a5";
    ctx.beginPath();
    ctx.arc(0, -46, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1f2937";
    ctx.beginPath(); ctx.arc(-4, -48, 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(4, -48, 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#9a3412";
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, -43, 4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = shirt;
    roundRect(ctx, -14, -32, 28, 34, 8);
    ctx.fill();
    ctx.strokeStyle = shirt;
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.beginPath();
    if (pose === "smash") {
      ctx.moveTo(-12, -24); ctx.lineTo(-28, -8);
      ctx.moveTo(12, -24); ctx.lineTo(30, -52);
    } else if (pose === "net") {
      ctx.moveTo(-12, -22); ctx.lineTo(-26, -6);
      ctx.moveTo(12, -22); ctx.lineTo(34, -18);
    } else if (pose === "hold") {
      ctx.moveTo(-12, -22); ctx.lineTo(-22, 2);
      ctx.moveTo(12, -22); ctx.lineTo(24, -8);
    } else {
      ctx.moveTo(-12, -22); ctx.lineTo(-24, -4);
      ctx.moveTo(12, -22); ctx.lineTo(24, -4);
    }
    ctx.stroke();
    ctx.strokeStyle = "#1f2937";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-7, 2); ctx.lineTo(-10, 28);
    ctx.moveTo(7, 2); ctx.lineTo(12, 28);
    ctx.stroke();
    if (pose === "smash" || pose === "net" || pose === "ready") {
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 3;
      ctx.beginPath();
      if (pose === "smash") { ctx.moveTo(30, -52); ctx.lineTo(46, -78); }
      else if (pose === "net") { ctx.moveTo(34, -18); ctx.lineTo(52, -28); }
      else { ctx.moveTo(24, -4); ctx.lineTo(38, -22); }
      ctx.stroke();
      ctx.strokeStyle = "#e5e7eb";
      ctx.beginPath();
      if (pose === "smash") ctx.ellipse(50, -84, 10, 13, 0.4, 0, Math.PI * 2);
      else if (pose === "net") ctx.ellipse(58, -32, 10, 13, -0.3, 0, Math.PI * 2);
      else ctx.ellipse(42, -28, 9, 12, 0.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawShuttle(ctx, x, y, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.moveTo(0, 10);
    ctx.lineTo(-7, -8);
    ctx.lineTo(7, -8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#fde68a";
    ctx.beginPath();
    ctx.arc(0, 12, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function banner(ctx, w, text, sub) {
    ctx.fillStyle = "rgba(20,83,45,.82)";
    ctx.fillRect(0, 0, w, 54);
    ctx.fillStyle = "#ecfdf3";
    ctx.font = "700 22px sans-serif";
    ctx.fillText(text, 18, 28);
    ctx.font = "13px sans-serif";
    ctx.fillStyle = "#bbf7d0";
    ctx.fillText(sub, 18, 46);
  }

  function renderScene(kind, w, h) {
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var ctx = c.getContext("2d");
    if (kind === "pre") {
      drawCourt(ctx, w, h, "#0f3d2e", "#166534");
      banner(ctx, w, "赛前大合影", "羽翼渐丰 · 全员到场");
      var shirts = ["#f8fafc", "#fde68a", "#bfdbfe", "#fecaca", "#bbf7d0", "#e9d5ff"];
      for (var i = 0; i < 12; i++) {
        drawPerson(ctx, 70 + (i % 6) * 90, 250 + Math.floor(i / 6) * 78, 0.92, shirts[i % shirts.length], i % 2 ? "#e8b894" : "#f1c7a5", "stand");
      }
    } else if (kind === "podium") {
      drawCourt(ctx, w, h, "#1e3a5f", "#14532d");
      banner(ctx, w, "冠亚季殿领奖合影", "冠军 · 亚军 · 季军 · 殿军");
      ctx.fillStyle = "#eab308"; ctx.fillRect(250, 250, 90, 110);
      ctx.fillStyle = "#9ca3af"; ctx.fillRect(150, 280, 90, 80);
      ctx.fillStyle = "#c2410c"; ctx.fillRect(350, 292, 90, 68);
      ctx.fillStyle = "#0f766e"; ctx.fillRect(450, 308, 80, 52);
      drawPerson(ctx, 295, 248, 1, "#fde68a", "#f1c7a5", "hold");
      drawPerson(ctx, 195, 278, 0.95, "#e5e7eb", "#e8b894", "hold");
      drawPerson(ctx, 395, 290, 0.92, "#fdba74", "#f1c7a5", "hold");
      drawPerson(ctx, 490, 306, 0.88, "#99f6e4", "#e8b894", "hold");
      ctx.fillStyle = "#fff"; ctx.font = "700 16px sans-serif";
      ctx.fillText("1", 288, 310); ctx.fillText("2", 188, 332); ctx.fillText("3", 388, 340); ctx.fillText("4", 482, 350);
    } else if (kind === "smash") {
      drawCourt(ctx, w, h, "#082f49", "#166534");
      banner(ctx, w, "男双扣杀瞬间", "起跳 · 转体 · 下压");
      drawPerson(ctx, 210, 300, 1.35, "#f8fafc", "#f1c7a5", "smash");
      drawPerson(ctx, 390, 318, 1.05, "#bfdbfe", "#e8b894", "ready");
      drawShuttle(ctx, 430, 120, 0.8);
      ctx.strokeStyle = "rgba(253,224,71,.8)";
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(300, 150); ctx.quadraticCurveTo(380, 80, 430, 120); ctx.stroke();
      ctx.setLineDash([]);
    } else if (kind === "net") {
      drawCourt(ctx, w, h, "#134e4a", "#15803d");
      banner(ctx, w, "混双网前扑球", "封网 · 扑杀 · 得分");
      ctx.fillStyle = "rgba(255,255,255,.7)";
      ctx.fillRect(40, h * 0.43, w - 80, 6);
      drawPerson(ctx, 230, 292, 1.2, "#fecaca", "#f1c7a5", "net");
      drawPerson(ctx, 360, 300, 1.15, "#bfdbfe", "#e8b894", "net");
      drawShuttle(ctx, 300, 168, -0.4);
    } else if (kind === "draw") {
      ctx.fillStyle = "#1f2937"; ctx.fillRect(0, 0, w, h);
      banner(ctx, w, "场边抽签花絮", "分组签 · 对阵揭晓");
      ctx.fillStyle = "#365314";
      roundRect(ctx, 70, 120, 500, 220, 18); ctx.fill();
      for (var n = 0; n < 8; n++) {
        ctx.fillStyle = n % 2 ? "#fde68a" : "#fff";
        ctx.beginPath(); ctx.arc(130 + n * 55, 210, 20, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#14532d"; ctx.font = "700 16px sans-serif";
        ctx.fillText(String(n + 1), 124 + n * 55, 216);
      }
      drawPerson(ctx, 160, 360, 1, "#f8fafc", "#f1c7a5", "hold");
      drawPerson(ctx, 300, 360, 1, "#bbf7d0", "#e8b894", "stand");
      drawPerson(ctx, 450, 360, 1, "#fecaca", "#f1c7a5", "stand");
    } else if (kind === "award") {
      drawCourt(ctx, w, h, "#3f1d0b", "#14532d");
      banner(ctx, w, "颁奖举牌", "冠军牌高高举起");
      drawPerson(ctx, 320, 310, 1.4, "#fde68a", "#f1c7a5", "hold");
      ctx.fillStyle = "#eab308";
      roundRect(ctx, 250, 118, 140, 70, 10); ctx.fill();
      ctx.fillStyle = "#14532d"; ctx.font = "800 28px sans-serif";
      ctx.fillText("冠军", 286, 162);
    } else if (kind === "rally") {
      drawCourt(ctx, w, h, "#172554", "#166534");
      banner(ctx, w, "决赛多拍对拉", "后场高远 · 中场平抽");
      drawPerson(ctx, 180, 310, 1.15, "#f8fafc", "#f1c7a5", "ready");
      drawPerson(ctx, 450, 300, 1.15, "#fecaca", "#e8b894", "ready");
      drawShuttle(ctx, 320, 150, 0.2);
    } else if (kind === "portrait") {
      var pg = ctx.createLinearGradient(0, 0, w, h);
      pg.addColorStop(0, "#14532d"); pg.addColorStop(1, "#052e16");
      ctx.fillStyle = pg; ctx.fillRect(0, 0, w, h);
      banner(ctx, w, "人物特写", "赛后笑容与汗水");
      drawPerson(ctx, 320, 300, 2.1, "#f8fafc", "#f1c7a5", "stand");
    } else if (kind === "cheer") {
      drawCourt(ctx, w, h, "#4c1d95", "#166534");
      banner(ctx, w, "季军庆祝", "击掌 · 拥抱 · 下场");
      drawPerson(ctx, 250, 300, 1.2, "#c4b5fd", "#f1c7a5", "hold");
      drawPerson(ctx, 370, 300, 1.2, "#fde68a", "#e8b894", "hold");
    } else {
      drawCourt(ctx, w, h, "#0f172a", "#166534");
      banner(ctx, w, "无与伦比现场", "循环赛夜场灯光");
      for (var k = 0; k < 8; k++) drawPerson(ctx, 80 + k * 70, 300, 0.95, k % 2 ? "#fde68a" : "#fff", "#f1c7a5", "stand");
    }
    ctx.fillStyle = "rgba(255,255,255,.78)";
    ctx.font = "12px sans-serif";
    ctx.fillText("羽翼渐丰羽毛球俱乐部", 18, h - 16);
    return c.toDataURL("image/jpeg", 0.86);
  }

  var SAMPLE_CACHE = {};
  function sampleSrc(kind) {
    if (!SAMPLE_CACHE[kind]) SAMPLE_CACHE[kind] = renderScene(kind, 640, 480);
    return SAMPLE_CACHE[kind];
  }

  function builtinPhotos() {
    return [
      { id: "d19-pre", date: "2026-12-19", cat: "pre", caption: "赛前大合影 · 组内对抗赛全员到场", file: "2026-12-19_赛前大合影.jpg", players: ["赵留阳", "Linda", "范欣慰", "小贺", "星落刘途", "娟子"], likes: 36, kind: "pre" },
      { id: "d19-podium", date: "2026-12-19", cat: "podium", caption: "冠亚季殿领奖合影 · 范欣慰夺冠", file: "2026-12-19_冠亚季殿合影.jpg", players: ["范欣慰", "Linda", "小贺", "娟子"], likes: 42, kind: "podium" },
      { id: "d19-smash", date: "2026-12-19", cat: "moment", caption: "男双扣杀瞬间 · 赵留阳 / 星落刘途", file: "2026-12-19_男双扣杀.jpg", players: ["赵留阳", "星落刘途"], likes: 28, kind: "smash" },
      { id: "d19-net", date: "2026-12-19", cat: "moment", caption: "混双网前扑球 · Linda / 匆匆", file: "2026-12-19_混双网前扑球.jpg", players: ["Linda", "匆匆"], likes: 31, kind: "net" },
      { id: "d19-draw", date: "2026-12-19", cat: "moment", caption: "场边抽签花絮 · 对阵揭晓", file: "2026-12-19_场边抽签.jpg", players: ["小贺", "古古", "娟子"], likes: 17, kind: "draw" },
      { id: "d19-award", date: "2026-12-19", cat: "people", caption: "颁奖举牌 · 冠军范欣慰", file: "2026-12-19_颁奖举牌.jpg", players: ["范欣慰"], likes: 39, kind: "award" },
      { id: "d19-rally", date: "2026-12-19", cat: "moment", caption: "决赛多拍对拉 · 范欣慰 vs Linda", file: "2026-12-19_决赛对拉.jpg", players: ["范欣慰", "Linda"], likes: 33, kind: "rally" },
      { id: "d19-zhao", date: "2026-12-19", cat: "people", caption: "人物特写 · 赵留阳赛后", file: "2026-12-19_赵留阳特写.jpg", players: ["赵留阳"], likes: 21, kind: "portrait" },
      { id: "d19-cheer", date: "2026-12-19", cat: "people", caption: "季军庆祝 · 小贺 / 古古", file: "2026-12-19_季军庆祝.jpg", players: ["小贺", "古古"], likes: 24, kind: "cheer" },
      { id: "d19-juan", date: "2026-12-19", cat: "people", caption: "人物特写 · 娟子下场击掌", file: "2026-12-19_娟子特写.jpg", players: ["娟子"], likes: 19, kind: "portrait" },
      { id: "d12-pre", date: "2026-12-12", cat: "pre", caption: "赛前大合影 · 无与伦比 50 人到场", file: "2026-12-12_赛前大合影.jpg", players: ["赵留阳", "Linda", "范欣慰"], likes: 22, kind: "group12" },
      { id: "d12-rally", date: "2026-12-12", cat: "moment", caption: "循环赛夜场对拉", file: "2026-12-12_循环赛对拉.jpg", players: ["赵留阳", "Linda"], likes: 14, kind: "rally" },
      { id: "d12-people", date: "2026-12-12", cat: "people", caption: "人物特写 · Linda 发球瞬间", file: "2026-12-12_Linda特写.jpg", players: ["Linda"], likes: 16, kind: "portrait" },
      { id: "d12-podium", date: "2026-12-12", cat: "podium", caption: "无与伦比优胜队伍合影", file: "2026-12-12_优胜合影.jpg", players: ["范欣慰", "Linda", "赵留阳"], likes: 18, kind: "podium" }
    ];
  }

  function allPhotos() {
    var s = store();
    var list = builtinPhotos().map(function (p) {
      return {
        id: p.id, date: p.date, cat: p.cat, caption: p.caption, file: p.file,
        players: p.players.slice(), likes: p.likes + (s.likeBoost[p.id] || 0),
        src: sampleSrc(p.kind), builtin: true
      };
    });
    s.uploads.forEach(function (u) {
      list.push({
        id: u.id, date: u.date, cat: u.cat, caption: u.caption, file: u.file || (u.caption + ".jpg"),
        players: u.players || [], likes: (u.likes || 0) + (s.likeBoost[u.id] || 0),
        src: u.src, builtin: false
      });
    });
    if (window.BWRole && BWRole.readAlbums) {
      var albums = BWRole.readAlbums() || {};
      var seenSrc = {};
      list.forEach(function (p) { if (p.src) seenSrc[p.src] = true; });
      Object.keys(albums).forEach(function (date) {
        var pack = albums[date] || {};
        if (pack.pre && !seenSrc[pack.pre]) {
          seenSrc[pack.pre] = true;
          list.push({ id: "album-" + date + "-pre", date: date, cat: "pre", caption: "管理员上传 · 赛前大合影", file: date + "_album_pre.jpg", players: [], likes: s.likeBoost["album-" + date + "-pre"] || 0, src: pack.pre, builtin: false });
        }
        if (pack.podium && !seenSrc[pack.podium]) {
          seenSrc[pack.podium] = true;
          list.push({ id: "album-" + date + "-podium", date: date, cat: "podium", caption: "管理员上传 · 冠亚季殿合影", file: date + "_album_podium.jpg", players: [], likes: s.likeBoost["album-" + date + "-podium"] || 0, src: pack.podium, builtin: false });
        }
        (pack.extras || []).forEach(function (src, i) {
          if (!src || seenSrc[src]) return;
          seenSrc[src] = true;
          var id = "album-" + date + "-ex" + i;
          list.push({ id: id, date: date, cat: "moment", caption: "管理员上传 · 精彩瞬间 " + (i + 1), file: date + "_album_ex" + i + ".jpg", players: [], likes: s.likeBoost[id] || 0, src: src, builtin: false });
        });
      });
    }
    return list.filter(function (p) { return p.date === state.date; });
  }

  function liked(id) { return !!store().likes[id]; }
  function faved(id) { return !!store().favs[id]; }
  function likeCount(p) { return (p.likes || 0) + (liked(p.id) ? 1 : 0); }

  function filtered() {
    var list = state.photos.slice();
    if (state.player) {
      list = list.filter(function (p) { return (p.players || []).indexOf(state.player) >= 0; });
    } else if (state.filter === "hot") {
      list.sort(function (a, b) { return likeCount(b) - likeCount(a); });
    } else if (state.filter === "people") {
      list = list.filter(function (p) { return p.cat === "people" || ((p.players || []).length > 0); });
    } else if (state.filter !== "all") {
      list = list.filter(function (p) { return p.cat === state.filter; });
    }
    return list;
  }

  function renderStats() {
    var s = store();
    var likes = 0;
    state.photos.forEach(function (p) { likes += likeCount(p); });
    $("pgViews").textContent = String(s.views[state.date] || 0);
    $("pgCount").textContent = String(state.photos.length);
    $("pgLikes").textContent = String(likes);
    $("pgTitle").textContent = DATES[state.date].title;
    var url = s.photoplusUrl;
    var a = $("pgExtLink");
    if (url) {
      a.href = url;
      a.classList.add("on");
    } else {
      a.removeAttribute("href");
      a.classList.remove("on");
    }
    $("pgPlusUrl").value = url;
  }

  function renderGrid() {
    state.photos = allPhotos();
    state.visible = filtered();
    renderStats();
    var grid = $("pgGrid");
    var empty = $("pgEmpty");
    if (!state.visible.length) {
      grid.innerHTML = "";
      empty.hidden = false;
    } else {
      empty.hidden = true;
      grid.innerHTML = state.visible.map(function (p, idx) {
        var faces = (p.players || []).slice(0, 4).map(function (n) {
          return '<i style="background:' + hashHue(n) + '" title="' + esc(n) + '">' + esc(initial(n)) + "</i>";
        }).join("");
        return '<article class="pg-card" data-idx="' + idx + '" data-id="' + esc(p.id) + '">' +
          '<img src="' + p.src + '" alt="' + esc(p.caption) + '">' +
          '<div class="meta"><p class="cap">' + esc(p.caption) + "</p>" +
          '<span class="pg-chip">' + esc(catLabel(p.cat)) + "</span>" +
          '<div class="pg-card-foot"><span class="pg-likes">♥ ' + likeCount(p) + '</span><span class="pg-faces">' + faces + "</span></div>" +
          "</div></article>";
      }).join("");
    }
    var bar = $("pgAlbumBar");
    if (state.player) {
      bar.classList.add("on");
      $("pgAlbumTitle").textContent = "共发现 TA 的 " + state.visible.length + " 张照片";
      $("pgAlbumLead").textContent = state.player + " · " + DATES[state.date].name + " 个人影集";
      $("pgFab").style.display = "none";
    } else {
      bar.classList.remove("on");
      $("pgFab").style.display = "";
    }
    renderUploads();
  }

  function catLabel(cat) {
    return { pre: "赛前大合影", podium: "冠亚季殿合影", moment: "精彩瞬间", people: "人物" }[cat] || cat;
  }

  function setDate(date) {
    if (!DATES[date]) date = "2026-12-19";
    state.date = date;
    persist(function (s) { s.views[date] = (s.views[date] || 0) + 1; });
    Array.prototype.forEach.call($("pgDates").querySelectorAll("button"), function (b) {
      b.classList.toggle("on", b.getAttribute("data-d") === date);
    });
    renderGrid();
    syncQuery();
  }

  function setFilter(f) {
    state.filter = f;
    state.player = "";
    Array.prototype.forEach.call($("pgTabs").querySelectorAll("button"), function (b) {
      b.classList.toggle("on", b.getAttribute("data-f") === f);
    });
    renderGrid();
    syncQuery();
  }

  function openPlayerAlbum(name) {
    state.player = name;
    closeLightbox();
    closeModal("pgFindModal");
    renderGrid();
    syncQuery();
    window.scrollTo(0, 0);
  }

  function syncQuery() {
    var q = new URLSearchParams();
    q.set("date", state.date);
    if (state.player) q.set("player", state.player);
    var url = location.pathname + "?" + q.toString();
    if (history.replaceState) history.replaceState(null, "", url);
  }

  function currentPhoto() { return state.visible[state.lbIndex]; }

  function openLightbox(idx) {
    state.lbIndex = idx;
    fillLightbox();
    $("pgLightbox").classList.add("on");
    document.body.style.overflow = "hidden";
  }
  function closeLightbox() {
    $("pgLightbox").classList.remove("on");
    document.body.style.overflow = "";
  }
  function fillLightbox() {
    var p = currentPhoto();
    if (!p) return;
    $("pgLbImg").src = p.src;
    $("pgLbImg").alt = p.caption;
    $("pgLbCap").textContent = p.file + " · " + p.caption;
    $("pgLbPeople").innerHTML = (p.players || []).map(function (n) {
      return '<button type="button" data-player="' + esc(n) + '"><i style="background:' + hashHue(n) + '">' + esc(initial(n)) + "</i>" + esc(n) + "</button>";
    }).join("") || '<span style="color:#9ca3af;font-size:12px">这张照片还没有标记人物</span>';
    $("pgLbLike").classList.toggle("on", liked(p.id));
    $("pgLbLike").textContent = liked(p.id) ? "已点赞 ♥ " + likeCount(p) : "喜欢 / 点赞 ♥ " + likeCount(p);
    $("pgLbFav").classList.toggle("on", faved(p.id));
    $("pgLbFav").textContent = faved(p.id) ? "已收藏" : "收藏";
  }
  function stepLb(d) {
    if (!state.visible.length) return;
    state.lbIndex = (state.lbIndex + d + state.visible.length) % state.visible.length;
    fillLightbox();
  }

  function downloadData(url, name) {
    var a = document.createElement("a");
    a.href = url;
    a.download = name || "photo.jpg";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function loadImg(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = reject;
      img.src = src;
    });
  }

  function galleryUrl() {
    var s = store();
    if (s.photoplusUrl) return s.photoplusUrl;
    return location.origin + location.pathname + "?date=" + encodeURIComponent(state.date);
  }

  function drawPoster(kind, photo) {
    var canvas = $("pgWork");
    var w = 750, h = 1180;
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#f5f7f4";
    ctx.fillRect(0, 0, w, h);
    var g = ctx.createLinearGradient(0, 0, w, 220);
    g.addColorStop(0, "#14532d"); g.addColorStop(1, "#15803d");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, 220);
    ctx.fillStyle = "#ecfdf3";
    ctx.font = "700 28px sans-serif";
    ctx.fillText("羽翼渐丰羽毛球俱乐部", 40, 70);
    ctx.font = "700 34px sans-serif";
    ctx.fillStyle = "#fff";
    wrapText(ctx, kind === "photo" ? (photo.caption || "赛事精彩瞬间") : DATES[state.date].name, 40, 124, 670, 40);
    ctx.font = "18px sans-serif";
    ctx.fillStyle = "#bbf7d0";
    ctx.fillText(DATES[state.date].name, 40, 190);

    var qrTarget = galleryUrl();
    var qrCanvas = document.createElement("canvas");
    BWQR.draw(qrCanvas, qrTarget, { size: 280, dark: "#14532d" });

    return Promise.resolve().then(function () {
      if (kind === "photo" && photo) return loadImg(photo.src);
      return null;
    }).then(function (img) {
      if (img) {
        ctx.fillStyle = "#111";
        ctx.fillRect(40, 244, 670, 430);
        var scale = Math.min(670 / img.width, 430 / img.height);
        var dw = img.width * scale, dh = img.height * scale;
        ctx.drawImage(img, 40 + (670 - dw) / 2, 244 + (430 - dh) / 2, dw, dh);
        ctx.fillStyle = "rgba(20,83,45,.72)";
        ctx.fillRect(40, 630, 670, 44);
        ctx.fillStyle = "#fff";
        ctx.font = "16px sans-serif";
        ctx.fillText("羽翼渐丰 · 赛事相册 Pro", 54, 658);
      } else {
        ctx.fillStyle = "#fff";
        roundRect(ctx, 185, 270, 380, 380, 24); ctx.fill();
        ctx.drawImage(qrCanvas, 215, 300, 320, 320);
      }
      if (kind === "photo") {
        ctx.drawImage(qrCanvas, 246, 710, 258, 258);
      }
      ctx.fillStyle = "#14532d";
      ctx.font = "700 24px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("扫码进入赛事图片直播 · 查战绩看合影", w / 2, kind === "photo" ? 1010 : 710);
      ctx.font = "16px sans-serif";
      ctx.fillStyle = "#4b5563";
      ctx.fillText(qrTarget.replace(/^https?:\/\//, "").slice(0, 42), w / 2, kind === "photo" ? 1044 : 744);
      ctx.textAlign = "left";
      ctx.fillStyle = "#166534";
      ctx.fillRect(0, h - 70, w, 70);
      ctx.fillStyle = "#ecfdf3";
      ctx.font = "18px sans-serif";
      ctx.fillText("羽翼渐丰 · 本地演示相册 · 可离线打开", 40, h - 30);
      return canvas.toDataURL("image/png");
    });
  }

  function wrapText(ctx, text, x, y, max, lh) {
    var line = "";
    for (var i = 0; i < text.length; i++) {
      var test = line + text[i];
      if (ctx.measureText(test).width > max) {
        ctx.fillText(line, x, y);
        line = text[i];
        y += lh;
      } else line = test;
    }
    ctx.fillText(line, x, y);
  }

  function makeCollage(name) {
    var photos = state.visible.slice(0, 4);
    if (!photos.length) {
      toast("这位球友还没有可拼接的照片");
      return Promise.resolve("");
    }
    var canvas = $("pgWork");
    canvas.width = 900; canvas.height = 1200;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#14532d"; ctx.fillRect(0, 0, 900, 1200);
    ctx.fillStyle = "#ecfdf3";
    ctx.font = "700 32px sans-serif";
    ctx.fillText(name + " · 个人影集拼图", 36, 58);
    ctx.font = "18px sans-serif";
    ctx.fillText(DATES[state.date].name + " · 共 " + state.visible.length + " 张", 36, 92);
    return Promise.all(photos.map(function (p) { return loadImg(p.src); })).then(function (imgs) {
      imgs.forEach(function (img, i) {
        var col = i % 2, row = Math.floor(i / 2);
        var x = 36 + col * 420, y = 120 + row * 500;
        ctx.fillStyle = "#052e16";
        ctx.fillRect(x, y, 400, 470);
        var scale = Math.max(400 / img.width, 430 / img.height);
        var dw = img.width * scale, dh = img.height * scale;
        ctx.save();
        ctx.beginPath(); ctx.rect(x, y, 400, 430); ctx.clip();
        ctx.drawImage(img, x + (400 - dw) / 2, y + (430 - dh) / 2, dw, dh);
        ctx.restore();
        ctx.fillStyle = "#ecfdf3";
        ctx.font = "16px sans-serif";
        ctx.fillText(photos[i].caption.slice(0, 18), x + 10, y + 456);
      });
      ctx.fillStyle = "#bbf7d0";
      ctx.font = "16px sans-serif";
      ctx.fillText("羽翼渐丰羽毛球俱乐部 · 赛事相册 Pro", 36, 1164);
      return canvas.toDataURL("image/png");
    });
  }

  function showPoster(url, title, hint) {
    state.posterUrl = url;
    $("pgPosterTitle").textContent = title || "赛事二维码海报";
    $("pgPosterHint").textContent = hint || "长按下方图片可保存。二维码可直接扫码打开本相册或管理员配置的直播页。";
    $("pgPosterImg").src = url;
    openModal("pgPosterModal");
  }

  function openModal(id) { $(id).classList.add("on"); }
  function closeModal(id) { $(id).classList.remove("on"); }

  function renderFindList(q) {
    q = (q || "").trim().toLowerCase();
    var names = state.roster.filter(function (n) { return !q || n.toLowerCase().indexOf(q) >= 0; });
    SAMPLE_PLAYERS.forEach(function (n) {
      if (names.indexOf(n) < 0 && (!q || n.toLowerCase().indexOf(q) >= 0)) names.unshift(n);
    });
    var uniq = [];
    names.forEach(function (n) { if (uniq.indexOf(n) < 0) uniq.push(n); });
    $("pgFindList").innerHTML = uniq.slice(0, 40).map(function (n) {
      var hot = SAMPLE_PLAYERS.indexOf(n) >= 0 ? " hot" : "";
      return '<button type="button" class="' + hot + '" data-player="' + esc(n) + '">' + esc(n) + "</button>";
    }).join("") || "<p>没有匹配的选手</p>";
  }

  function renderUploads() {
    var box = $("pgUploadList");
    if (!box) return;
    var ups = store().uploads.filter(function (u) { return u.date === state.date; });
    box.innerHTML = ups.map(function (u) {
      return '<div class="pg-upload-item"><img src="' + u.src + '" alt=""><div class="grow"><b>' + esc(u.caption) +
        "</b><span>" + esc(catLabel(u.cat)) + " · " + esc((u.players || []).join("、") || "未标记人物") +
        '</span></div><button type="button" class="bw-btn" data-del="' + esc(u.id) + '">删除</button></div>';
    }).join("") || "<p class='hint'>当前赛事还没有管理员上传的照片。</p>";
  }

  function parseTags(text) {
    return String(text || "").split(/[,，、\s]+/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function compress(file) {
    if (window.BWRole && BWRole.compressImage) return BWRole.compressImage(file, 1200, 0.78);
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        var scale = Math.min(1, 1200 / img.width);
        var c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", 0.78));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("无法读取图片")); };
      img.src = url;
    });
  }

  function bind() {
    $("pgDates").onclick = function (e) {
      var b = e.target.closest("button[data-d]");
      if (b) { state.player = ""; setDate(b.getAttribute("data-d")); }
    };
    $("pgTabs").onclick = function (e) {
      var b = e.target.closest("button[data-f]");
      if (b) setFilter(b.getAttribute("data-f"));
    };
    $("pgGrid").onclick = function (e) {
      var card = e.target.closest(".pg-card");
      if (card) openLightbox(Number(card.getAttribute("data-idx")));
    };
    $("pgFindBtn").onclick = $("pgFab").onclick = function () {
      renderFindList("");
      $("pgFindQ").value = "";
      openModal("pgFindModal");
    };
    $("pgFindQ").oninput = function () { renderFindList($("pgFindQ").value); };
    $("pgFindList").onclick = function (e) {
      var b = e.target.closest("[data-player]");
      if (b) openPlayerAlbum(b.getAttribute("data-player"));
    };
    $("pgAlbumBack").onclick = function () { state.player = ""; renderGrid(); syncQuery(); };
    $("pgShareClaim").onclick = function () {
      var link = location.origin + location.pathname + "?date=" + encodeURIComponent(state.date) + "&player=" + encodeURIComponent(state.player);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(function () { toast("已复制认领链接，发给好友即可打开 TA 的影集"); }).catch(function () { fallbackCopy(link); });
      } else fallbackCopy(link);
    };
    $("pgMakeCollage").onclick = function () {
      makeCollage(state.player).then(function (url) {
        if (!url) return;
        state.collageUrl = url;
        showPoster(url, state.player + " 的个人影集拼图", "长按下方拼图可保存到相册，也可点按钮下载 PNG。");
      }).catch(function () { toast("拼图生成失败"); });
    };
    $("pgMakePoster").onclick = function () {
      drawPoster("event").then(function (url) { showPoster(url, "赛事二维码海报"); }).catch(function (err) { toast(err.message || "海报生成失败"); });
    };
    $("pgPosterSave").onclick = function () {
      if (state.posterUrl) downloadData(state.posterUrl, "羽翼渐丰-赛事海报.png");
    };
    $("pgLbClose").onclick = closeLightbox;
    $("pgLbPrev").onclick = function () { stepLb(-1); };
    $("pgLbNext").onclick = function () { stepLb(1); };
    $("pgLbPeople").onclick = function (e) {
      var b = e.target.closest("[data-player]");
      if (b) openPlayerAlbum(b.getAttribute("data-player"));
    };
    $("pgLbDownload").onclick = function () {
      var p = currentPhoto();
      if (p) downloadData(p.src, p.file || "photo.jpg");
    };
    $("pgLbLike").onclick = function () {
      var p = currentPhoto(); if (!p) return;
      persist(function (s) {
        if (s.likes[p.id]) delete s.likes[p.id];
        else s.likes[p.id] = 1;
      });
      renderGrid();
      fillLightbox();
    };
    $("pgLbFav").onclick = function () {
      var p = currentPhoto(); if (!p) return;
      persist(function (s) {
        if (s.favs[p.id]) delete s.favs[p.id];
        else s.favs[p.id] = 1;
      });
      fillLightbox();
      toast(faved(p.id) ? "已加入收藏" : "已取消收藏");
    };
    $("pgLbShare").onclick = function () {
      var p = currentPhoto(); if (!p) return;
      drawPoster("photo", p).then(function (url) { showPoster(url, "单张分享海报"); }).catch(function () { toast("分享海报生成失败"); });
    };
    var stage = $("pgLbStage");
    var sx = 0;
    stage.addEventListener("touchstart", function (e) { sx = e.changedTouches[0].clientX; }, { passive: true });
    stage.addEventListener("touchend", function (e) {
      var dx = e.changedTouches[0].clientX - sx;
      if (dx > 40) stepLb(-1);
      if (dx < -40) stepLb(1);
    }, { passive: true });

    document.addEventListener("keydown", function (e) {
      if (!$("pgLightbox").classList.contains("on") && !$("pgPosterModal").classList.contains("on") && !$("pgFindModal").classList.contains("on")) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        closeLightbox();
        closeModal("pgPosterModal");
        closeModal("pgFindModal");
      }
      if ($("pgLightbox").classList.contains("on") && e.key === "ArrowLeft") stepLb(-1);
      if ($("pgLightbox").classList.contains("on") && e.key === "ArrowRight") stepLb(1);
    }, true);

    Array.prototype.forEach.call(document.querySelectorAll("[data-close]"), function (btn) {
      btn.onclick = function () { closeModal(btn.getAttribute("data-close")); };
    });
    $("pgFindModal").onclick = function (e) { if (e.target === $("pgFindModal")) closeModal("pgFindModal"); };
    $("pgPosterModal").onclick = function (e) { if (e.target === $("pgPosterModal")) closeModal("pgPosterModal"); };

    $("pgPlusSave").onclick = function () {
      persist(function (s) { s.photoplusUrl = ($("pgPlusUrl").value || "").trim(); });
      renderStats();
      toast("已保存外部直播链接");
    };
    $("pgResetUploads").onclick = function () {
      persist(function (s) { s.uploads = s.uploads.filter(function (u) { return u.date !== state.date; }); });
      renderGrid();
      toast("已重置当前赛事的上传照片");
    };
    $("pgUploadList").onclick = function (e) {
      var b = e.target.closest("[data-del]");
      if (!b) return;
      persist(function (s) { s.uploads = s.uploads.filter(function (u) { return u.id !== b.getAttribute("data-del"); }); });
      renderGrid();
      toast("已删除这张上传照片");
    };
    $("pgUpSave").onclick = function () {
      var file = $("pgUpFile").files && $("pgUpFile").files[0];
      if (!file) { toast("请先选择一张照片"); return; }
      compress(file).then(function (src) {
        var upload = {
            id: "up-" + Date.now(),
            date: state.date,
            cat: $("pgUpCat").value,
            caption: ($("pgUpCap").value || file.name || "管理员上传").trim(),
            file: file.name || "upload.jpg",
            players: parseTags($("pgUpTags").value),
            src: src,
            likes: 0
          };
        persist(function (s) {
          s.uploads.push(upload);
        });
        if (window.BWRole && BWRole.syncGalleryUploadToAlbums) BWRole.syncGalleryUploadToAlbums(upload);
        $("pgUpFile").value = "";
        renderGrid();
        toast("照片已写入本机相册");
      }).catch(function (err) { toast(err.message || "上传失败"); });
    };

    document.addEventListener("bw-role-change", renderGrid);
    document.addEventListener("yyjf-albums-change", renderGrid);
    window.addEventListener("storage", function (e) {
      if (e.key === "yyjf_match_albums_v1" || e.key === STORE_KEY) renderGrid();
    });
  }

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast("已复制认领链接，发给好友即可打开 TA 的影集"); }
    catch (e) { toast(text); }
    ta.remove();
  }

  function boot() {
    var params = new URLSearchParams(location.search);
    var date = params.get("date") || "2026-12-19";
    var player = params.get("player") || "";
    bind();
    if (window.BWRole && BWRole.loadRatings) {
      BWRole.loadRatings().then(function (data) {
        var names = (data.players || []).map(function (p) { return p.name; }).filter(Boolean);
        if (names.length) state.roster = names;
      }).catch(function () {});
    } else {
      fetch("../badminton-data/ratings.json").then(function (r) { return r.json(); }).then(function (data) {
        state.roster = (data.players || []).map(function (p) { return p.name; }).filter(Boolean);
      }).catch(function () {});
    }
    setDate(DATES[date] ? date : "2026-12-19");
    if (player) openPlayerAlbum(player);
    window.addEventListener("load", function () { renderGrid(); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
