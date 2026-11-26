/* adda&co. — interactions
   Nav, open/closed status, scroll reveals, specials rail, menu filtering,
   gallery lightbox, reservation validation, newsletter, stat counters. */
(function () {
  "use strict";

  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function esc(str) {
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /* ---------------------------------------------------------------- Nav */
  var nav = $("#nav");
  function onScroll() {
    if (!nav) return;
    nav.classList.toggle("is-stuck", window.scrollY > 48);
  }
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  var burger = $("[data-burger]");
  var mobileMenu = $("[data-mobile-menu]");

  function setMenu(open) {
    if (!burger || !mobileMenu) return;
    burger.setAttribute("aria-expanded", open ? "true" : "false");
    burger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    mobileMenu.hidden = !open;
    document.body.classList.toggle("menu-open", open);
    document.body.style.overflow = open ? "hidden" : "";
  }

  if (burger && mobileMenu) {
    burger.addEventListener("click", function () {
      setMenu(burger.getAttribute("aria-expanded") !== "true");
    });
    $$("a", mobileMenu).forEach(function (a) {
      a.addEventListener("click", function () { setMenu(false); });
    });
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if (mobileMenu && !mobileMenu.hidden) { setMenu(false); burger.focus(); }
    }
  });

  /* ------------------------------------------------------- Open / closed */
  var statusEl = $("[data-status]");
  var statusText = $("[data-status-text]");

  function updateStatus() {
    if (!statusEl || !statusText) return;
    var now = new Date();
    var day = now.getDay(); // 0 Sun … 6 Sat
    var minutes = now.getHours() * 60 + now.getMinutes();
    var openFrom = 11 * 60;
    var closesAt = day === 5 || day === 6 ? 24 * 60 + 30 : 23 * 60 + 30;
    var isOpen = minutes >= openFrom && minutes < closesAt && minutes < 24 * 60;

    if (isOpen) {
      statusEl.classList.remove("is-closed");
      statusText.textContent = day === 5 || day === 6 ? "Open till 12:30 am" : "Open till 11:30 pm";
    } else {
      statusEl.classList.add("is-closed");
      statusText.textContent = minutes < openFrom ? "Opens at 11 am" : "Closed · opens 11 am";
    }
  }
  updateStatus();
  window.setInterval(updateStatus, 60000);

  /* ------------------------------------------------------------ Reveals */
  var revealEls = $$("[data-reveal]");
  var byParent = new Map();
  revealEls.forEach(function (el) {
    var arr = byParent.get(el.parentElement) || [];
    arr.push(el);
    byParent.set(el.parentElement, arr);
  });
  byParent.forEach(function (arr) {
    arr.forEach(function (el, i) {
      el.style.setProperty("--d", Math.min(i, 6) * 70 + "ms");
    });
  });

  if (reduceMotion || !("IntersectionObserver" in window)) {
    revealEls.forEach(function (el) { el.classList.add("in"); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: "0px 0px -6% 0px", threshold: 0.12 });
    revealEls.forEach(function (el) { io.observe(el); });
  }

  /* ------------------------------------------------------- Specials rail */
  var rail = $("[data-rail]");
  if (rail) {
    var step = function () {
      var card = rail.querySelector(".card");
      return card ? card.getBoundingClientRect().width + 22 : 340;
    };
    var prev = $("[data-rail-prev]");
    var next = $("[data-rail-next]");
    if (prev) prev.addEventListener("click", function () { rail.scrollBy({ left: -step(), behavior: "smooth" }); });
    if (next) next.addEventListener("click", function () { rail.scrollBy({ left: step(), behavior: "smooth" }); });

    /* Drag with a mouse — touch already scrolls natively. */
    var down = false, startX = 0, startLeft = 0, moved = false;
    rail.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "mouse") return;
      down = true; moved = false;
      startX = e.clientX; startLeft = rail.scrollLeft;
      rail.style.scrollSnapType = "none";
      rail.style.cursor = "grabbing";
    });
    rail.addEventListener("pointermove", function (e) {
      if (!down) return;
      var dx = e.clientX - startX;
      if (Math.abs(dx) > 4) moved = true;
      rail.scrollLeft = startLeft - dx;
    });
    function endDrag() {
      if (!down) return;
      down = false;
      rail.style.scrollSnapType = "";
      rail.style.cursor = "";
    }
    rail.addEventListener("pointerup", endDrag);
    rail.addEventListener("pointerleave", endDrag);
    rail.addEventListener("click", function (e) { if (moved) { e.preventDefault(); moved = false; } }, true);
  }

  /* ------------------------------------------------------------- Gallery */
  var gallery = $("[data-gallery]");
  var lightbox = $("[data-lightbox]");
  var lbImg = $("[data-lightbox-img]");
  var lbCount = $("[data-lightbox-count]");
  var lbTitle = $("[data-lightbox-title]");
  var lbSub = $("[data-lightbox-sub]");
  var lbStrip = $("[data-lightbox-strip]");
  var galleryPhotos = [];
  var photos = [];
  var current = 0;
  var lastFocus = null;

  function photoFrom(el) {
    return {
      src: el.getAttribute("data-zoom"),
      alt: el.getAttribute("data-zoom-alt") || "",
      title: el.getAttribute("data-zoom-title") || el.getAttribute("data-zoom-alt") || "",
      sub: el.getAttribute("data-zoom-sub") || ""
    };
  }

  if (gallery) {
    galleryPhotos = $$(".gal", gallery).map(function (btn) {
      var img = btn.querySelector("img");
      return {
        src: img.getAttribute("src"),
        alt: img.getAttribute("alt"),
        title: img.getAttribute("alt"),
        sub: "The room"
      };
    });
    photos = galleryPhotos;
  }

  function buildStrip() {
    if (!lbStrip) return;
    lbStrip.replaceChildren();
    if (photos.length < 2) return;
    photos.forEach(function (photo, i) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lightbox__thumb";
      btn.setAttribute("aria-label", "Photo " + (i + 1) + (photo.title ? ": " + photo.title : ""));
      var thumb = document.createElement("img");
      thumb.src = photo.src;
      thumb.alt = "";
      thumb.loading = "lazy";
      btn.append(thumb);
      btn.addEventListener("click", function () { showPhoto(i); });
      lbStrip.append(btn);
    });
  }

  function showPhoto(i) {
    if (!photos.length || !lbImg) return;
    current = (i + photos.length) % photos.length;
    var photo = photos[current];
    lbImg.src = photo.src;
    lbImg.alt = photo.alt;
    if (lbTitle) lbTitle.textContent = photo.title || "";
    if (lbSub) {
      lbSub.textContent = photo.sub || "";
      lbSub.hidden = !photo.sub;
    }
    if (lbCount) lbCount.textContent = (current + 1) + " / " + photos.length;
    if (lbStrip) {
      $$(".lightbox__thumb", lbStrip).forEach(function (btn, n) {
        btn.classList.toggle("is-on", n === current);
        if (n === current) btn.scrollIntoView({ block: "nearest", inline: "center" });
      });
    }
  }

  function openLightbox(i, list) {
    if (!lightbox) return;
    photos = (list && list.length) ? list : galleryPhotos;
    lightbox.classList.toggle("is-single", photos.length < 2);
    lastFocus = document.activeElement;
    buildStrip();
    showPhoto(i);
    lightbox.hidden = false;
    document.body.style.overflow = "hidden";
    var closeBtn = $("[data-lightbox-close]");
    if (closeBtn) closeBtn.focus();
  }

  function closeLightbox() {
    if (!lightbox) return;
    lightbox.hidden = true;
    document.body.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  $$(".gal").forEach(function (btn, i) {
    btn.addEventListener("click", function () { openLightbox(i); });
  });

  /* Any food photo opens enlarged. Inside the menu, the whole section comes with
     it so people can flip from dish to dish without closing the viewer. */
  document.addEventListener("click", function (e) {
    var zoom = e.target.closest("[data-zoom]");
    if (!zoom) return;
    var section = zoom.closest("#menuList");
    if (section) {
      var peers = $$("[data-zoom]", section);
      var at = peers.indexOf(zoom);
      openLightbox(at < 0 ? 0 : at, peers.map(photoFrom));
      return;
    }
    openLightbox(0, [photoFrom(zoom)]);
  });

  if (lightbox) {
    $("[data-lightbox-close]").addEventListener("click", closeLightbox);
    $("[data-lightbox-prev]").addEventListener("click", function () { showPhoto(current - 1); });
    $("[data-lightbox-next]").addEventListener("click", function () { showPhoto(current + 1); });
    lightbox.addEventListener("click", function (e) { if (e.target === lightbox) closeLightbox(); });
    document.addEventListener("keydown", function (e) {
      if (lightbox.hidden) return;
      if (e.key === "Escape") closeLightbox();
      if (e.key === "ArrowRight") showPhoto(current + 1);
      if (e.key === "ArrowLeft") showPhoto(current - 1);
    });
  }

  /* ---------------------------------------------------------------- Menu */
  var tabs = $("[data-tabs]");
  var list = $("#menuList");
  var title = $("#menuTitle");
  var count = $("#menuCount");
  var noteEl = $("#menuNote");
  var emptyEl = $("#menuEmpty");
  var searchInput = $("#menuSearch");
  var vegInput = $("#vegOnly");
  var data = window.MENU ? window.MENU.categories : [];
  var state = { cat: data.length ? data[0].id : "", q: "", veg: false };

  function slug(name) {
    return String(name).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }

  function hashStr(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 9973;
    return h;
  }

  var PREP = {
    starters: [12, 18], sizzlers: [20, 26], momos: [12, 18], pizza: [18, 24], rolls: [8, 14],
    asian: [14, 20], indian: [18, 25], desserts: [8, 14], hot: [5, 8], cold: [5, 8],
    boba: [4, 7], combos: [15, 20]
  };
  var KCAL = {
    starters: [240, 380], sizzlers: [520, 820], momos: [220, 340], pizza: [380, 520], rolls: [280, 450],
    asian: [320, 520], indian: [420, 620], desserts: [320, 520], hot: [90, 220], cold: [180, 320],
    boba: [220, 380], combos: [600, 1200]
  };

  function pick(range, seed) {
    return range[0] + (seed % (range[1] - range[0] + 1));
  }

  function itemHTML(item, catId) {
    var seed = hashStr(item.n);
    var prep = item.prep != null ? item.prep : pick(PREP[catId] || [10, 20], seed);
    var kcal = item.kcal != null ? item.kcal : pick(KCAL[catId] || [200, 400], Math.floor(seed / 7));
    var serves = item.serves != null ? item.serves
      : (/for 2|for two|party box|duo|date night/i.test(item.n) ? 2 : 1);
    var reviews = item.reviews != null ? item.reviews : 60 + ((seed * 7) % 420);
    var src = item.img || ("assets/img/menu/" + slug(item.n) + ".jpg");
    var soldOut = Boolean(item.soldOut);

    var mark = item.veg === true
      ? '<span class="item__mark veg" role="img" aria-label="Vegetarian"></span>'
      : item.veg === false
        ? '<span class="item__mark nonveg" role="img" aria-label="Non-vegetarian"></span>'
        : '<span class="item__mark" aria-hidden="true"></span>';

    var badges = "";
    if (item.star) badges += '<span class="badge">Bestseller</span>';
    if (item.isNew) badges += '<span class="badge badge--new">New</span>';
    if (item.vegan) badges += '<span class="badge badge--plain">Vegan</span>';
    if (soldOut) badges += '<span class="badge badge--sold">Sold out</span>';

    var spice = "";
    if (item.spice) {
      var label = ["", "Mild", "Medium", "Hot"][item.spice] || "Spicy";
      spice = '<span class="item__spice" role="img" aria-label="' + label + ' heat"><span aria-hidden="true">' +
        new Array(item.spice + 1).join("🌶") + "</span></span>";
    }

    return '<li class="item' + (soldOut ? " is-soldout" : "") + '">' +
      '<button class="item__thumb" type="button" data-zoom="' + src + '" data-zoom-alt="' + esc(item.n) +
      '" data-zoom-title="' + esc(item.n) +
      '" data-zoom-sub="₹' + item.p + ' · ★ ' + item.r.toFixed(1) + " (" + reviews + ' reviews)"' +
      ' aria-label="Open a larger photo of ' + esc(item.n) + '">' +
      '<img src="' + src + '" alt="' + esc(item.n) + '" width="96" height="96" loading="lazy" decoding="async">' +
      mark +
      "</button>" +
      '<div class="item__main"><h4>' + esc(item.n) + badges + spice + "</h4>" +
      '<p>' + esc(item.d) + "</p>" +
      '<p class="item__meta"><span>~' + kcal + ' kcal</span><i>·</i><span>' + prep + ' min</span>' +
      '<i class="meta-serves">·</i><span class="meta-serves">serves ' + serves + "</span></p></div>" +
      '<div class="item__side"><span class="item__rating">' + item.r.toFixed(1) + " <em>(" + reviews + ")</em></span>" +
      '<span class="item__price">₹' + item.p + "</span></div>" +
      "</li>";
  }

  function paintTitle(text, sub) {
    if (title) title.textContent = text;
    if (noteEl) { noteEl.textContent = sub || ""; noteEl.hidden = !sub; }
  }

  function render() {
    if (!list) return;
    var q = state.q.trim().toLowerCase();

    if (q) {
      var hits = [];
      data.forEach(function (cat) {
        cat.items.forEach(function (item) {
          if (item.hidden) return;
          if (item.veg === false && state.veg) return;
          if ((item.n + " " + item.d).toLowerCase().indexOf(q) !== -1) hits.push({ item: item, cat: cat.id });
        });
      });
      paintTitle("Results for “" + state.q.trim() + "”");
      list.innerHTML = hits.map(function (hit) { return itemHTML(hit.item, hit.cat); }).join("");
      if (count) count.textContent = hits.length + (hits.length === 1 ? " dish" : " dishes");
      if (emptyEl) emptyEl.hidden = hits.length !== 0;
    } else {
      var cat = data.filter(function (c) { return c.id === state.cat; })[0] || data[0];
      if (!cat) return;
      var items = cat.items.filter(function (i) {
        if (i.hidden) return false;
        return state.veg ? i.veg !== false : true;
      });
      paintTitle(cat.name, cat.note);
      list.innerHTML = items.map(function (item) { return itemHTML(item, cat.id); }).join("");
      if (count) count.textContent = items.length + (items.length === 1 ? " dish" : " dishes");
      if (emptyEl) {
        emptyEl.hidden = items.length !== 0;
        emptyEl.textContent = "Nothing in this section is veg — try another section, or turn the veg filter off.";
      }
    }
  }

  var shortNames = {
    starters: "Starters", sizzlers: "Sizzlers", momos: "Momos", pizza: "Pizza & pasta",
    rolls: "Rolls & wraps", asian: "Asian", indian: "Indian mains", desserts: "Desserts",
    hot: "Hot drinks", cold: "Cold drinks", boba: "Boba", combos: "Combos"
  };

  if (tabs && data.length) {
    tabs.innerHTML = data.map(function (cat, i) {
      return '<button class="tab" type="button" data-cat="' + cat.id + '" aria-pressed="' +
        (i === 0 ? "true" : "false") + '">' + esc(shortNames[cat.id] || cat.name) + "</button>";
    }).join("");

    tabs.addEventListener("click", function (e) {
      var btn = e.target.closest(".tab");
      if (!btn) return;
      state.cat = btn.getAttribute("data-cat");
      if (searchInput) searchInput.value = "";
      state.q = "";
      $$(".tab", tabs).forEach(function (t) {
        t.setAttribute("aria-pressed", t === btn ? "true" : "false");
      });
      btn.scrollIntoView({ inline: "center", block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
      render();
    });
  }

  if (searchInput) {
    searchInput.addEventListener("input", function () {
      state.q = searchInput.value;
      render();
    });
  }

  if (vegInput) {
    vegInput.addEventListener("change", function () {
      state.veg = vegInput.checked;
      render();
    });
  }

 render();

  function applySettings(settingsObj) {
    var settings = settingsObj || (window.MENU && window.MENU.settings) || {};
    $$("[data-setting]").forEach(function (node) {
      var key = node.getAttribute("data-setting");
      if (key === "avgForTwo" && settings.avgForTwo != null) {
        node.textContent = "₹" + Number(settings.avgForTwo).toLocaleString("en-IN");
      }
      if (key === "gst" && settings.gstPercent != null) {
        node.textContent = settings.gstPercent + "%";
      }
      if (key === "offers" && settings.offersStrip) {
        node.textContent = settings.offersStrip;
      }
    });
  }

  function syncSpecials() {
    $$("[data-special]").forEach(function (card) {
      var wanted = card.getAttribute("data-special");
      var found = null;
      data.forEach(function (cat) {
        cat.items.forEach(function (item) { if (slug(item.n) === wanted) found = item; });
      });
      if (!found) return;
      var price = card.querySelector(".price");
      var img = card.querySelector(".card__media img");
      var rating = card.querySelector(".rating");
      if (price) price.textContent = "₹" + found.p;
      if (img && found.img) img.src = found.img;
      if (rating) rating.textContent = Number(found.r).toFixed(1);

      var media = card.querySelector(".card__media");
      var heading = card.querySelector("h3");
      var name = heading ? heading.textContent : found.n;
      if (media && img && !media.querySelector(".card__zoom")) {
        var zoomBtn = document.createElement("button");
        zoomBtn.type = "button";
        zoomBtn.className = "card__zoom";
        zoomBtn.setAttribute("data-zoom", found.img || img.getAttribute("src"));
        zoomBtn.setAttribute("data-zoom-alt", name);
        zoomBtn.setAttribute("data-zoom-title", name);
        zoomBtn.setAttribute("data-zoom-sub", "₹" + found.p + " · ★ " + Number(found.r).toFixed(1));
        zoomBtn.setAttribute("aria-label", "Enlarge the photo of " + name);
        zoomBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 1H1v5M10 15h5v-5M15 6V1h-5M1 10v5h5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
        media.append(zoomBtn);
      }
    });
  }

  function syncLiveMenu() {
    fetch("/api/menu", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (live) {
        if (!live || !Array.isArray(live.categories)) return;
        window.MENU = live;
        data = live.categories;
        if (!data.some(function (c) { return c.id === state.cat; }) && data.length) {
          state.cat = data[0].id;
        }
        render();
        applySettings(live.settings);
        syncSpecials();
      })
      .catch(function () {});
  }

  applySettings();
  syncSpecials();
  syncLiveMenu();

  /* ------------------------------------------------------------- Booking */
  var form = $("#bookingForm");
  var done = $("#bookingDone");
  var summary = $("#bookingSummary");
  var resetBtn = $("#bookingReset");
  var dateInput = $("#bdate");

  if (dateInput) {
    var today = new Date();
    var iso = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    dateInput.min = iso;
  }

  function setError(name, msg) {
    var field = form.querySelector('[name="' + name + '"]');
    var box = form.querySelector('[data-err="' + name + '"]');
    if (field) field.setAttribute("aria-invalid", msg ? "true" : "false");
    if (box) box.textContent = msg || "";
  }

  if (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var f = form.elements;
      var nameEl = f.namedItem("name");
      var phoneEl = f.namedItem("phone");
      var dateEl = f.namedItem("date");
      var timeEl = f.namedItem("time");
      var guestsEl = f.namedItem("guests");
      var name = nameEl.value.trim();
      var phone = phoneEl.value.replace(/[\s-]/g, "").replace(/^\+?91/, "");
      var date = dateEl.value;
      var time = timeEl.value;
      var ok = true;

      if (!name) { setError("name", "We need a name for the table."); ok = false; }
      else setError("name", "");

      if (!/^[6-9]\d{9}$/.test(phone)) { setError("phone", "That doesn't look like a 10-digit mobile number."); ok = false; }
      else setError("phone", "");

      if (!date) { setError("date", "Pick a date."); ok = false; }
      else if (dateInput.min && date < dateInput.min) { setError("date", "That date has gone — pick today or later."); ok = false; }
      else setError("date", "");

      if (!time) { setError("time", "Pick a time."); ok = false; }
      else setError("time", "");

      if (!ok) {
        var firstBad = form.querySelector('[aria-invalid="true"]');
        if (firstBad) firstBad.focus();
        return;
      }

      var nice = new Date(date + "T00:00:00").toLocaleDateString("en-GB", {
        weekday: "short", day: "numeric", month: "short"
      });

      if (summary) {
        summary.textContent = "Table for " + guestsEl.value.replace(" guests", "").replace(" guest", "") +
          " on " + nice + " at " + time + ". We'll confirm on WhatsApp within ten minutes — " +
          "if the kitchen's in a rush, allow a little longer.";
      }
      form.hidden = true;
      if (done) {
        done.hidden = false;
        var h = done.querySelector("h3");
        if (h) h.setAttribute("tabindex", "-1");
        if (h) h.focus();
      }
    });

    $$("input, select, textarea", form).forEach(function (el) {
      el.addEventListener("input", function () {
        if (el.getAttribute("aria-invalid") === "true") setError(el.name, "");
      });
    });

    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        form.reset();
        done.hidden = true;
        form.hidden = false;
        ["name", "phone", "date", "time"].forEach(function (n) { setError(n, ""); });
        form.elements.namedItem("name").focus();
      });
    }
  }

  /* --------------------------------------------------------- Newsletter */
  var news = $("#newsForm");
  var newsMsg = $("#newsMsg");
  if (news) {
    news.addEventListener("submit", function (e) {
      e.preventDefault();
      var val = news.querySelector("input").value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val)) {
        if (newsMsg) { newsMsg.style.color = "#e9a48c"; newsMsg.textContent = "Check that email address?"; }
        return;
      }
      if (newsMsg) {
        newsMsg.style.color = "";
        newsMsg.textContent = "You're on the list. First note at the start of next month.";
      }
      news.reset();
    });
  }

  /* ------------------------------------------------------ Stat counters */
  var counters = $$("[data-count]");
  function runCounter(el) {
    var target = parseInt(el.getAttribute("data-count"), 10) || 0;
    if (reduceMotion) { el.textContent = target.toLocaleString("en-IN"); return; }
    var start = performance.now();
    var dur = 1500;
    function tick(now) {
      var t = Math.min((now - start) / dur, 1);
      var eased = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(target * eased).toLocaleString("en-IN");
      if (t < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  if (counters.length && "IntersectionObserver" in window) {
    var cio = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          runCounter(entry.target);
          cio.unobserve(entry.target);
        }
      });
    }, { threshold: 0.6 });
    counters.forEach(function (el) { cio.observe(el); });
  } else {
    counters.forEach(runCounter);
  }

  /* ---------------------------------------------- Menu note (a11y title) */
  if (searchInput) {
    searchInput.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        searchInput.value = "";
        state.q = "";
        render();
        searchInput.blur();
      }
    });
  }
})();
