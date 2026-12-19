/* Hub Part 1: inline player quick-search + smooth scroll to tournament history */
(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }

  function playerHref(name) {
    return "../player-cards/?q=" + encodeURIComponent(name);
  }

  function bootSearch() {
    var input = $("bwHubSearchQ");
    var list = $("bwHubSearchList");
    if (!input || !list) return;

    var ratings = null;

    function load() {
      if (window.BWRole && typeof window.BWRole.loadRatings === "function") {
        return window.BWRole.loadRatings();
      }
      return fetch("../badminton-data/ratings.json").then(function (r) { return r.json(); });
    }

    function hitsFor(q) {
      var players = (ratings && ratings.players) || [];
      var needle = String(q || "").trim().toLowerCase();
      return players.filter(function (p) {
        return !needle || String(p.name).toLowerCase().indexOf(needle) >= 0;
      }).slice(0, 12);
    }

    function renderList() {
      var hits = hitsFor(input.value);
      list.innerHTML = hits.map(function (p) {
        return '<a role="option" href="' + playerHref(p.name) + '" data-n="' +
          String(p.name).replace(/"/g, "&quot;") + '">' +
          p.name + " · #" + p.rank_latest + "</a>";
      }).join("") || '<span class="bw-suggest-empty">没有匹配的选手</span>';
      list.classList.add("on");
    }

    function goFirst() {
      var hits = hitsFor(input.value);
      var exact = hits.filter(function (p) { return p.name === input.value.trim(); })[0];
      var pick = exact || hits[0];
      if (pick) location.href = playerHref(pick.name);
    }

    load().then(function (j) {
      ratings = j;
    }).catch(function () {
      ratings = { players: [] };
    });

    input.addEventListener("focus", renderList);
    input.addEventListener("input", renderList);
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        goFirst();
      }
      if (e.key === "Escape") list.classList.remove("on");
    });
    document.addEventListener("click", function (e) {
      if (!e.target.closest("#bwHubSearch")) list.classList.remove("on");
    });
  }

  function bootHistoryScroll() {
    var pill = document.querySelector('.bw-stat[href="#event-history"]');
    var target = $("event-history");
    if (!pill || !target) return;
    pill.addEventListener("click", function (e) {
      e.preventDefault();
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      if (history.replaceState) history.replaceState(null, "", "#event-history");
    });
  }

  function boot() {
    bootSearch();
    bootHistoryScroll();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
