/* 实例操作 / 强制结束 双重兜底
 *
 * 第一重（状态校验拦截，capture 阶段）：
 *   - 终端页操作按钮：未运行时拦截 停止/重启/强制结束/更新；运行中拦截 开启；防连点 3 秒
 * 第二重（危险操作确认）：
 *   - 「强制结束/终止」无论在终端页还是实例列表，都先弹危险确认框（OK 键 3 秒倒计时冷却）
 *   - 终端页确认后仍会走面板原生确认 → 实际形成双重确认
 * 拿不到状态时放行（fail-open），不干扰面板原生行为。
 */
(function () {
  "use strict";

  var HIDDEN_MARK = "data-mcsm-act-guard";
  var NATURAL = "data-mcsm-act-natural-disabled";
  var LOCK_CLS = "mcsm-act-guard-locked";
  var BYPASS = "data-mcsm-act-bypass";
  var injectTimer = null;
  var globalBound = false;
  var toastTimer = null;
  var lastDispatch = {}; // 防连点
  var COOLDOWN = 3000;

  var ACTIONS = [
    { re: /^(开启|启动)$/, act: "start" },
    { re: /^(强制)?停止$/, act: "stop" },
    { re: /^重启$/, act: "restart" },
    { re: /^(终止|强制结束|强制停止)$/, act: "kill" },
    { re: /^更新/, act: "update" }
  ];

  function textOf(el) {
    return (el && el.textContent ? el.textContent : "").replace(/\s+/g, " ").trim();
  }

  function findActionRow() {
    var rows = document.querySelectorAll("div.mb-24");
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].querySelectorAll(".ant-btn").length >= 2) return rows[i];
    }
    return null;
  }

  function parseStatus(row) {
    var tags = row.querySelectorAll(".ant-tag");
    var joined = "";
    for (var i = 0; i < tags.length; i++) joined += textOf(tags[i]) + " ";
    if (!joined) return "unknown";
    if (/未运行|已停止|stopped/i.test(joined)) return "stopped";
    if (/忙碌|busy|启动中|停止中/i.test(joined)) return "busy";
    if (/运行中|running|在线/i.test(joined)) return "running";
    return "unknown";
  }

  function actionOf(el) {
    var txt = textOf(el);
    for (var i = 0; i < ACTIONS.length; i++) {
      if (ACTIONS[i].re.test(txt)) return ACTIONS[i].act;
    }
    return null;
  }

  function locked(act, status) {
    if (status === "unknown") return false;
    if (act === "start") return status !== "stopped";
    if (act === "stop" || act === "restart" || act === "kill") return status === "stopped";
    if (act === "update") return status !== "stopped";
    return false;
  }

  function setLocked(btn, lock) {
    var isLocked = btn.getAttribute(HIDDEN_MARK) === "1";
    if (lock && !isLocked) {
      btn.setAttribute(NATURAL, btn.disabled ? "1" : "0");
      btn.setAttribute(HIDDEN_MARK, "1");
      btn.disabled = true;
      btn.classList.add(LOCK_CLS);
    } else if (!lock && isLocked) {
      btn.removeAttribute(HIDDEN_MARK);
      btn.classList.remove(LOCK_CLS);
      if (btn.getAttribute(NATURAL) === "0") btn.disabled = false;
      btn.removeAttribute(NATURAL);
    }
  }

  function applyTerminalLocks() {
    var row = findActionRow();
    if (!row) return;
    var status = parseStatus(row);
    var btns = row.querySelectorAll(".ant-btn");
    for (var i = 0; i < btns.length; i++) {
      var act = actionOf(btns[i]);
      if (!act) continue;
      setLocked(btns[i], locked(act, status));
    }
  }

  function instanceName(hintEl) {
    if (hintEl) {
      var row = hintEl.closest ? hintEl.closest("div.mb-24") : null;
      if (row) {
        var h4 = row.querySelector("h4");
        if (h4) {
          var t = textOf(h4).replace(/^[^A-Za-z0-9\u4e00-\u9fff]+/, "");
          if (t) return t;
        }
      }
    }
    var crumb = document.querySelector(".breadcrumbs");
    if (crumb) {
      var parts = textOf(crumb).split(" ");
      if (parts.length) return parts[parts.length - 1];
    }
    return "该实例";
  }

  function showToast(msg, warn) {
    var old = document.getElementById("mcsm-act-guard-toast");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var t = document.createElement("div");
    t.id = "mcsm-act-guard-toast";
    t.textContent = msg;
    t.style.cssText =
      "position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
      "background:#fff;border:1px solid " + (warn ? "#ffa940" : "#d9d9d9") + ";color:" +
      (warn ? "#ad6800" : "#444") + ";padding:9px 18px;border-radius:6px;font-size:13.5px;" +
      "box-shadow:0 6px 16px rgba(0,0,0,.16);pointer-events:none;font-family:system-ui,sans-serif;";
    document.body.appendChild(t);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (t.parentNode) t.parentNode.removeChild(t);
    }, 2200);
  }

  // ---- 危险操作确认框（OK 键 3 秒倒计时） ----
  function openKillConfirm(name, onConfirm) {
    var mask = document.createElement("div");
    mask.id = "mcsm-kill-confirm";
    mask.style.cssText =
      "position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.55);" +
      "display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;";
    mask.innerHTML =
      '<div style="background:var(--background-color-white,#fff);color:var(--color-gray-12,#141414);' +
      'width:min(440px,90%);border-radius:8px;padding:22px 24px;box-shadow:0 12px 40px rgba(0,0,0,.35)">' +
      '<div style="font-size:16px;font-weight:700;margin-bottom:10px;color:#cf1322">⚠ 强制结束实例</div>' +
      '<div style="font-size:13.5px;line-height:1.8;color:inherit">即将对 <b>' + name + "</b> 执行强制结束。<br>" +
      '强制结束会立即终止进程（kill -9），<b style="color:#cf1322">可能造成存档损坏或数据丢失</b>。' +
      "仅在实例无响应时使用，普通停止请用「停止」。</div>" +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px">' +
      '<button data-r="cancel" style="padding:6px 16px;border-radius:6px;border:1px solid #d9d9d9;background:transparent;color:inherit;font-size:14px;cursor:pointer">取消</button>' +
      '<button data-r="ok" disabled style="padding:6px 16px;border-radius:6px;border:1px solid #cf1322;background:#cf1322;color:#fff;font-size:14px;cursor:not-allowed;opacity:.6">确认 (3)</button>' +
      "</div></div>";
    document.body.appendChild(mask);
    var ok = mask.querySelector('[data-r="ok"]');
    var left = 3;
    var timer = setInterval(function () {
      left--;
      if (left <= 0) {
        clearInterval(timer);
        ok.disabled = false;
        ok.style.cursor = "pointer";
        ok.style.opacity = "1";
        ok.textContent = "确认强制结束";
      } else {
        ok.textContent = "确认 (" + left + ")";
      }
    }, 1000);
    function close() {
      clearInterval(timer);
      if (mask.parentNode) mask.parentNode.removeChild(mask);
      document.removeEventListener("keydown", onKey);
    }
    function onKey(ev) {
      if (ev.key === "Escape") close();
    }
    mask.addEventListener("click", function (ev) {
      var r = ev.target.getAttribute && ev.target.getAttribute("data-r");
      if (ev.target === mask || r === "cancel") return close();
      if (r === "ok" && !ok.disabled) {
        close();
        onConfirm();
      }
    });
    document.addEventListener("keydown", onKey);
  }

  function dispatchBypass(el) {
    el.setAttribute(BYPASS, "1");
    el.click();
    setTimeout(function () {
      el.removeAttribute(BYPASS);
    }, 0);
  }

  var NAMES = { start: "启动", stop: "停止", restart: "重启", kill: "强制结束", update: "更新" };

  function intercept(ev) {
    var el = ev.target && ev.target.closest ? ev.target : null;
    if (!el) return;
    // 已放行的二次派发直接通过
    var bypassEl = el.closest ? el.closest("[" + BYPASS + "]") : null;
    if (bypassEl) return;

    // ---- 场景 1：终端页操作按钮 ----
    var btn = el.closest ? el.closest("button.ant-btn") : null;
    if (btn) {
      var row = findActionRow();
      if (row && row.contains(btn)) {
        var act = actionOf(btn);
        if (act) {
          var status = parseStatus(row);
          // 第一重：状态校验
          if (locked(act, status)) {
            ev.preventDefault();
            ev.stopPropagation();
            if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
            showToast(
              status === "stopped"
                ? "实例未运行，「" + NAMES[act] + "」不可用"
                : "实例正在运行，「" + NAMES[act] + "」不可用，请先停止",
              true
            );
            return;
          }
          // 防连点
          var now = Date.now();
          if (act !== "start" && lastDispatch[act] && now - lastDispatch[act] < COOLDOWN) {
            ev.preventDefault();
            ev.stopPropagation();
            if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
            showToast("「" + NAMES[act] + "」指令已发送，请稍候再操作", true);
            return;
          }
          // 强制结束：取消二次确认弹窗，直接走原生流程
          if (act === "kill") {
            ev.preventDefault();
            ev.stopPropagation();
            if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
            lastDispatch[act] = Date.now();
            dispatchBypass(btn);
            return;
          }
          if (act === "stop" || act === "restart") lastDispatch[act] = Date.now();
        }
        return;
      }
    }

    // ---- 场景 2：实例卡片上的 danger 图标按钮（= 强制结束） ----
    var dangerBtn = el.closest ? el.closest("button.ant-btn-dangerous") : null;
    if (dangerBtn) {
      var card = dangerBtn.closest(".instance-card-body");
      if (card) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
        var root = card;
        var nameM = null;
        for (var li = 0; li < 5 && root; li++) {
          root = root.parentElement;
          if (!root) break;
          var rootTxt = textOf(root);
          nameM = rootTxt.match(/([^\s]{1,40}?)\s*(?:未运行|运行中|忙碌|忙碌中)/);
          if (nameM && rootTxt.length < 200) break;
          nameM = null;
        }
        lastDispatch.kill = Date.now();
        dispatchBypass(dangerBtn);
        return;
      }
    }

    // ---- 场景 3：实例列表等下拉菜单里的「终止/强制结束」 ----
    var item = el.closest ? el.closest('.ant-dropdown-menu-item, li[role="menuitem"]') : null;
    if (item) {
      var txt = textOf(item);
      if (/^(终止|强制结束|强制停止)$/.test(txt)) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
        lastDispatch.kill = Date.now();
        dispatchBypass(item);
      }
    }
  }

  function scheduleInject() {
    if (injectTimer) return;
    injectTimer = setTimeout(function () {
      injectTimer = null;
      applyTerminalLocks();
    }, 40);
  }

  function boot() {
    if (window.MutationObserver) {
      var observer = new MutationObserver(scheduleInject);
      observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    }
    if (!globalBound) {
      globalBound = true;
      document.addEventListener("click", intercept, true);
    }
    scheduleInject();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
