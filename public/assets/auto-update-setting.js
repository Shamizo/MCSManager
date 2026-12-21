/* Auto-update feature switch (Settings -> Auto Update tab).
 *
 * - Default OFF (theme.autoUpdate absent or false).
 * - Turning it ON requires a confirmation dialog.
 * - When OFF: version comparison stays visible, but the panel update button is
 *   disabled / greyed out and clicks are blocked.
 * - State is stored in the __settings__ page layout config under
 *   theme.autoUpdate so it persists per panel.
 */
(function () {
  "use strict";

  var LAYOUT_API = "./api/overview/layout";
  var AUTH_API = "./api/auth/";
  var UPGRADE_INFO_API = "./api/upgrade/panel_info";
  var REOPEN_KEY = "mcsm-auto-update-reopen";
  var PANEL_SELECTOR = ".mcsm-au-panel";
  var state = {
    enabled: false,
    loaded: false,
    busy: false,
    info: null,
    infoLoading: false,
    infoRequested: false,
    infoError: ""
  };
  var injectTimer = null;

  var I18N = {
    zhCN: {
      title: "自动更新功能",
      desc: "是否允许在面板中执行在线更新。默认关闭。",
      on: "已开启",
      off: "已关闭",
      warning:
        "本包为二次修改版，更新即返回官方版。执行更新会下载并整包覆盖面板文件，二次修改内容将全部丢失。",
      compareTitle: "版本对比",
      refresh: "刷新",
      currentLabel: "当前版本（二次修改版）",
      onlineLabel: "官方最新版本",
      unknown: "未知",
      notFetched: "未获取到",
      checking: "正在检查官方版本...",
      upToDate: "已是最新版本",
      updateAvailable: "发现新版本",
      compareCanUpdate: "可更新至官方版 v{v}",
      compareError: "检查失败：{msg}",
      offHint: "已关闭自动更新：仅显示双方版本对比，更新面板按钮已置灰禁用。",
      onHint: "已开启自动更新：执行更新前请再次确认，更新后将返回官方版。",
      confirmTitle: "确认开启自动更新功能？",
      confirmBody:
        "开启后，可在本页面执行面板更新。请注意：本包为二次修改版，更新即返回官方版，二次修改内容将被官方版整包覆盖且无法恢复。",
      confirmWarning: "本包为二次修改版，更新即返回官方版",
      confirmOk: "确认开启",
      confirmCancel: "取消",
      saving: "保存中...",
      saved: "已保存，页面即将刷新...",
      saveFailed: "保存失败：{msg}",
      saveFailGeneric: "保存失败，请重试",
      updateBtnLockedHint: "请先开启自动更新功能后再执行更新。",
      modalWarning:
        "⚠ 本包为二次修改版，更新即返回官方版，二次修改内容将被覆盖。"
    },
    zhTW: {
      title: "自動更新功能",
      desc: "是否允許在面板中執行線上更新。預設關閉。",
      on: "已開啟",
      off: "已關閉",
      warning:
        "本包為二次修改版，更新即返回官方版。執行更新會下載並整包覆蓋面板檔案，二次修改內容將全部遺失。",
      compareTitle: "版本對比",
      refresh: "重新整理",
      currentLabel: "目前版本（二次修改版）",
      onlineLabel: "官方最新版本",
      unknown: "未知",
      notFetched: "未取得",
      checking: "正在檢查官方版本...",
      upToDate: "已是最新版本",
      updateAvailable: "發現新版本",
      compareCanUpdate: "可更新至官方版 v{v}",
      compareError: "檢查失敗：{msg}",
      offHint: "已關閉自動更新：僅顯示雙方版本對比，更新面板按鈕已停用。",
      onHint: "已開啟自動更新：執行更新前請再次確認，更新後將返回官方版。",
      confirmTitle: "確認開啟自動更新功能？",
      confirmBody:
        "開啟後，可在本頁面執行面板更新。請注意：本包為二次修改版，更新即返回官方版，二次修改內容將被官方版整包覆蓋且無法恢復。",
      confirmWarning: "本包為二次修改版，更新即返回官方版",
      confirmOk: "確認開啟",
      confirmCancel: "取消",
      saving: "儲存中...",
      saved: "已儲存，頁面即將重新整理...",
      saveFailed: "儲存失敗：{msg}",
      saveFailGeneric: "儲存失敗，請重試",
      updateBtnLockedHint: "請先開啟自動更新功能後再執行更新。",
      modalWarning:
        "⚠ 本包為二次修改版，更新即返回官方版，二次修改內容將被覆蓋。"
    },
    en: {
      title: "Auto Update Feature",
      desc: "Allow online panel updates to be performed from this panel. Off by default.",
      on: "Enabled",
      off: "Disabled",
      warning:
        "This package is a secondary-modified build. Updating restores the official version: the downloaded package overwrites the panel files and all modifications are lost.",
      compareTitle: "Version Comparison",
      refresh: "Refresh",
      currentLabel: "Current version (modified build)",
      onlineLabel: "Latest official version",
      unknown: "Unknown",
      notFetched: "Unavailable",
      checking: "Checking official version...",
      upToDate: "Already up to date",
      updateAvailable: "New version available",
      compareCanUpdate: "Can update to official v{v}",
      compareError: "Check failed: {msg}",
      offHint:
        "Auto update is disabled: version comparison remains visible, but the update button is disabled.",
      onHint:
        "Auto update is enabled. Confirm carefully before updating; updating restores the official version.",
      confirmTitle: "Enable Auto Update?",
      confirmBody:
        "Once enabled, panel updates can be run from this page. Note: this package is a secondary-modified build; updating restores the official version and all modifications will be overwritten without recovery.",
      confirmWarning: "Secondary-modified build: updating returns to the official version",
      confirmOk: "Enable",
      confirmCancel: "Cancel",
      saving: "Saving...",
      saved: "Saved, reloading...",
      saveFailed: "Save failed: {msg}",
      saveFailGeneric: "Save failed, please retry",
      updateBtnLockedHint: "Enable auto update before updating the panel.",
      modalWarning:
        "⚠ This is a secondary-modified build. Updating restores the official version and overwrites all modifications."
    }
  };

  function fmt(str, vars) {
    return String(str).replace(/\{(\w+)\}/g, function (_, key) {
      return vars && vars[key] != null ? String(vars[key]) : "";
    });
  }

  function textOf(el) {
    return (el && el.textContent ? el.textContent : "").replace(/\s+/g, " ").trim();
  }

  function detectLang(box) {
    var head = box ? box.querySelector("h4") : null;
    var title = textOf(head);
    if (/Auto Update/i.test(title)) return "en";
    if (/自動更新/.test(title)) return "zhTW";
    return "zhCN";
  }

  function t(lang) {
    return I18N[lang] || I18N.zhCN;
  }

  function isLayoutArray(v) {
    return Object.prototype.toString.call(v) === "[object Array]";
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
      throw new Error(String(body.data || "Request failed"));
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
        throw new Error("Invalid layout config");
      }
    }
    if (!isLayoutArray(data)) throw new Error("Invalid layout config");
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
    return !!(page && page.theme && page.theme.autoUpdate === true);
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
        state.enabled = isEnabledInLayout(layout);
        applyStateToDom();
      })
      .catch(function () {
        state.loaded = true;
        state.enabled = false;
        applyStateToDom();
      });
  }

  function fetchPanelInfo() {
    if (state.infoLoading) return;
    state.infoLoading = true;
    state.infoError = "";
    applyStateToDom();
    fetchToken()
      .then(function (token) {
        var url = UPGRADE_INFO_API + (token ? "?token=" + encodeURIComponent(token) : "");
        return requestJson(url, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "X-Requested-With": "XMLHttpRequest" }
        });
      })
      .then(function (body) {
        var data = body && typeof body === "object" && "data" in body ? body.data : body;
        state.info = data && typeof data === "object" ? data : null;
        state.infoLoading = false;
        state.infoRequested = true;
        state.infoError = state.info && state.info.error ? String(state.info.error) : "";
        applyStateToDom();
      })
      .catch(function (err) {
        state.infoLoading = false;
        state.infoRequested = true;
        state.infoError = err && err.message ? String(err.message) : "error";
        applyStateToDom();
      });
  }

  // ---- Injection ----

  function findAutoUpdateBoxes() {
    var boxes = document.querySelectorAll(".content-box");
    var result = [];
    for (var i = 0; i < boxes.length; i++) {
      var box = boxes[i];
      var head = box.querySelector("h4");
      var title = textOf(head);
      if (!/自动更新|自動更新|Auto Update/i.test(title)) continue;
      result.push(box);
    }
    return result;
  }

  function createPanel(box, lang) {
    var tr = t(lang);
    var panel = document.createElement("div");
    panel.className = "mcsm-au-panel";
    panel.setAttribute("data-mcsm-au-lang", lang);
    panel.innerHTML =
      '<div class="mcsm-au-head">' +
      '<div class="mcsm-au-head-text">' +
      '<h5 class="mcsm-au-title"></h5>' +
      '<div class="mcsm-au-desc"></div>' +
      "</div>" +
      '<div class="mcsm-au-switch-row">' +
      '<button type="button" role="switch" aria-checked="false" class="mcsm-au-switch">' +
      '<span class="mcsm-au-switch-handle"></span>' +
      "</button>" +
      '<span class="mcsm-au-state"></span>' +
      "</div>" +
      "</div>" +
      '<div class="mcsm-au-warning"></div>' +
      '<div class="mcsm-au-hint"></div>' +
      '<div class="mcsm-au-compare">' +
      '<div class="mcsm-au-compare-head">' +
      '<div class="mcsm-au-compare-title"></div>' +
      '<button type="button" class="mcsm-au-refresh-btn">' +
      '<span class="mcsm-au-refresh-icon">' +
      '<svg viewBox="0 0 1024 1024" width="12" height="12" fill="currentColor" aria-hidden="true">' +
      '<path d="M909.1 209.3l-56.4 44.1C775.8 155.1 656.2 92 521.9 92 290 92 102.3 279.5 102 511.5 101.7 743.7 289.8 932 521.9 932c181.3 0 335.8-115 394.6-276.1 1.5-4.2-.7-8.9-4.9-10.3l-56.7-19.5a8 8 0 00-10.1 4.8c-1.8 5-3.8 10-5.9 14.9-17.3 41-42.1 77.8-73.7 109.4A344.77 344.77 0 01655.9 829c-42.3 17.9-87.4 27-133.8 27-46.5 0-91.5-9.1-133.8-27A341.5 341.5 0 01279 755.2a342.16 342.16 0 01-73.7-109.4c-17.9-42.4-27-87.4-27-133.9s9.1-91.5 27-133.9c17.3-41 42.1-77.8 73.7-109.4 31.6-31.6 68.4-56.4 109.3-73.8 42.3-17.9 87.4-27 133.8-27 46.5 0 91.5 9.1 133.8 27a341.5 341.5 0 01109.3 73.8c9.9 9.9 19.2 20.4 27.8 31.4l-60.2 47a8 8 0 003 14.1l175.6 43c5 1.2 9.9-2.6 9.9-7.7l.8-180.9c-.1-6.6-7.8-10.3-13-6.2z"></path>' +
      '</svg>' +
      '</span>' +
      '<span class="mcsm-au-refresh-text"></span>' +
      '</button>' +
      '</div>' +
      '<div class="mcsm-au-compare-grid">' +
      '<div class="mcsm-au-version-card">' +
      '<div class="mcsm-au-version-label mcsm-au-current-label"></div>' +
      '<div class="mcsm-au-version-value mcsm-au-current-value">—</div>' +
      "</div>" +
      '<div class="mcsm-au-vs">VS</div>' +
      '<div class="mcsm-au-version-card mcsm-au-online-card">' +
      '<div class="mcsm-au-version-label mcsm-au-online-label"></div>' +
      '<div class="mcsm-au-version-value mcsm-au-online-value">—</div>' +
      "</div>" +
      "</div>" +
      '<div class="mcsm-au-compare-status"></div>' +
      "</div>" +
      '<div class="mcsm-au-msg"></div>';

    panel.querySelector(".mcsm-au-title").textContent = tr.title;
    panel.querySelector(".mcsm-au-desc").textContent = tr.desc;
    panel.querySelector(".mcsm-au-warning").textContent = tr.warning;
    panel.querySelector(".mcsm-au-compare-title").textContent = tr.compareTitle;
    panel.querySelector(".mcsm-au-refresh-text").textContent = tr.refresh;
    panel.querySelector(".mcsm-au-current-label").textContent = tr.currentLabel;
    panel.querySelector(".mcsm-au-online-label").textContent = tr.onlineLabel;

    var refreshBtn = panel.querySelector(".mcsm-au-refresh-btn");
    refreshBtn.setAttribute("aria-label", tr.refresh);
    refreshBtn.addEventListener("click", function () {
      if (state.infoLoading) return;
      fetchPanelInfo();
      // Also trigger the panel's own refresh handler (hidden original button)
      // so its cached upgrade info / release notes / update-button state refresh.
      var origRefresh = findRefreshButton(box);
      if (origRefresh) {
        try {
          origRefresh.click();
        } catch (e) {
          /* ignore */
        }
      }
    });

    var sw = panel.querySelector(".mcsm-au-switch");
    sw.setAttribute("aria-label", tr.title);
    sw.addEventListener("click", function () {
      if (state.busy || !state.loaded) return;
      if (!state.enabled) {
        openEnableConfirm(lang);
      } else {
        saveEnabled(false, lang);
      }
    });
    return panel;
  }

  function setMsg(panel, msg, isError) {
    var el = panel.querySelector(".mcsm-au-msg");
    if (!el) return;
    el.textContent = msg || "";
    el.className = "mcsm-au-msg" + (isError ? " mcsm-au-msg--error" : "");
  }

  function renderPanel(panel) {
    var lang = panel.getAttribute("data-mcsm-au-lang") || "zhCN";
    var tr = t(lang);
    var sw = panel.querySelector(".mcsm-au-switch");
    var stateEl = panel.querySelector(".mcsm-au-state");
    var hintEl = panel.querySelector(".mcsm-au-hint");
    if (!sw || !stateEl || !hintEl) return;

    panel.classList.toggle("is-on", state.enabled);
    sw.setAttribute("aria-checked", state.enabled ? "true" : "false");
    sw.className = "mcsm-au-switch" + (state.enabled ? " is-on" : "");
    sw.disabled = state.busy || !state.loaded;
    stateEl.textContent = state.enabled ? tr.on : tr.off;
    stateEl.className = "mcsm-au-state" + (state.enabled ? " is-on" : "");
    hintEl.textContent = state.enabled ? tr.onHint : tr.offHint;
    hintEl.className = "mcsm-au-hint" + (state.enabled ? " is-on" : "");

    var refreshBtn = panel.querySelector(".mcsm-au-refresh-btn");
    if (refreshBtn) {
      refreshBtn.disabled = state.infoLoading;
      refreshBtn.className = "mcsm-au-refresh-btn" + (state.infoLoading ? " is-loading" : "");
    }

    var currentEl = panel.querySelector(".mcsm-au-current-value");
    var onlineEl = panel.querySelector(".mcsm-au-online-value");
    var statusEl = panel.querySelector(".mcsm-au-compare-status");
    var onlineCard = panel.querySelector(".mcsm-au-online-card");

    var info = state.info;
    var currentVersion = info && info.currentVersion ? String(info.currentVersion) : "";
    var onlineVersion = info && info.onlineVersion ? String(info.onlineVersion) : "";

    if (!currentVersion) {
      var m = textOf(panel.parentNode).match(/v?(\d+\.\d+(?:\.\d+)*)/);
      if (m) currentVersion = m[1];
    }

    currentEl.textContent = currentVersion ? "v" + currentVersion : tr.unknown;
    onlineEl.textContent = onlineVersion
      ? "v" + onlineVersion
      : state.infoLoading
        ? tr.checking
        : tr.notFetched;

    onlineCard.classList.remove("has-update", "no-update");
    statusEl.className = "mcsm-au-compare-status";

    if (state.infoLoading) {
      statusEl.textContent = tr.checking;
    } else if (state.infoError && !info) {
      statusEl.textContent = fmt(tr.compareError, { msg: state.infoError });
      statusEl.classList.add("is-error");
    } else if (info) {
      if (info.updateAvailable && onlineVersion) {
        statusEl.textContent = fmt(tr.compareCanUpdate, { v: onlineVersion });
        statusEl.classList.add("has-update");
        onlineCard.classList.add("has-update");
      } else if (info.error) {
        statusEl.textContent = fmt(tr.compareError, { msg: info.error });
        statusEl.classList.add("is-error");
      } else {
        statusEl.textContent =
          tr.upToDate + (onlineVersion ? " (v" + onlineVersion + ")" : "");
        statusEl.classList.add("is-ok");
        onlineCard.classList.add("no-update");
      }
    } else if (state.infoError) {
      statusEl.textContent = fmt(tr.compareError, { msg: state.infoError });
      statusEl.classList.add("is-error");
    } else {
      statusEl.textContent = "";
    }
  }

  // ---- Update button lock (when feature OFF) ----

  function isInsidePanel(el) {
    return !!(el && el.closest && el.closest(PANEL_SELECTOR));
  }

  function findActionButton(box) {
    var tr = t(detectLang(box));
    var buttons = box.querySelectorAll("button");
    for (var i = 0; i < buttons.length; i++) {
      var btn = buttons[i];
      if (isInsidePanel(btn)) continue;
      if (btn.classList.contains("ant-btn-dangerous")) return btn;
    }
    for (var j = 0; j < buttons.length; j++) {
      var b = buttons[j];
      if (isInsidePanel(b)) continue;
      var txt = textOf(b);
      if (txt === "更新面板" || txt === "Update Panel" || txt === tr.title) return b;
    }
    return null;
  }

  function findRefreshButton(box) {
    var buttons = box.querySelectorAll("button");
    for (var i = 0; i < buttons.length; i++) {
      var btn = buttons[i];
      if (isInsidePanel(btn)) continue;
      if (btn.classList.contains("ant-btn-dangerous")) continue;
      var txt = textOf(btn);
      if (/刷新|重新整理|Refresh/i.test(txt)) return btn;
    }
    return null;
  }

  function applyUpdateButtonLock(box) {
    var btn = findActionButton(box);
    if (!btn) return;
    if (state.loaded && !state.enabled) {
      if (btn.getAttribute("data-mcsm-au-locked") !== "1") {
        btn.setAttribute("data-mcsm-au-natural-disabled", btn.disabled ? "1" : "0");
      }
      btn.setAttribute("data-mcsm-au-locked", "1");
      btn.setAttribute("aria-disabled", "true");
      btn.classList.add("mcsm-au-action-locked");
      if (!btn.disabled) btn.disabled = true;
    } else if (btn.getAttribute("data-mcsm-au-locked") === "1" && state.enabled) {
      var natural = btn.getAttribute("data-mcsm-au-natural-disabled");
      btn.classList.remove("mcsm-au-action-locked");
      btn.removeAttribute("data-mcsm-au-locked");
      btn.removeAttribute("data-mcsm-au-natural-disabled");
      btn.removeAttribute("aria-disabled");
      if (natural === "0") btn.disabled = false;
    }
  }

  function hideOriginalSummary(box) {
    var items = box.querySelectorAll(".ant-form-item");
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (isInsidePanel(item)) continue;
      var h5 = item.querySelector("h5");
      if (!h5) continue;
      var txt = textOf(h5);
      if (txt !== "面板更新" && txt !== "Panel Update") continue;
      item.classList.add("mcsm-au-orig-panel-item");
      var content = item.querySelector(".ant-form-item-control-input-content");
      if (!content) continue;
      var notes = content.querySelector(".update-notes-box");
      if (notes) {
        item.classList.remove("mcsm-au-orig-empty");
      } else {
        item.classList.add("mcsm-au-orig-empty");
      }
    }
  }

  function decorateUpdateConfirmModal() {
    var modals = document.querySelectorAll(".ant-modal-confirm");
    for (var i = 0; i < modals.length; i++) {
      var modal = modals[i];
      if (modal.getAttribute("data-mcsm-au-warned") === "1") continue;
      var txt = textOf(modal);
      var isUpdateConfirm = /更新面板|Update Panel/.test(txt);
      if (!isUpdateConfirm) continue;
      var body =
        modal.querySelector(".ant-modal-confirm-content") ||
        modal.querySelector(".ant-modal-confirm-body") ||
        modal.querySelector(".ant-modal-body");
      if (!body) continue;
      var lang = /Auto Update|Update Panel/.test(txt) ? "en" : "zhCN";
      if (/自動更新/.test(txt)) lang = "zhTW";
      var warn = document.createElement("div");
      warn.className = "mcsm-au-modal-warning";
      warn.textContent = t(lang).modalWarning;
      body.appendChild(warn);
      modal.setAttribute("data-mcsm-au-warned", "1");
    }
  }

  function applyStateToDom() {
    var boxes = findAutoUpdateBoxes();
    for (var i = 0; i < boxes.length; i++) {
      var panel = boxes[i].querySelector(PANEL_SELECTOR);
      if (panel) renderPanel(panel);
      hideOriginalSummary(boxes[i]);
      applyUpdateButtonLock(boxes[i]);
    }
    decorateUpdateConfirmModal();
  }

  // ---- Confirmation dialog ----

  function closeConfirmModal() {
    var existing = document.querySelector(".mcsm-au-modal-mask");
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
  }

  // 与面板 antd Modal 一致的退场动画（zoom/fade 各 0.2s），动画结束后再移除节点。
  function closeConfirmModalAnimated() {
    var existing = document.querySelector(".mcsm-au-modal-mask");
    if (!existing || existing.classList.contains("is-leaving")) return;
    existing.classList.add("is-leaving");
    var done = false;
    function finish() {
      if (done) return;
      done = true;
      if (existing.parentNode) existing.parentNode.removeChild(existing);
    }
    existing.addEventListener("animationend", finish);
    // 兜底：animationend 可能因标签页隐藏等原因不触发
    setTimeout(finish, 400);
  }

  function openEnableConfirm(lang) {
    var tr = t(lang);
    closeConfirmModal();
    var mask = document.createElement("div");
    mask.className = "mcsm-au-modal-mask";
    mask.innerHTML =
      '<div class="mcsm-au-modal-card" role="dialog" aria-modal="true">' +
      '<div class="mcsm-au-modal-title"></div>' +
      '<div class="mcsm-au-modal-content"></div>' +
      '<div class="mcsm-au-modal-warning"></div>' +
      '<div class="mcsm-au-modal-actions">' +
      '<button type="button" class="mcsm-au-modal-btn mcsm-au-modal-cancel"></button>' +
      '<button type="button" class="mcsm-au-modal-btn mcsm-au-modal-ok"></button>' +
      "</div>" +
      "</div>";

    mask.querySelector(".mcsm-au-modal-title").textContent = tr.confirmTitle;
    mask.querySelector(".mcsm-au-modal-content").textContent = tr.confirmBody;
    mask.querySelector(".mcsm-au-modal-warning").textContent = tr.confirmWarning;
    var cancelBtn = mask.querySelector(".mcsm-au-modal-cancel");
    var okBtn = mask.querySelector(".mcsm-au-modal-ok");
    cancelBtn.textContent = tr.confirmCancel;
    okBtn.textContent = tr.confirmOk;

    function onKey(ev) {
      if (ev.key === "Escape") close();
    }
    function close() {
      document.removeEventListener("keydown", onKey);
      closeConfirmModalAnimated();
    }
    cancelBtn.addEventListener("click", close);
    okBtn.addEventListener("click", function () {
      close();
      saveEnabled(true, lang);
    });
    mask.addEventListener("click", function (ev) {
      if (ev.target === mask) close();
    });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(mask);
    cancelBtn.focus();
  }

  // ---- Save ----

  function setAllPanelsMsg(msg, isError) {
    var panels = document.querySelectorAll(PANEL_SELECTOR);
    for (var i = 0; i < panels.length; i++) setMsg(panels[i], msg, isError);
  }

  function saveEnabled(target, langHint) {
    if (state.busy || !state.loaded) return;
    var lang = langHint || "zhCN";
    var tr = t(lang);
    state.busy = true;
    applyStateToDom();
    setAllPanelsMsg(tr.saving, false);
    var nextLayout = null;

    fetchLayout()
      .then(function (layout) {
        if (!isLayoutArray(layout)) throw new Error("Invalid layout config");
        var page = findSettingsPage(layout);
        if (!page) {
          page = { page: "__settings__", items: [], theme: {} };
          layout.push(page);
        }
        if (!page.theme || typeof page.theme !== "object") page.theme = {};
        page.theme.autoUpdate = !!target;
        nextLayout = layout;
        return fetchToken();
      })
      .then(function (token) {
        var url = LAYOUT_API + (token ? "?token=" + encodeURIComponent(token) : "");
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
      .then(function () {
        state.busy = false;
        state.enabled = !!target;
        applyStateToDom();
        setAllPanelsMsg(tr.saved, false);
        try {
          sessionStorage.setItem(REOPEN_KEY, "1");
        } catch (e) {
          /* ignore */
        }
        setTimeout(function () {
          window.location.reload();
        }, 350);
      })
      .catch(function (err) {
        state.busy = false;
        applyStateToDom();
        setAllPanelsMsg(
          fmt(tr.saveFailed, { msg: err && err.message ? err.message : tr.saveFailGeneric }),
          true
        );
      });
  }

  // ---- Reopen auto-update tab after reload ----

  function maybeReopenTab() {
    var flag = false;
    try {
      flag = sessionStorage.getItem(REOPEN_KEY) === "1";
      if (flag) sessionStorage.removeItem(REOPEN_KEY);
    } catch (e) {
      flag = false;
    }
    if (!flag) return;
    var attempts = 0;
    var timer = setInterval(function () {
      attempts++;
      var titleRe = /自动更新|自動更新|Auto Update/i;
      var tabs = document.querySelectorAll(".ant-tabs-tab");
      for (var i = 0; i < tabs.length; i++) {
        if (titleRe.test(textOf(tabs[i]))) {
          tabs[i].click();
          clearInterval(timer);
          return;
        }
      }
      var btns = document.querySelectorAll(".left-menu .btn");
      for (var j = 0; j < btns.length; j++) {
        if (titleRe.test(textOf(btns[j]))) {
          btns[j].click();
          clearInterval(timer);
          return;
        }
      }
      if (attempts > 120) clearInterval(timer);
    }, 100);
  }

  // ---- Boot ----

  function inject() {
    var boxes = findAutoUpdateBoxes();
    for (var i = 0; i < boxes.length; i++) {
      var box = boxes[i];
      if (box.querySelector(PANEL_SELECTOR)) continue;
      var form = box.querySelector("form.ant-form") || box.querySelector("form");
      if (!form) continue;
      var lang = detectLang(box);
      var panel = createPanel(box, lang);
      if (form.firstChild) form.insertBefore(panel, form.firstChild);
      else form.appendChild(panel);
      renderPanel(panel);
      if (!state.infoRequested && !state.infoLoading) {
        fetchPanelInfo();
      }
    }
    applyStateToDom();
  }

  function scheduleInject() {
    if (injectTimer) return;
    injectTimer = setTimeout(function () {
      injectTimer = null;
      inject();
    }, 40);
  }

  // Capture click on the update action button while the feature is OFF
  // (extra protection for re-rendered DOM / late-applied disabled state).
  document.addEventListener(
    "click",
    function (ev) {
      var target = ev.target;
      var btn = target && target.closest ? target.closest("button") : null;
      if (!btn) return;
      var box = btn.closest(".content-box");
      if (!box || !/自动更新|自動更新|Auto Update/i.test(textOf(box.querySelector("h4")))) return;
      if (btn !== findActionButton(box)) return;
      if (state.loaded && state.enabled) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      applyUpdateButtonLock(box);
      var tr = t(detectLang(box));
      var panel = box.querySelector(PANEL_SELECTOR);
      if (panel) setMsg(panel, tr.updateBtnLockedHint, true);
    },
    true
  );

  function boot() {
    var observer = null;
    if (window.MutationObserver) {
      observer = new MutationObserver(scheduleInject);
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
    refreshState();
    scheduleInject();
    maybeReopenTab();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
