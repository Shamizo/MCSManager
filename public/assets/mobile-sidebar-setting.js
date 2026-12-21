/* Mobile floating sidebar (FAB) switch.
 * Stored in the panel layout config under __settings__.theme.mobileSidebar.
 * Default is OFF, so the floating menu button is hidden until enabled here.
 */
(function () {
  "use strict";

  var ENABLED_CLASS = "mcsm-mobile-sidebar-enabled";
  var SETTING_CLASS = "mcsm-mobile-sidebar-setting";
  var LAYOUT_API = "./api/overview/layout";
  var AUTH_API = "./api/auth/";
  var state = {
    enabled: false,
    busy: false,
    loaded: false
  };
  var injectTimer = null;

  function isLayoutArray(v) {
    return Object.prototype.toString.call(v) === "[object Array]";
  }

  function applyEnabled(on) {
    state.enabled = !!on;
    if (document.body) {
      if (state.enabled) document.body.classList.add(ENABLED_CLASS);
      else document.body.classList.remove(ENABLED_CLASS);
    }
    syncControls();
  }

  function parseResponseBody(res, text) {
    var body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch (e) {
      body = null;
    }
    if (!res.ok) {
      var msg = body && body.data ? body.data : "HTTP " + res.status;
      throw new Error(String(msg));
    }
    if (body && typeof body === "object" && "status" in body && Number(body.status) !== 200) {
      throw new Error(String(body.data || "请求失败"));
    }
    return body;
  }

  function requestJson(url, options) {
    return fetch(url, options).then(function (res) {
      return res.text().then(function (text) {
        return parseResponseBody(res, text);
      });
    });
  }

  function parseLayout(body) {
    var data = body && typeof body === "object" && "data" in body ? body.data : body;
    if (typeof data === "string") {
      try {
        data = JSON.parse(data);
      } catch (e) {
        throw new Error("布局配置格式错误");
      }
    }
    if (!isLayoutArray(data)) throw new Error("布局配置格式错误");
    return data;
  }

  function findSettingsPage(layout) {
    for (var i = 0; i < layout.length; i++) {
      if (layout[i] && layout[i].page === "__settings__") return layout[i];
    }
    return null;
  }

  function isEnabledInLayout(layout) {
    var page = findSettingsPage(layout);
    return !!(page && page.theme && page.theme.mobileSidebar === true);
  }

  function fetchLayout() {
    return requestJson(LAYOUT_API, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "X-Requested-With": "XMLHttpRequest" }
    }).then(parseLayout);
  }

  function fetchToken() {
    return requestJson(AUTH_API, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "X-Requested-With": "XMLHttpRequest" }
    }).then(function (body) {
      var data = body && body.data ? body.data : body;
      return data && data.token ? String(data.token) : "";
    });
  }

  function refreshState() {
    return fetchLayout()
      .then(function (layout) {
        state.loaded = true;
        applyEnabled(isEnabledInLayout(layout));
      })
      .catch(function () {
        state.loaded = true;
        applyEnabled(false);
      });
  }

  function setControlsStatus(msg, isError) {
    var els = document.querySelectorAll("." + SETTING_CLASS + " .mcsm-mobile-sidebar-msg");
    for (var i = 0; i < els.length; i++) {
      els[i].textContent = msg || "";
      els[i].className =
        "mcsm-mobile-sidebar-msg" + (isError ? " mcsm-mobile-sidebar-msg--error" : "");
    }
  }

  function syncControls() {
    var switches = document.querySelectorAll("." + SETTING_CLASS + " .mcsm-mobile-sidebar-switch");
    for (var i = 0; i < switches.length; i++) {
      var btn = switches[i];
      btn.setAttribute("aria-checked", state.enabled ? "true" : "false");
      btn.className = "mcsm-mobile-sidebar-switch" + (state.enabled ? " is-on" : "");
      btn.disabled = state.busy || !state.loaded;
    }
    var labels = document.querySelectorAll("." + SETTING_CLASS + " .mcsm-mobile-sidebar-state");
    for (var j = 0; j < labels.length; j++) {
      labels[j].textContent = state.enabled ? "已开启" : "已关闭";
    }
  }

  function saveEnabled(target) {
    if (state.busy) return;
    state.busy = true;
    syncControls();
    setControlsStatus("保存中...", false);
    var nextLayout = null;
    fetchLayout()
      .then(function (layout) {
        if (!isLayoutArray(layout)) throw new Error("布局配置格式错误");
        var page = findSettingsPage(layout);
        if (!page) throw new Error("找不到设置配置");
        if (!page.theme || typeof page.theme !== "object") page.theme = {};
        page.theme.mobileSidebar = !!target;
        nextLayout = layout;
        return fetchToken();
      })
      .then(function (token) {
        var url = LAYOUT_API + "?token=" + encodeURIComponent(token || "");
        return requestJson(url, {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            "X-Requested-With": "XMLHttpRequest"
          },
          body: JSON.stringify(nextLayout)
        });
      })
      .then(function (body) {
        if (body && typeof body === "object" && "data" in body && body.data !== true && Number(body.status) === 200) {
          // Keep going: some panel versions wrap true differently.
        }
        state.busy = false;
        applyEnabled(target);
        setControlsStatus("已保存", false);
        // Refresh the page so the app's cached layout config stays in sync with
        // this field (matches the existing layout settings save behavior).
        setTimeout(function () {
          window.location.reload();
        }, 250);
      })
      .catch(function (err) {
        state.busy = false;
        syncControls();
        setControlsStatus("保存失败：" + (err && err.message ? err.message : "请重试"), true);
      });
  }

  function createSettingItem() {
    var item = document.createElement("div");
    item.className = SETTING_CLASS;
    item.setAttribute("data-mcsm-injected", "1");
    item.innerHTML =
      '<h5 class="mcsm-mobile-sidebar-title">移动端悬浮侧边栏</h5>' +
      '<div class="mcsm-mobile-sidebar-desc">' +
      "开启后在手机端右侧显示悬浮菜单按钮；关闭则不显示。默认关闭，修改后立即生效。" +
      "</div>" +
      '<div class="mcsm-mobile-sidebar-row">' +
      '<button type="button" role="switch" aria-checked="false" aria-label="移动端悬浮侧边栏" class="mcsm-mobile-sidebar-switch">' +
      '<span class="mcsm-mobile-sidebar-switch-handle"></span>' +
      "</button>" +
      '<span class="mcsm-mobile-sidebar-state">已关闭</span>' +
      '<span class="mcsm-mobile-sidebar-msg"></span>' +
      "</div>";

    var sw = item.querySelector(".mcsm-mobile-sidebar-switch");
    sw.addEventListener("click", function () {
      saveEnabled(!state.enabled);
    });
    return item;
  }

  function findSidebarPositionFormItems() {
    var titles = ["主导航栏位置", "主導航列位置", "Main navigation position"];
    var headings = document.querySelectorAll("h5");
    var result = [];
    for (var i = 0; i < headings.length; i++) {
      var text = (headings[i].textContent || "").replace(/\s+/g, " ").trim();
      if (titles.indexOf(text) === -1) continue;
      var el = headings[i];
      while (el && el !== document.body) {
        if (el.classList && el.classList.contains("ant-form-item")) {
          result.push(el);
          break;
        }
        el = el.parentElement;
      }
    }
    return result;
  }

  function hasSettingAfter(anchor) {
    var parent = anchor.parentNode;
    if (!parent) return false;
    for (var i = 0; i < parent.children.length; i++) {
      if (
        parent.children[i].classList &&
        parent.children[i].classList.contains(SETTING_CLASS)
      ) {
        return true;
      }
    }
    return false;
  }

  function injectSetting() {
    if (!document.body) return;
    var anchors = findSidebarPositionFormItems();
    var injected = false;
    for (var i = 0; i < anchors.length; i++) {
      var anchor = anchors[i];
      if (!anchor.parentNode || hasSettingAfter(anchor)) continue;
      var item = createSettingItem();
      if (anchor.nextSibling) anchor.parentNode.insertBefore(item, anchor.nextSibling);
      else anchor.parentNode.appendChild(item);
      injected = true;
    }
    syncControls();
  }

  function scheduleInject() {
    if (injectTimer) return;
    injectTimer = setTimeout(function () {
      injectTimer = null;
      injectSetting();
    }, 50);
  }

  function startObserver() {
    if (!window.MutationObserver) return;
    var observer = new MutationObserver(scheduleInject);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function boot() {
    applyEnabled(false);
    startObserver();
    scheduleInject();
    refreshState();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
