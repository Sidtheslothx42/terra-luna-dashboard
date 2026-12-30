// Embed mode for framing the dashboard inside another site.
// On when the page is framed, unless ?embed=0. ?embed=1 forces it on.
// Loaded synchronously in <head> so the class is set before the first paint.
(function (root) {
  "use strict";
  var embedded = false;
  try {
    var q = new URLSearchParams(root.location.search).get("embed");
    if (q === "0") embedded = false;
    else if (q === "1") embedded = true;
    else {
      try { embedded = root.self !== root.top; } catch (e) { embedded = true; }
    }
  } catch (e) { embedded = false; }
  if (embedded) document.documentElement.classList.add("embed");
  root.TG_EMBED = { on: embedded };

  if (!embedded) return;

  var FULL = "https://sidtheslothx42.github.io/terra-luna-dashboard/";

  function fullUrl() {
    try {
      var u = new URL(root.location.href);
      u.searchParams.set("embed", "0");
      return u.toString();
    } catch (e) { return FULL + "?embed=0"; }
  }

  function decorateBar() {
    var bar = document.getElementById("tabbarInner");
    if (!bar || bar.querySelector(".embed-brand")) return;
    var brand = document.createElement("span");
    brand.className = "embed-brand";
    brand.innerHTML = '<img src="assets/favicon.svg" alt="" width="20" height="20"><span>Terra LUNA</span>';
    bar.insertBefore(brand, bar.firstChild);
    var open = document.createElement("a");
    open.className = "embed-open";
    open.href = fullUrl();
    open.target = "_blank";
    open.rel = "noopener";
    open.textContent = "Open full site ↗";
    bar.appendChild(open);
  }

  function externalLinks(scope) {
    var links = (scope || document).querySelectorAll("a[href]");
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      var href = a.getAttribute("href") || "";
      if (!/^https?:/i.test(href)) continue;
      if (a.target !== "_blank") a.target = "_blank";
      var rel = a.getAttribute("rel") || "";
      if (rel.indexOf("noopener") < 0) a.setAttribute("rel", (rel + " noopener").trim());
    }
  }

  function postHeight() {
    try {
      if (root.parent === root) return;
      var h = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
      root.parent.postMessage({ type: "terra-luna-height", height: h }, "*");
    } catch (e) {}
  }

  function ready() {
    decorateBar();
    externalLinks(document);
    postHeight();
    if (root.MutationObserver) {
      var mo = new MutationObserver(function () { externalLinks(document); postHeight(); });
      mo.observe(document.body, { childList: true, subtree: true });
    }
    root.addEventListener("resize", postHeight);
    document.addEventListener("tg-tab", function () { setTimeout(postHeight, 50); });
    setTimeout(postHeight, 1500);
    setTimeout(postHeight, 5000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
  else ready();
})(typeof window !== "undefined" ? window : this);
