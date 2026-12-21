// Loads Late Again and Revolving Door live from the tracker in the reader's browser.
// Nothing is copied or stored by this site.
(function () {
  var meta = document.querySelector('meta[name="tracker"]');
  if (!meta) return;
  var T = meta.content;
  var GRACE = 28;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function day(d) {
    if (!d) return "date not given";
    return new Date(d.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  }
  function money(n) {
    if (n == null || n === "" || Number(n) === 0) return "";
    return "£" + Number(n).toLocaleString("en-GB", { maximumFractionDigits: 0 });
  }
  function commentary() {
    var el = document.getElementById("commentary");
    var map = {};
    if (!el) return map;
    JSON.parse(el.textContent || "[]").forEach(function (c) {
      (map[c.about] = map[c.about] || []).push(c);
    });
    return map;
  }
  function notes(list) {
    return (list || [])
      .map(function (c) {
        return '<div class="opinion"><p class="opinion-label">Opinion · ' + esc(day(c.date)) + "</p>" + c.html + "</div>";
      })
      .join("");
  }
  function fail(el, what, path) {
    el.innerHTML = '<p class="error" role="alert">Couldn\'t load ' + what + ' from the tracker just now. <a href="' + T + path + '">See it on the tracker</a>.</p>';
  }
  function load(path) {
    return fetch(T + "/api" + path).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    });
  }

  var counters = document.querySelectorAll("[data-late-counter]");
  var lateList = document.querySelector("[data-late-list]");
  if (counters.length || lateList) {
    load("/cross-checks/late-registrations")
      .then(function (j) {
        var people = j.data || [];
        var total = people.reduce(function (n, p) { return n + p.entries.length; }, 0);
        counters.forEach(function (c) { c.textContent = total.toLocaleString("en-GB"); });
        document.querySelectorAll("[data-late-counter-text]").forEach(function (t) {
          t.textContent = "MPs' register entries filed after the 28-day deadline, by " + people.length + " MPs.";
        });
        if (!lateList) return;
        var notesBy = commentary();
        var upd = j.update && j.update.last && j.update.last.finishedAt;
        lateList.innerHTML =
          (upd ? '<p class="meta">Register last checked ' + esc(day(upd)) + ".</p>" : "") +
          people
            .slice()
            .sort(function (a, b) { return b.entries.length - a.entries.length || a.person.name.localeCompare(b.person.name); })
            .map(function (p) {
              var slug = "people/" + p.person.slug;
              return (
                '<section class="late-person" data-name="' + esc(p.person.name.toLowerCase()) + '"><h2><a href="' + T + "/person/" + esc(p.person.slug) + '">' + esc(p.person.name) + "</a> " +
                '<span class="late-badge">' + p.entries.length + " late</span></h2><ul>" +
                p.entries
                  .map(function (e) {
                    return (
                      "<li><strong>" + esc(e.days - GRACE) + " days late.</strong> " + esc(e.kind) + (money(e.amount) ? ", " + money(e.amount) : "") +
                      ". Happened " + esc(day(e.happened)) + ", registered " + esc(day(e.registered)) + " (" + esc(e.days) + " days). " +
                      '<a href="' + T + "/records/" + e.recordId + '">Record on the tracker</a>' + notes(notesBy["records/" + e.recordId]) + "</li>"
                    );
                  })
                  .join("") +
                "</ul>" + notes(notesBy[slug]) + "</section>"
              );
            })
            .join("");
      })
      .then(function () {
        var sum = document.querySelector("[data-late-summary]");
        if (!sum || !lateList) return;
        var all = [];
        lateList.querySelectorAll(".late-person").forEach(function (sec) { all.push(sec); });
        sum.textContent = all.length + " MPs listed. Type a name to narrow the list.";
      })
      .catch(function () {
        counters.forEach(function (c) { c.textContent = "?"; });
        if (lateList) fail(lateList, "the late entries", "/cross-checks/late-registrations");
      });
  }

  function list(ds) {
    return "<ul>" + ds
      .map(function (d) {
        return (
          "<li>" + esc(day(d.date)) + ": " + esc(d.kind) + (d.department ? ", " + esc(d.department) : "") + (money(d.amount) ? ", " + money(d.amount) : "") +
          (d.detail ? ". " + esc(d.detail) : "") + (d.inferred ? ' <span class="tag tag-warn">name match only</span>' : "") +
          ' <a href="' + T + "/records/" + d.recordId + '">Record</a></li>'
        );
      })
      .join("") + "</ul>";
  }

  function short(ds) {
    return list(ds.slice(0, 5)) + (ds.length > 5 ? "<details><summary>Show the other " + (ds.length - 5) + "</summary>" + list(ds.slice(5)) + "</details>" : "");
  }

  var rd = document.querySelector("[data-revolving]");
  if (rd) {
    load("/cross-checks/revolving-door")
      .then(function (j) {
        var items = (j.data && j.data.items) || [];
        var notesBy = commentary();
        if (!items.length) { rd.innerHTML = "<p>No matches in the tracker right now.</p>"; return; }
        rd.innerHTML = items
          .map(function (it) {
            var own = it.earlier || [];
            var cons = it.contracts || [];
            var orgName = (it.org && it.org.name) || it.employer;
            return (
              '<section class="door"><h2><a href="' + T + "/person/" + esc(it.person.slug) + '">' + esc(it.person.name) + "</a></h2>" +
              '<div class="door-cols"><div><h3>New job</h3><p><strong>' + esc(it.role) + "</strong>, " + esc(it.employer) +
              ". Advice from the Advisory Committee on Business Appointments dated " + esc(day(it.date)) + '. <a href="' + T + "/records/" + it.recordId + '">Record</a></p>' +
              (it.inferred ? '<p class="tag tag-warn">The tracker matched ' + esc(orgName) + " by name only.</p>" : "") +
              "</div><div>" +
              "<h3>Their own earlier dealings with " + esc(orgName) + " as a minister (" + own.length + ")</h3>" +
              (own.length ? short(own) : "<p>None in the tracker's ministers' meetings, gifts and hospitality records.</p>") +
              (cons.length
                ? "<h3>Public contracts with " + esc(orgName) + ", any department (" + cons.length + ")</h3>" +
                  '<p class="note">Contracts with the organisation from any government department. They do not show that this minister was involved.</p>' +
                  short(cons)
                : "") +
              "</div></div>" + notes(notesBy["records/" + it.recordId]) + notes(notesBy["people/" + it.person.slug]) + "</section>"
            );
          })
          .join("");
      })
      .catch(function () { fail(rd, "the revolving door list", "/cross-checks/revolving-door"); });
  }

  // Search boxes: hide sections whose data-name doesn't contain the text typed.
  document.querySelectorAll("[data-filter-for]").forEach(function (input) {
    input.addEventListener("input", function () {
      var q = input.value.trim().toLowerCase();
      var target = input.getAttribute("data-filter-for");
      var box = document.querySelector(target === "late" ? "[data-late-list]" : "[data-ftm]");
      if (!box) return;
      var shown = 0, total = 0;
      box.querySelectorAll("[data-name]").forEach(function (el) {
        total++;
        var hit = !q || el.getAttribute("data-name").indexOf(q) !== -1;
        el.hidden = !hit;
        if (hit) shown++;
      });
      var sum = document.querySelector(target === "late" ? "[data-late-summary]" : "[data-ftm-summary]");
      if (sum) sum.textContent = q ? shown + " of " + total + " match \u201c" + input.value.trim() + "\u201d." : total + " listed.";
    });
  });

  function sum(list) {
    return list.reduce(function (n, x) { return n + (Number(x.amount) || 0); }, 0);
  }

  // Follow the Money and the editor's leads share the donors-with-contracts check.
  var ftm = document.querySelector("[data-ftm]");
  var leads = document.querySelector("[data-leads]");
  if (ftm || leads) {
    var donorsP = load("/cross-checks/donors-suppliers").then(function (j) {
      return (j.data || []).map(function (r) {
        return { org: r.org, donations: r.donations, contracts: r.contracts, given: sum(r.donations), won: sum(r.contracts) };
      }).sort(function (a, b) { return b.given - a.given || a.org.name.localeCompare(b.org.name); });
    });
    if (ftm) {
      donorsP
        .then(function (rows) {
          var s = document.querySelector("[data-ftm-summary]");
          if (s) s.textContent = rows.length + " organisations, biggest donors first. Type a name to narrow the list.";
          ftm.innerHTML = rows
            .map(function (r) {
              var names = (r.org.name + " " + r.donations.map(function (d) { return d.name; }).join(" ")).toLowerCase();
              var line = function (x, verb) {
                return "<li>" + esc(x.name) + ": " + (money(x.amount) || "no value stated") + ", " + x.count + " record" + (x.count === 1 ? "" : "s") +
                  " (" + esc(day(x.first)) + (x.last !== x.first ? " to " + esc(day(x.last)) : "") + ")" +
                  (x.inferred ? ' <span class="tag tag-warn">name match only</span>' : "") +
                  ' <a href="' + T + "/records/" + x.recordIds[0] + '">' + (x.count > 1 ? "First record" : "Record") + "</a></li>";
              };
              var to = r.donations.map(function (d) { return esc(d.name); });
              return (
                '<section class="money-row" data-name="' + esc(names) + '"><h2><a href="' + T + "/organisation/" + esc(r.org.slug) + '">' + esc(r.org.name) + "</a></h2>" +
                '<p class="money-sum"><span class="money-big">' + (money(r.given) || "£0") + "</span> given to " + to.slice(0, 3).join(", ") + (to.length > 3 ? " and " + (to.length - 3) + " more" : "") +
                ' · <span class="money-big">' + (money(r.won) || "no value stated") + "</span> in " + r.contracts.reduce(function (n, c) { return n + c.count; }, 0) + " public contract records" + "</p>" +
                "<details><summary>Show records</summary>" +
                '<div class="door-cols"><div><h3>Donations</h3><ul>' + r.donations.map(function (d) { return line(d); }).join("") + "</ul></div>" +
                "<div><h3>Contracts, by buyer</h3><ul>" + r.contracts.map(function (c) { return line(c); }).join("") + "</ul></div></div></details></section>"
              );
            })
            .join("");
        })
        .catch(function () { fail(ftm, "the list", "/cross-checks/donors-suppliers"); });
    }
    if (leads) {
      Promise.all([
        donorsP,
        load("/cross-checks/late-registrations").catch(function () { return { data: [] }; }),
        load("/cross-checks/revolving-door").catch(function () { return { data: { items: [] } }; }),
      ])
        .then(function (all) {
          var donors = all[0].slice(0, 8);
          var late = [];
          (all[1].data || []).forEach(function (p) { p.entries.forEach(function (e) { late.push({ p: p.person, e: e }); }); });
          late.sort(function (a, b) { return b.e.days - a.e.days; });
          var doors = ((all[2].data && all[2].data.items) || []).filter(function (it) { return (it.earlier || []).length > 0; });
          leads.innerHTML =
            "<h3>Biggest donors that also hold public contracts</h3><ol>" +
            donors.map(function (r) {
              return '<li><a href="' + T + "/organisation/" + esc(r.org.slug) + '">' + esc(r.org.name) + "</a>: gave " + money(r.given) + ", contracts with a value stated " + (money(r.won) || "none") + "</li>";
            }).join("") +
            "</ol><h3>Longest-delayed register entries</h3><ol>" +
            late.slice(0, 8).map(function (x) {
              return '<li><a href="' + T + "/person/" + esc(x.p.slug) + '">' + esc(x.p.name) + "</a>: " + esc(x.e.kind) + (money(x.e.amount) ? ", " + money(x.e.amount) : "") + ", " + x.e.days + ' days after the date given. <a href="' + T + "/records/" + x.e.recordId + '">Record</a></li>';
            }).join("") +
            "</ol><h3>Former ministers whose new employer they dealt with in office</h3>" +
            (doors.length
              ? "<ol>" + doors.map(function (it) {
                  return '<li><a href="' + T + "/person/" + esc(it.person.slug) + '">' + esc(it.person.name) + "</a>: " + esc(it.role) + ", " + esc(it.employer) + ". " + it.earlier.length + " earlier dealing" + (it.earlier.length === 1 ? "" : "s") + (it.inferred ? " (matched by name only)" : "") + "</li>";
                }).join("") + "</ol>"
              : "<p>None right now.</p>");
        })
        .catch(function () { fail(leads, "leads", "/cross-checks"); });
    }
  }

  // Copy buttons on the editor's desk.
  document.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var id = btn.getAttribute("data-copy");
      var ta = document.getElementById(id);
      var note = document.querySelector('[data-copied="' + id + '"]');
      var done = function () { if (note) note.textContent = "Copied."; };
      if (navigator.clipboard) navigator.clipboard.writeText(ta.value).then(done, function () { ta.select(); document.execCommand("copy"); done(); });
      else { ta.select(); document.execCommand("copy"); done(); }
    });
  });
})();
