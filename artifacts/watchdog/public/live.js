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
                '<section class="late-person"><h2><a href="' + T + "/person/" + esc(p.person.slug) + '">' + esc(p.person.name) + "</a> " +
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
})();
