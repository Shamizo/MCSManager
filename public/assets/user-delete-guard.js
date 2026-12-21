/* 用户管理页删除防护（#2380 双重兜底）
 * 第一重：打开「操作」下拉时，若该行是当前登录账号，或该行是页面里唯一的管理员 → 直接移除「删除」菜单项
 * 第二重：capture 拦截「删除」点击，触发瞬间再校验一次（当前账号 / 最后一个管理员），命中则拦截并提示
 * 仅前端缓解：直接调 DELETE /api/auth 仍需后端校验（已记入 issue 说明）。
 */
(function () {
  "use strict";

  var selfName = null;
  var fetched = false;
  var lastTrigger = null;
  var toastTimer = null;

  function textOf(el) {
    return (el && el.textContent ? el.textContent : "").replace(/\s+/g, " ").trim();
  }

  function fetchSelf() {
    if (fetched) return;
    fetched = true;
    try {
      fetch("./api/auth/", {
        headers: { "X-Requested-With": "XMLHttpRequest" },
        credentials: "same-origin"
      })
        .then(function (r) {
          return r.json();
        })
        .then(function (j) {
          if (j && j.data && j.data.userName) selfName = String(j.data.userName);
        })
        .catch(function () {});
    } catch (e) {}
  }

  function isUsersPage() {
    return /#\/users/.test(location.hash || "");
  }

  function rowOf(trigger) {
    if (!trigger) return null;
    return (
      trigger.closest("tr") ||
      trigger.closest(".ant-table-row") ||
      trigger.closest("li") ||
      trigger.closest(".ant-card") ||
      trigger.parentElement
    );
  }

  function rowIsSelf(row) {
    if (!row) return false;
    if (selfName) return row.textContent.indexOf(selfName) !== -1;
    return false;
  }

  function adminRowCount() {
    var n = 0;
    var rows = document.querySelectorAll("tr, .ant-table-row");
    for (var i = 0; i < rows.length; i++) {
      if (/管理员/.test(rows[i].textContent)) n++;
    }
    return n;
  }

  function rowIsLastAdmin(row) {
    if (!row || !/管理员/.test(row.textContent)) return false;
    return adminRowCount() <= 1;
  }

  function protectedRow(row) {
    return rowIsSelf(row) || rowIsLastAdmin(row);
  }

  function showToast(msg) {
    var old = document.getElementById("mcsm-userdel-toast");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var t = document.createElement("div");
    t.id = "mcsm-userdel-toast";
    t.textContent = msg;
    t.style.cssText =
      "position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
      "background:#fff;border:1px solid #ffa940;color:#ad6800;padding:9px 18px;border-radius:6px;" +
      "font-size:13.5px;box-shadow:0 6px 16px rgba(0,0,0,.16);pointer-events:none;font-family:system-ui,sans-serif;";
    document.body.appendChild(t);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (t.parentNode) t.parentNode.removeChild(t);
    }, 2600);
  }

  // 第一重：下拉打开后移除受保护行的「删除」项
  function sanitizeDropdowns() {
    if (!isUsersPage()) return;
    var menus = document.querySelectorAll(".ant-dropdown-menu, ul[role='menu']");
    for (var i = 0; i < menus.length; i++) {
      var menu = menus[i];
      if (!(menu.offsetWidth || menu.offsetHeight)) continue; // 不可见跳过
      var items = menu.querySelectorAll('.ant-dropdown-menu-item, li[role="menuitem"]');
      for (var j = 0; j < items.length; j++) {
        var it = items[j];
        if (textOf(it) !== "删除") continue;
        if (protectedRow(rowOf(lastTrigger))) {
          it.style.display = "none";
        }
      }
    }
  }

  function intercept(ev) {
    var el = ev.target && ev.target.closest ? ev.target : null;
    if (!el) return;

    // 记录「操作」按钮触发器（第二重要用它定位行）
    var opBtn = el.closest ? el.closest("button") : null;
    if (opBtn && isUsersPage() && /操作/.test(textOf(opBtn))) {
      lastTrigger = opBtn;
      fetchSelf();
      return;
    }

    // 第二重：拦截「删除」点击
    var item = el.closest ? el.closest('.ant-dropdown-menu-item, li[role="menuitem"]') : null;
    if (!item) return;
    if (textOf(item) !== "删除") return;
    if (!isUsersPage()) return;
    var row = rowOf(lastTrigger);
    if (rowIsSelf(row)) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      showToast("不能删除当前登录的账号");
      return;
    }
    if (rowIsLastAdmin(row)) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      showToast("面板至少需要保留一个管理员账号");
    }
  }

  function schedule() {
    if (schedule.t) return;
    schedule.t = setTimeout(function () {
      schedule.t = null;
      sanitizeDropdowns();
    }, 30);
  }

  function boot() {
    if (window.MutationObserver) {
      var observer = new MutationObserver(schedule);
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
    document.addEventListener("click", intercept, true);
    fetchSelf();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
