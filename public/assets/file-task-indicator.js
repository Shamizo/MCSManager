/* 文件任务进行中指示条（压缩/解压等文件任务）
 *
 * daemon 不上报压缩进度百分比，但 /api/files/status 的 instanceFileTask 计数
 * 会随任务开始(≥1)/结束(0)变化。本脚本轮询该接口：
 *   - 检测到任务开始 → 右下角浮层显示「文件任务进行中 + 已用时」+ 动画条
 *   - 任务结束 → 浮层显示「已完成」约 2.5s 后自动消失
 * 仅在文件管理器页（URL 带 daemonId+instanceId）轮询，其余页面不请求。
 */
(function () {
  "use strict";

  var POLL_MS = 1500;
  var timer = null;
  var taskSeen = false;
  var taskStartAt = 0;
  var el = null;
  var elapsedTimer = null;

  function qs(name) {
    var m = location.hash.match(new RegExp("[?&]" + name + "=([^&]+)"));
    return m ? decodeURIComponent(m[1]) : "";
  }

  function hasFileCtx() {
    return Boolean(qs("daemonId") && qs("instanceId"));
  }

  function ensureEl() {
    if (el && el.parentNode) return el;
    el = document.createElement("div");
    el.id = "mcsm-file-task-indicator";
    el.style.cssText =
      "position:fixed;right:22px;bottom:22px;z-index:2100;min-width:230px;" +
      "background:var(--background-color-white,#fff);color:var(--color-gray-12,#141414);" +
      "border:1px solid var(--color-gray-5,#d9d9d9);border-radius:8px;padding:12px 16px;" +
      "box-shadow:0 6px 16px rgba(0,0,0,.16),0 3px 6px -4px rgba(0,0,0,.2);font-size:13px;" +
      "font-family:system-ui,sans-serif;display:none;";
    el.innerHTML =
      '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">' +
      '<span class="fti-spinner" style="width:14px;height:14px;border:2px solid rgba(22,119,255,.25);' +
      'border-top-color:#1677ff;border-radius:50%;display:inline-block;animation:fti-rotate 1s linear infinite"></span>' +
      '<b class="fti-title">文件任务进行中</b>' +
      '<span class="fti-elapsed" style="margin-left:auto;opacity:.65;font-variant-numeric:tabular-nums">0s</span>' +
      "</div>" +
      '<div style="height:5px;border-radius:3px;background:var(--color-gray-4,rgba(0,0,0,.1));overflow:hidden">' +
      '<div class="fti-bar" style="height:100%;width:35%;border-radius:3px;background:#1677ff;' +
      'animation:fti-slide 1.4s ease-in-out infinite"></div></div>' +
      '<div class="fti-note" style="margin-top:7px;opacity:.6;font-size:12px">压缩 / 解压任务由节点后台执行</div>';
    var st = document.createElement("style");
    st.textContent =
      "@keyframes fti-rotate{to{transform:rotate(360deg)}}" +
      "@keyframes fti-slide{0%{margin-left:-35%}100%{margin-left:100%}}";
    el.appendChild(st);
    document.body.appendChild(el);
    return el;
  }

  function fmt(sec) {
    var m = Math.floor(sec / 60);
    var r = sec % 60;
    return m > 0 ? m + "分" + r + "秒" : r + "s";
  }

  function show(text, done) {
    var e = ensureEl();
    e.style.display = "block";
    var title = e.querySelector(".fti-title");
    var spin = e.querySelector(".fti-spinner");
    var bar = e.querySelector(".fti-bar");
    if (done) {
      title.textContent = "文件任务已完成";
      spin.style.display = "none";
      bar.style.animation = "none";
      bar.style.width = "100%";
      bar.style.background = "#52c41a";
      e.querySelector(".fti-note").textContent = "";
      clearTimeout(show.hideT);
      show.hideT = setTimeout(hide, 2500);
    } else {
      title.textContent = text || "文件任务进行中";
      spin.style.display = "inline-block";
      bar.style.animation = "";
      bar.style.background = "#1677ff";
      show.hideT && clearTimeout(show.hideT);
    }
  }

  function hide() {
    if (el) el.style.display = "none";
    if (elapsedTimer) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
  }

  function startElapsed() {
    if (elapsedTimer) return;
    taskStartAt = Date.now();
    elapsedTimer = setInterval(function () {
      if (!el || el.style.display === "none") return;
      var e = el.querySelector(".fti-elapsed");
      if (e) e.textContent = fmt(Math.floor((Date.now() - taskStartAt) / 1000));
    }, 1000);
  }

  function poll() {
    if (!hasFileCtx()) {
      hide();
      return;
    }
    var url =
      "./api/files/status?daemonId=" + qs("daemonId") + "&uuid=" + qs("instanceId");
    fetch(url, {
      headers: { "X-Requested-With": "XMLHttpRequest" },
      credentials: "same-origin",
      cache: "no-store"
    })
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        var d = j && j.data;
        var running = d && Number(d.instanceFileTask || 0) > 0;
        if (running && !taskSeen) {
          taskSeen = true;
          show("文件任务进行中");
          startElapsed();
        } else if (running && taskSeen) {
          show("文件任务进行中");
        } else if (!running && taskSeen) {
          taskSeen = false;
          if (elapsedTimer) clearInterval(elapsedTimer);
          elapsedTimer = null;
          show(null, true); // 已完成
        }
      })
      .catch(function () {});
  }

  function tick() {
    if (timer) clearTimeout(timer);
    try {
      poll();
    } catch (e) {}
    if (hasFileCtx()) timer = setTimeout(tick, POLL_MS);
  }

  function boot() {
    window.addEventListener("hashchange", function () {
      taskSeen = false;
      hide();
      tick();
    });
    tick();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
