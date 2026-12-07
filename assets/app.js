/* Inventory Control Center - reads dashboard_data.json, renders KPIs, chart, table.
   Plant filter drives all three from one recompute. SAMPLE data only. */
(function () {
  "use strict";

  var MONTHS = ["2025-01","2025-02","2025-03","2025-04","2025-05","2025-06",
                "2025-07","2025-08","2025-09","2025-10","2025-11","2025-12"];
  var MONTH_LABELS = ["Jan","Feb","Mar","Apr","May","Jun",
                      "Jul","Aug","Sep","Oct","Nov","Dec"];

  /* v2: a row is flagged "Low stock" strictly below this many units.
     Named here so the badge, its tooltip and the footer count can never
     disagree about where the line is. */
  var LOW_STOCK_QTY = 50;

  var allRows = [];
  var sort = { key: "material", dir: 1 };

  var $ = function (id) { return document.getElementById(id); };

  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  function fmt(n) {
    return Math.round(n).toLocaleString("en-IN");
  }

  function fmtCompact(n) {
    if (n >= 10000000) return (n / 10000000).toFixed(2) + " Cr";
    if (n >= 100000) return (n / 100000).toFixed(2) + " L";
    return fmt(n);
  }

  function esc(s) {
    return String(s === undefined || s === null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* ---------- data ---------- */

  function load() {
    return fetch("dashboard_data.json", { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status + " fetching dashboard_data.json");
        return r.json();
      })
      .then(function (doc) {
        if (doc._sample !== true) {
          throw new Error("dashboard_data.json is not marked _sample:true - refusing to render.");
        }
        if (doc.display_banner) $("banner-note").textContent = doc.display_banner;
        allRows = (doc.rows || []).map(function (r) {
          return {
            material: r.material || "",
            material_desc: r.material_desc || "",
            plant: String(r.plant || ""),
            material_type: r.material_type || "",
            month: r.month || "",
            consumption_qty: num(r.consumption_qty),
            stock_qty: num(r.stock_qty),
            stock_value: num(r.stock_value),
            criticality: r.criticality || "none"
          };
        });
        if (!allRows.length) throw new Error("dashboard_data.json contains no rows.");
      });
  }

  /* ---------- filtering ---------- */

  function plantRows() {
    var p = $("plant-filter").value;
    if (p === "ALL") return allRows;
    return allRows.filter(function (r) { return r.plant === p; });
  }

  function searchRows(rows) {
    var q = $("search").value.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(function (r) {
      return (r.material + " " + r.material_desc + " " + r.plant + " " +
              r.material_type + " " + r.month + " " + r.criticality)
        .toLowerCase().indexOf(q) !== -1;
    });
  }

  /* ---------- KPIs ---------- */

  function renderKpis(rows) {
    /* An ACTIVE month is one in which something was actually issued.
       Months present in the data but with zero consumption are the
       non-moving / slow-moving signal, not denominator material: dividing
       by them understates the run rate of exactly the materials NMI/SMI
       is meant to catch. See issue #9. */
    var stock = 0, issued = 0, mats = {}, monthsPresent = {}, activeMonths = {};
    rows.forEach(function (r) {
      stock += r.stock_qty;
      issued += r.consumption_qty;
      mats[r.material] = true;
      if (r.month) {
        monthsPresent[r.month] = true;
        if (r.consumption_qty > 0) activeMonths[r.month] = true;
      }
    });
    var presentCount = Object.keys(monthsPresent).length;
    var activeCount = Object.keys(activeMonths).length;
    var matCount = Object.keys(mats).length;

    $("kpi-stock").textContent = fmt(stock);
    $("kpi-issued").textContent = fmt(issued);
    $("kpi-materials").textContent = fmt(matCount);
    /* No active month means no run rate exists - show the em dash rather
       than a zero or a NaN, both of which read as a measured figure. */
    $("kpi-avg").textContent = activeCount ? fmt(issued / activeCount) : "\u2014";

    $("kpi-stock-foot").textContent = "units on hand - " + fmtCompact(
      rows.reduce(function (a, r) { return a + r.stock_value; }, 0)) + " value";
    $("kpi-issued-foot").textContent = "units consumed across " + presentCount +
      (presentCount === 1 ? " month" : " months");
    $("kpi-materials-foot").textContent = "distinct codes in view";
    $("kpi-avg-foot").textContent = activeCount
      ? "units / active month - " + activeCount + " of " + presentCount + " months active"
      : "no consumption in view";
  }

  /* ---------- chart ---------- */

  function renderChart(rows) {
    var totals = {};
    MONTHS.forEach(function (m) { totals[m] = 0; });
    rows.forEach(function (r) {
      if (totals.hasOwnProperty(r.month)) totals[r.month] += r.consumption_qty;
    });
    var values = MONTHS.map(function (m) { return totals[m]; });
    var max = Math.max.apply(null, values.concat([1]));

    var W = 760, H = 260, padL = 44, padR = 12, padT = 18, padB = 34;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var slot = plotW / MONTHS.length;
    var barW = Math.max(10, slot * 0.58);

    var svg = ['<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet">'];

    [0, 0.5, 1].forEach(function (f) {
      var y = padT + plotH - f * plotH;
      svg.push('<line class="axis-line" x1="' + padL + '" y1="' + y.toFixed(1) +
               '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '"/>');
      svg.push('<text class="tick-label" x="' + (padL - 7) + '" y="' + (y + 3.5).toFixed(1) +
               '" text-anchor="end">' + fmt(max * f) + '</text>');
    });

    values.forEach(function (v, i) {
      var h = max > 0 ? (v / max) * plotH : 0;
      var x = padL + i * slot + (slot - barW) / 2;
      var y = padT + plotH - h;
      if (v > 0) {
        svg.push('<rect class="bar" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) +
                 '" width="' + barW.toFixed(1) + '" height="' + h.toFixed(1) +
                 '" rx="3"><title>' + MONTH_LABELS[i] + " 2025: " + fmt(v) +
                 ' issued</title></rect>');
        svg.push('<text class="bar-label" x="' + (x + barW / 2).toFixed(1) +
                 '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle">' + fmt(v) + '</text>');
      }
      svg.push('<text class="tick-label" x="' + (padL + i * slot + slot / 2).toFixed(1) +
               '" y="' + (H - 12) + '" text-anchor="middle">' + MONTH_LABELS[i] + '</text>');
    });

    svg.push("</svg>");
    $("chart").innerHTML = svg.join("");

    var p = $("plant-filter").value;
    $("chart-sub").textContent = (p === "ALL" ? "All plants" : "Plant " + p) +
      " - " + fmt(values.reduce(function (a, b) { return a + b; }, 0)) + " units issued";
  }

  /* ---------- table ---------- */

  function renderTable(rows) {
    var key = sort.key, dir = sort.dir;
    var th = document.querySelector('#grid th[data-key="' + key + '"]');
    var type = th ? th.getAttribute("data-type") : "text";

    var sorted = rows.slice().sort(function (a, b) {
      var x = a[key], y = b[key];
      if (type === "num") return (num(x) - num(y)) * dir;
      return String(x).localeCompare(String(y)) * dir;
    });

    var body = $("grid-body");
    if (!sorted.length) {
      body.innerHTML = '<tr><td class="empty" colspan="9">No rows match this plant and search.</td></tr>';
    } else {
      body.innerHTML = sorted.map(function (r) {
        var crit = String(r.criticality).toLowerCase();
        /* v2: strictly below the threshold - a row sitting exactly on
           LOW_STOCK_QTY is at the limit, not under it, so it is not flagged. */
        var low = num(r.stock_qty) < LOW_STOCK_QTY;
        var badge = low
          ? ' <span class="pill pill-low" title="Stock below ' +
            LOW_STOCK_QTY + ' units">Low stock</span>'
          : "";
        return '<tr' + (low ? ' class="row-low"' : "") + ">" +
          "<td>" + esc(r.material) + "</td>" +
          "<td>" + esc(r.material_desc) + "</td>" +
          "<td>" + esc(r.plant) + "</td>" +
          "<td>" + esc(r.material_type) + "</td>" +
          "<td>" + esc(r.month) + "</td>" +
          '<td class="num">' + fmt(r.consumption_qty) + "</td>" +
          '<td class="num' + (low ? " stock-low" : "") + '">' +
            fmt(r.stock_qty) + badge + "</td>" +
          '<td class="num">' + fmt(r.stock_value) + "</td>" +
          '<td><span class="pill pill-' + esc(crit) + '">' + esc(r.criticality) + "</span></td>" +
          "</tr>";
      }).join("");
    }

    Array.prototype.forEach.call(document.querySelectorAll("#grid th"), function (h) {
      h.classList.remove("sort-asc", "sort-desc");
      if (h.getAttribute("data-key") === key) {
        h.classList.add(dir === 1 ? "sort-asc" : "sort-desc");
      }
    });

    /* v2: count the flags from the same predicate the badge uses, so the
       footer can never claim a number the rows do not show. */
    var lowCount = sorted.filter(function (r) {
      return num(r.stock_qty) < LOW_STOCK_QTY;
    }).length;

    $("row-count").textContent = "Showing " + sorted.length + " of " + allRows.length +
      " rows - SAMPLE data" +
      (lowCount ? " - " + lowCount + " below " + LOW_STOCK_QTY + " units" : "");
  }

  /* ---------- orchestration ---------- */

  function refresh() {
    var scoped = plantRows();
    renderKpis(scoped);
    renderChart(scoped);
    renderTable(searchRows(scoped));
  }

  function buildPlantOptions() {
    var seen = {}, out = [];
    allRows.forEach(function (r) {
      if (r.plant && !seen[r.plant]) { seen[r.plant] = true; out.push(r.plant); }
    });
    out.sort();
    var sel = $("plant-filter");
    out.forEach(function (p) {
      var o = document.createElement("option");
      o.value = p;
      o.textContent = "Plant " + p;
      sel.appendChild(o);
    });
  }

  function wire() {
    $("plant-filter").addEventListener("change", refresh);
    $("search").addEventListener("input", refresh);
    Array.prototype.forEach.call(document.querySelectorAll("#grid th"), function (h) {
      h.addEventListener("click", function () {
        var k = h.getAttribute("data-key");
        sort.dir = (sort.key === k) ? -sort.dir : 1;
        sort.key = k;
        refresh();
      });
    });
  }

  function fail(err) {
    var box = $("error");
    box.hidden = false;
    box.textContent = "Could not load the dashboard: " + err.message +
      " (serve this folder over HTTP - fetch does not work from file://)";
  }

  load().then(function () {
    buildPlantOptions();
    wire();
    refresh();
  }).catch(fail);
})();
