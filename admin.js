/* adda&co. — menu admin client.
   Talks to server.js: /api/session, /api/login, /api/menu (GET/PUT), /api/upload. */
(function () {
  "use strict";

  var $ = function (sel) { return document.querySelector(sel); };

  var state = {
    menu: null,
    mode: "item", // item | cat | settings
    catId: null,
    idx: 0,
    filter: "",
    dirty: false,
    uploading: false
  };

  var SITE_NOTE = "Saved. Reload the site tab to see it.";

  /* ------------------------------------------------------------- helpers */

  function slug(value) {
    return String(value).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }

  function money(n) {
    return "₹" + Number(n || 0).toLocaleString("en-IN");
  }

  function toast(message, bad) {
    var box = $("#toast");
    box.textContent = message;
    box.classList.toggle("is-bad", Boolean(bad));
    box.classList.add("is-on");
    window.clearTimeout(toast._t);
    toast._t = window.setTimeout(function () { box.classList.remove("is-on"); }, 3200);
  }

  async function api(path, options) {
    var res = await fetch(path, Object.assign({ credentials: "same-origin" }, options || {}));
    if (res.status === 401) {
      showLogin();
      throw new Error("Signed out");
    }
    var data = null;
    try { data = await res.json(); } catch (err) { data = null; }
    if (!res.ok) throw new Error((data && data.error) || "Request failed");
    return data;
  }

  function setDirty(value) {
    state.dirty = value;
    var wrap = $("#stateWrap");
    wrap.classList.toggle("is-dirty", value);
    $("#stateText").textContent = value ? "Unsaved changes" : "Saved";
    $("#saveBtn").disabled = !value;
  }

  /* --------------------------------------------------------------- login */

  function showLogin() {
    $("#login").hidden = false;
    $("#app").hidden = true;
    var pw = $("#pw");
    if (pw) pw.value = "";
    var user = $("#user");
    if (user) user.focus();
  }

  function showApp() {
    $("#login").hidden = true;
    $("#app").hidden = false;
  }

  $("#loginForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var err = $("#loginErr");
    err.textContent = "";
    var button = $("#loginBtn");
    button.disabled = true;
    try {
      await api("/api/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ user: $("#user").value, password: $("#pw").value })
      });
      await boot();
    } catch (error) {
      err.textContent = error.message === "Signed out" ? "Wrong username or password." : error.message;
    } finally {
      button.disabled = false;
    }
  });

  $("#logoutBtn").addEventListener("click", async function () {
    if (state.dirty && !window.confirm("You have unsaved changes. Log out anyway?")) return;
    try { await api("/api/logout", { method: "POST" }); } catch (err) { /* ignore */ }
    state.dirty = false;
    showLogin();
  });

  /* ---------------------------------------------------------------- boot */

  async function boot() {
    var session = await api("/api/session");
    if (!session.authed) { showLogin(); return; }
    var menu = await api("/api/menu");
    state.menu = menu;
    state.mode = "item";
    state.catId = menu.categories.length ? menu.categories[0].id : null;
    state.idx = 0;
    state.filter = "";
    $("#itemSearch").value = "";
    setDirty(false);
    showApp();
    renderAll();
  }

  /* --------------------------------------------------------------- stats */

  function renderStats() {
    var items = [];
    state.menu.categories.forEach(function (c) { c.items.forEach(function (i) { items.push(i); }); });
    var visible = items.filter(function (i) { return !i.hidden; });
    var sold = visible.filter(function (i) { return i.soldOut; });
    var avg = visible.length ? Math.round(visible.reduce(function (n, i) { return n + Number(i.p || 0); }, 0) / visible.length) : 0;

    var box = $("#stats");
    box.replaceChildren();
    [
      [items.length, "dishes"],
      [visible.length - sold.length, "live on the site"],
      [sold.length, "sold out"],
      [money(avg), "average price"]
    ].forEach(function (pair) {
      var cell = document.createElement("div");
      cell.className = "stat";
      var b = document.createElement("b");
      b.textContent = pair[0];
      var s = document.createElement("span");
      s.textContent = pair[1];
      cell.append(b, s);
      box.append(cell);
    });
  }

  /* ---------------------------------------------------------------- cats */

  function renderCats() {
    var box = $("#cats");
    box.replaceChildren();
    state.menu.categories.forEach(function (cat) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cat";
      btn.textContent = cat.name;
      btn.setAttribute("aria-pressed", String(state.mode !== "settings" && cat.id === state.catId));
      btn.addEventListener("click", function () {
        state.catId = cat.id;
        state.filter = "";
        $("#itemSearch").value = "";
        if (cat.items.length) selectItem(cat.id, 0);
        else selectCat(cat.id);
      });
      box.append(btn);
    });
  }

  /* ---------------------------------------------------------------- list */

  function currentCat() {
    return state.menu.categories.find(function (c) { return c.id === state.catId; }) || null;
  }

  function matches(item, query) {
    return (item.n + " " + item.d).toLowerCase().indexOf(query) !== -1;
  }

  function rowsForView() {
    var query = state.filter.trim().toLowerCase();
    if (query) {
      var hits = [];
      state.menu.categories.forEach(function (cat) {
        cat.items.forEach(function (item, idx) {
          if (matches(item, query)) hits.push({ cat: cat, item: item, idx: idx });
        });
      });
      return hits;
    }
    var cat = currentCat();
    if (!cat) return [];
    return cat.items.map(function (item, idx) { return { cat: cat, item: item, idx: idx }; });
  }

  function renderList() {
    var box = $("#list");
    box.replaceChildren();
    var rows = rowsForView();
    var query = state.filter.trim().toLowerCase();

    if (!rows.length) {
      var empty = document.createElement("p");
      empty.className = "hint";
      empty.style.padding = "18px 16px";
      empty.textContent = query ? "No dish matches that search." : "This section is empty. Add a dish to get started.";
      box.append(empty);
      return;
    }

    rows.forEach(function (entry) {
      var item = entry.item;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "row" + (item.hidden || item.soldOut ? " is-off" : "");
      btn.setAttribute("aria-current", String(state.mode === "item" && entry.cat.id === state.catId && entry.idx === state.idx && !query));

      var img = document.createElement("img");
      img.className = "row__thumb";
      img.alt = "";
      img.loading = "lazy";
      img.src = item.img || "assets/img/menu/placeholder.jpg";
      img.addEventListener("error", function () { img.style.visibility = "hidden"; });

      var text = document.createElement("span");
      var name = document.createElement("span");
      name.className = "row__name";
      name.textContent = item.n;
      var meta = document.createElement("span");
      meta.className = "row__meta";
      var bits = [query ? entry.cat.name : (item.veg === true ? "Veg" : item.veg === false ? "Non-veg" : ""), "★ " + Number(item.r).toFixed(1)];
      if (item.soldOut) bits.push("Sold out");
      if (item.hidden) bits.push("Hidden");
      meta.textContent = bits.filter(Boolean).join(" · ");
      text.append(name, meta);

      var price = document.createElement("span");
      price.className = "row__price";
      price.textContent = money(item.p);

      btn.append(img, text, price);
      btn.addEventListener("click", function () { selectItem(entry.cat.id, entry.idx); });
      box.append(btn);
    });
  }

  /* -------------------------------------------------------------- select */

  function selectItem(catId, idx) {
    state.mode = "item";
    state.catId = catId;
    state.idx = idx;
    state.filter = "";
    $("#itemSearch").value = "";
    renderAll();
  }

  function selectCat(catId) {
    state.mode = "cat";
    state.catId = catId;
    renderAll();
  }

  function selectSettings() {
    state.mode = "settings";
    renderAll();
  }

  function fillItem(item) {
    $("#fName").value = item.n || "";
    $("#fDesc").value = item.d || "";
    $("#fPrice").value = item.p == null ? 0 : item.p;
    $("#fRating").value = item.r == null ? 4.5 : item.r;
    $("#fReviews").value = item.reviews == null ? 0 : item.reviews;
    $("#fDiet").value = item.veg === true ? "veg" : item.veg === false ? "nonveg" : "none";
    $("#fSpice").value = String(item.spice || 0);
    $("#fPrep").value = item.prep == null ? 10 : item.prep;
    $("#fKcal").value = item.kcal == null ? 300 : item.kcal;
    $("#fServes").value = item.serves == null ? 1 : item.serves;
    $("#fStar").checked = Boolean(item.star);
    $("#fNew").checked = Boolean(item.isNew);
    $("#fVegan").checked = Boolean(item.vegan);
    $("#fSold").checked = Boolean(item.soldOut);
    $("#fHidden").checked = Boolean(item.hidden);
    $("#fImg").value = item.img || "";

    var img = $("#photoImg");
    var empty = $("#photoEmpty");
    if (item.img) {
      img.hidden = false;
      empty.hidden = true;
      img.onerror = function () { img.hidden = true; empty.hidden = false; };
      img.src = item.img + "?v=" + Date.now();
    } else {
      img.hidden = true;
      empty.hidden = false;
    }
  }

  function renderEditor() {
    var itemForm = $("#itemForm");
    var catForm = $("#catForm");
    var setForm = $("#setForm");
    var placeholder = $("#placeholder");
    itemForm.hidden = true;
    catForm.hidden = true;
    setForm.hidden = true;
    placeholder.hidden = true;

    if (state.mode === "settings") {
      setForm.hidden = false;
      var s = state.menu.settings || {};
      $("#sAvg").value = s.avgForTwo == null ? 800 : s.avgForTwo;
      $("#sGst").value = s.gstPercent == null ? 5 : s.gstPercent;
      $("#sOffers").value = s.offersStrip || "";
      return;
    }

    var cat = currentCat();
    if (!cat) { placeholder.hidden = false; return; }

    if (state.mode === "cat") {
      catForm.hidden = false;
      $("#catHeading").textContent = cat.name;
      $("#cName").value = cat.name;
      $("#cNote").value = cat.note || "";
      $("#cId").textContent = cat.id;
      $("#cCount").textContent = cat.items.length + (cat.items.length === 1 ? " dish" : " dishes");
      return;
    }

    var item = cat.items[state.idx];
    if (!item) { placeholder.hidden = false; return; }
    itemForm.hidden = false;
    $("#itemCrumb").textContent = cat.name;
    $("#itemHeading").textContent = item.n || "Dish";
    fillItem(item);
  }

  function renderAll() {
    renderStats();
    renderCats();
    renderList();
    renderEditor();
  }

  /* --------------------------------------------------------------- edits */

  function touchItem(updateList) {
    if (updateList) { renderList(); renderStats(); renderCats(); }
    setDirty(true);
  }

  function bindText(id, key, list) {
    var input = $(id);
    input.addEventListener("input", function () {
      var item = selectedItem();
      if (!item) return;
      item[key] = input.value;
      if (id === "#fName") $("#itemHeading").textContent = input.value || "Dish";
      touchItem(false);
    });
    input.addEventListener("change", function () {
      if (list) touchItem(true);
    });
  }

  function bindNumber(id, key, transform) {
    $(id).addEventListener("input", function () {
      var item = selectedItem();
      if (!item) return;
      var value = Number($(id).value);
      if (!Number.isFinite(value)) return;
      item[key] = transform ? transform(value) : value;
      touchItem(false);
    });
    $(id).addEventListener("change", function () { touchItem(true); });
  }

  function bindToggle(id, key) {
    $(id).addEventListener("change", function () {
      var item = selectedItem();
      if (!item) return;
      item[key] = $(id).checked;
      touchItem(true);
    });
  }

  function selectedItem() {
    var cat = currentCat();
    return cat ? cat.items[state.idx] : null;
  }

  bindText("#fName", "n", true);
  bindText("#fDesc", "d", false);
  bindNumber("#fPrice", "p", function (v) { return Math.max(0, Math.round(v)); });
  bindNumber("#fRating", "r", function (v) { return Math.min(5, Math.max(0, Math.round(v * 10) / 10)); });
  bindNumber("#fReviews", "reviews", function (v) { return Math.max(0, Math.round(v)); });
  bindNumber("#fPrep", "prep", function (v) { return Math.max(0, Math.round(v)); });
  bindNumber("#fKcal", "kcal", function (v) { return Math.max(0, Math.round(v)); });
  bindNumber("#fServes", "serves", function (v) { return Math.max(1, Math.round(v)); });
  bindToggle("#fStar", "star");
  bindToggle("#fNew", "isNew");
  bindToggle("#fVegan", "vegan");
  bindToggle("#fSold", "soldOut");
  bindToggle("#fHidden", "hidden");

  $("#fDiet").addEventListener("change", function () {
    var item = selectedItem();
    if (!item) return;
    var v = $("#fDiet").value;
    item.veg = v === "veg" ? true : v === "nonveg" ? false : null;
    touchItem(true);
  });

  $("#fSpice").addEventListener("change", function () {
    var item = selectedItem();
    if (!item) return;
    item.spice = Number($("#fSpice").value);
    touchItem(true);
  });

  $("#fImg").addEventListener("change", function () {
    var item = selectedItem();
    if (!item) return;
    item.img = $("#fImg").value.trim();
    touchItem(true);
    renderEditor();
  });

  /* -------------------------------------------------------------- upload */

  $("#photoFile").addEventListener("change", async function (e) {
    var file = e.target.files && e.target.files[0];
    var item = selectedItem();
    if (!file || !item) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      toast("Use a JPG, PNG or WebP image.", true);
      return;
    }
    var hint = $("#uploadHint");
    hint.textContent = "Uploading…";
    try {
      var res = await fetch("/api/upload?name=" + encodeURIComponent(slug(item.n)), {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": file.type, "x-requested-with": "adda-admin" },
        body: file
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(data.error || "Upload failed");
      item.img = data.path;
      $("#fImg").value = data.path;
      touchItem(true);
      renderEditor();
      hint.textContent = "Photo replaced. Saved into assets/img/menu/.";
      toast("Photo uploaded. Save changes to publish it.");
    } catch (error) {
      hint.textContent = "JPG, PNG or WebP up to 8 MB.";
      toast(error.message, true);
    } finally {
      e.target.value = "";
    }
  });

  /* ---------------------------------------------------- add / delete dish */

  $("#addItem").addEventListener("click", function () {
    var cat = currentCat() || state.menu.categories[0];
    if (!cat) {
      toast("Create a section first.", true);
      return;
    }
    var item = {
      n: "New dish", d: "", p: 0, r: 4.5, reviews: 0,
      veg: true, spice: 0, star: false, isNew: true, vegan: false,
      soldOut: false, hidden: true, prep: 10, kcal: 300, serves: 1,
      img: "assets/img/menu/new-dish.jpg"
    };
    cat.items.push(item);
    state.catId = cat.id;
    state.mode = "item";
    state.idx = cat.items.length - 1;
    renderAll();
    setDirty(true);
    $("#fName").focus();
    $("#fName").select();
    toast("New dish added — hidden from the site until you unhide it.");
  });

  $("#deleteItem").addEventListener("click", function () {
    var cat = currentCat();
    var item = selectedItem();
    if (!cat || !item) return;
    if (!window.confirm("Delete “" + item.n + "” from " + cat.name + "?")) return;
    cat.items.splice(state.idx, 1);
    state.idx = Math.max(0, state.idx - 1);
    renderAll();
    setDirty(true);
    toast("Dish deleted.");
  });

  /* ---------------------------------------------------- category editing */

  $("#cName").addEventListener("input", function () {
    var cat = currentCat();
    if (!cat) return;
    cat.name = $("#cName").value;
    $("#catHeading").textContent = cat.name || "Section";
    renderCats();
    setDirty(true);
  });

  $("#cNote").addEventListener("input", function () {
    var cat = currentCat();
    if (!cat) return;
    cat.note = $("#cNote").value;
    setDirty(true);
  });

  $("#catSettings").addEventListener("click", function () {
    if (state.catId) selectCat(state.catId);
    else selectSettings();
  });

  $("#openSettings").addEventListener("click", selectSettings);

  $("#deleteCat").addEventListener("click", function () {
    var cat = currentCat();
    if (!cat) return;
    if (!window.confirm("Delete the whole “" + cat.name + "” section and its " + cat.items.length + " dishes?")) return;
    var at = state.menu.categories.findIndex(function (c) { return c.id === cat.id; });
    state.menu.categories.splice(at, 1);
    state.catId = state.menu.categories.length ? state.menu.categories[0].id : null;
    state.mode = "item";
    state.idx = 0;
    renderAll();
    setDirty(true);
    toast("Section deleted.");
  });

  /* ------------------------------------------------------------- settings */

  $("#sAvg").addEventListener("input", function () {
    state.menu.settings.avgForTwo = Math.max(0, Math.round(Number($("#sAvg").value) || 0));
    setDirty(true);
  });
  $("#sGst").addEventListener("input", function () {
    state.menu.settings.gstPercent = Math.max(0, Number($("#sGst").value) || 0);
    setDirty(true);
  });
  $("#sOffers").addEventListener("input", function () {
    state.menu.settings.offersStrip = $("#sOffers").value;
    setDirty(true);
  });

  /* --------------------------------------------------------------- search */

  $("#itemSearch").addEventListener("input", function () {
    state.filter = $("#itemSearch").value;
    renderList();
  });

  /* ----------------------------------------------------------------- save */

  async function save() {
    if (!state.menu) return;
    var btn = $("#saveBtn");
    btn.disabled = true;
    btn.textContent = "Saving…";
    try {
      await api("/api/menu", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-requested-with": "adda-admin" },
        body: JSON.stringify(state.menu)
      });
      setDirty(false);
      renderAll();
      toast(SITE_NOTE);
    } catch (error) {
      setDirty(true);
      toast(error.message, true);
    } finally {
      btn.textContent = "Save changes";
      btn.disabled = !state.dirty;
    }
  }

  $("#saveBtn").addEventListener("click", save);

  document.addEventListener("keydown", function (e) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      save();
    }
  });

  /* --------------------------------------------------------------- export */

  $("#exportBtn").addEventListener("click", function () {
    var blob = new Blob([JSON.stringify(state.menu, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    var d = new Date();
    a.href = url;
    a.download = "menu-" + d.toISOString().slice(0, 10) + ".json";
    a.click();
    URL.revokeObjectURL(url);
    toast("Backup downloaded.");
  });

  /* ---------------------------------------------------------------- guard */

  window.addEventListener("beforeunload", function (e) {
    if (!state.dirty) return;
    e.preventDefault();
    e.returnValue = "";
  });

  /* ----------------------------------------------------------------- boot */

  boot().catch(function () { showLogin(); });
})();
