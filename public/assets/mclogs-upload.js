/* mclo.gs 日志上传：由 mount 补丁的右键菜单项调用（window.__mclogsUploadConfirm）
 * 弹窗：原生 antd Modal.confirm 的 DOM 结构 + 全内联样式兜底
 *   —— 类名保证原生观感（cssinjs 已注入时），内联样式保证未注入时也居中/有边框/有动画
 */
(function () {
  "use strict";

  var API = "https://api.mclo.gs/1/log";
  var lastMouse = { x: 0, y: 0 };

  // antd Modal 的 mousePosition：记录最后一次鼠标按下位置作为 zoom 原点
  document.addEventListener("mousedown", function (ev) {
    lastMouse.x = ev.clientX;
    lastMouse.y = ev.clientY;
  }, true);

  var ICON_EXCLAMATION =
    '<path d="M512 64C264.6 64 64 264.6 64 512s200.6 448 448 448 448-200.6 448-448S759.4 64 512 64zm0 820c-205.4 0-372-166.6-372-372s166.6-372 372-372 372 166.6 372 372-166.6 372-372 372z"></path>' +
    '<path d="M464 688a48 48 0 1096 0 48 48 0 10-96 0zm24-112h48c4.4 0 8-3.6 8-8V296c0-4.4-3.6-8-8-8h-48c-4.4 0-8 3.6-8 8v272c0 4.4 3.6 8 8 8z"></path>';
  var ICON_CHECK =
    '<path d="M699 353h-46.9c-10.2 0-19.9 4.9-25.9 13.3L469 584.3l-71.2-98.8c-6-8.3-15.6-13.3-25.9-13.3H325c-6.5 0-10.3 7.4-6.5 12.7l124.6 172.8a31.8 31.8 0 0051.7 0l210.6-292c3.9-5.3.1-12.7-6.4-12.7z"></path>' +
    '<path d="M512 64C264.6 64 64 264.6 64 512s200.6 448 448 448 448-200.6 448-448S759.4 64 512 64zm0 820c-205.4 0-372-166.6-372-372s166.6-372 372-372 372 166.6 372 372-166.6 372-372 372z"></path>';

  function qsFromHash(name) {
    var m = (location.hash || "").match(new RegExp("[?&]" + name + "=([^&]+)"));
    return m ? decodeURIComponent(m[1]) : "";
  }

  function getToken() {
    return fetch("./api/auth/token", {
      headers: { "X-Requested-With": "XMLHttpRequest" },
      credentials: "same-origin"
    })
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        return String((j && j.data) || "");
      });
  }

  // ---- 直接抄 antd 的 motion 实现（Modal.confirm 同款 zoom/fade） ----
  function ensureKeyframes() {
    if (document.getElementById("mclogs-kf")) return;
    var st = document.createElement("style");
    st.id = "mclogs-kf";
    st.textContent =
      "@keyframes antZoomIn{0%{transform:scale(.2);opacity:0}100%{transform:scale(1);opacity:1}}" +
      "@keyframes antZoomOut{0%{transform:scale(1)}100%{transform:scale(.2);opacity:0}}" +
      "@keyframes antFadeIn{0%{opacity:0}100%{opacity:1}}" +
      "@keyframes antFadeOut{0%{opacity:1}100%{opacity:0}}" +
      ".ant-zoom-enter,.ant-zoom-appear,.ant-zoom-leave{animation-duration:.2s;animation-fill-mode:both;animation-play-state:paused}" +
      ".ant-zoom-enter.ant-zoom-enter-active,.ant-zoom-appear.ant-zoom-appear-active{animation-name:antZoomIn;animation-play-state:running}" +
      ".ant-zoom-leave.ant-zoom-leave-active{animation-name:antZoomOut;animation-play-state:running;pointer-events:none}" +
      ".ant-zoom-enter,.ant-zoom-appear{transform:scale(0);transform-origin:0% 0%;opacity:0;animation-timing-function:cubic-bezier(.23,1,.32,1)}" +
      ".ant-zoom-leave{animation-timing-function:cubic-bezier(.755,.05,.855,.06)}" +
      ".ant-fade-enter,.ant-fade-appear,.ant-fade-leave{animation-duration:.2s;animation-fill-mode:both;animation-play-state:paused}" +
      ".ant-fade-enter.ant-fade-enter-active,.ant-fade-appear.ant-fade-appear-active{animation-name:antFadeIn;animation-play-state:running}" +
      ".ant-fade-leave.ant-fade-leave-active{animation-name:antFadeOut;animation-play-state:running;pointer-events:none}" +
      ".ant-fade-enter,.ant-fade-appear{opacity:0;animation-timing-function:linear}" +
      ".ant-fade-leave{animation-timing-function:linear}";
    document.head.appendChild(st);
  }

  // ---- 原生 antd confirm 结构 + 内联样式兜底 ----
  function showAntdConfirm(opts) {
    ensureKeyframes();
    var old = document.getElementById("mclogs-confirm");
    if (old) old.remove();
    var dark = document.body.classList.contains("app-dark-theme");
    var bg = dark ? "#1f1f1f" : "#fff";
    var fg = dark ? "rgba(255,255,255,.88)" : "rgba(0,0,0,.88)";
    var wrap = document.createElement("div");
    wrap.id = "mclogs-confirm";
    wrap.style.cssText =
      "position:fixed;inset:0;z-index:2147483646;" +
      "display:flex;align-items:flex-start;justify-content:center;padding:100px 16px 16px;" +
      "overflow-y:auto;font-family:system-ui,sans-serif;";
    wrap.innerHTML =
      '<div class="ant-modal-mask mcsm-mask ant-fade-enter" style="position:absolute;inset:0;background:rgba(0,0,0,.45)"></div>' +
      '<div class="ant-modal ant-modal-confirm ant-modal-confirm-confirm ant-zoom-enter" role="dialog"' +
      ' style="position:relative;width:min(416px,calc(100vw - 32px));background:' + bg + ';color:' + fg + ';' +
      'border-radius:8px;box-shadow:0 6px 16px rgba(0,0,0,.14),0 3px 6px -4px rgba(0,0,0,.12),0 9px 28px 8px rgba(0,0,0,.05)">' +
      '<div class="ant-modal-content" style="background:transparent;padding:20px 24px 16px">' +
      '<div class="ant-modal-body" style="padding:0">' +
      '<div class="ant-modal-confirm-body-wrapper">' +
      '<div class="ant-modal-confirm-body" style="display:flex;align-items:flex-start;gap:12px">' +
      '<span class="anticon ' + (opts.type === "success" ? "anticon-check-circle" : "anticon-exclamation-circle") + '"' +
      ' style="flex:0 0 auto;font-size:22px;line-height:1;color:' + (opts.type === "success" ? "#52c41a" : "#faad14") + '">' +
      '<svg width="22" height="22" fill="currentColor" aria-hidden="true" viewBox="64 64 896 896">' +
      (opts.type === "success" ? ICON_CHECK : ICON_EXCLAMATION) + "</svg></span>" +
      '<div style="flex:1;min-width:0">' +
      '<span class="ant-modal-confirm-title" style="display:block;font-size:16px;font-weight:600;line-height:1.4;margin-bottom:8px">' + opts.title + "</span>" +
      '<div class="ant-modal-confirm-content" style="font-size:13.5px;line-height:1.8;color:' + fg + '">' + opts.contentHTML + "</div>" +
      "</div></div>" +
      '<div class="ant-modal-confirm-btns" style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px">' +
      '<button class="ant-btn ant-btn-default ant-btn-lg" data-r="cancel" type="button"' +
      ' style="height:36px;padding:6px 20px;border-radius:6px;border:1px solid ' + (dark ? "#434343" : "#d9d9d9") + ';background:transparent;color:' + fg + ';font-size:14px;cursor:pointer">' +
      (opts.cancelText || "取 消") + "</button>" +
      '<button class="ant-btn ant-btn-lg' + (opts.type === "confirm" ? " ant-btn-dangerous" : opts.okPrimary !== false ? " ant-btn-primary" : "") + '" data-r="ok" type="button"' +
      ' style="height:36px;padding:6px 20px;border-radius:6px;border:1px solid ' +
      (opts.type === "confirm" ? (dark ? "#ff7875" : "#cf1322") : opts.okPrimary === false ? (dark ? "#434343" : "#d9d9d9") : "#1677ff") + ';' +
      'background:transparent;color:' +
      (opts.type === "confirm" ? (dark ? "#ff7875" : "#cf1322") : opts.okPrimary === false ? fg : "#1677ff") + ';font-size:14px;cursor:pointer">' +
      (opts.okText || "确 定") + "</button>" +
      "</div></div></div></div></div>";
    document.body.appendChild(wrap);
    // antd 源码：transformOrigin = 鼠标点击位置 - 弹窗左上角（从触发点向中心展开）
    var card = wrap.querySelector(".ant-modal");
    var mask = wrap.querySelector(".mcsm-mask");
    var rect = card.getBoundingClientRect();
    card.style.transformOrigin =
      Math.round(lastMouse.x - rect.left) + "px " + Math.round(lastMouse.y - rect.top) + "px";
    // antd motion 的 class dance：enter → 强制回流 → enter-active
    void card.offsetWidth;
    card.classList.add("ant-zoom-enter-active");
    mask.classList.add("ant-fade-enter-active");

    var okBtn = wrap.querySelector('[data-r="ok"]');
    var cancelBtn = wrap.querySelector('[data-r="cancel"]');
    function closeWithAnim(callback) {
      card.classList.remove("ant-zoom-enter", "ant-zoom-enter-active");
      mask.classList.remove("ant-fade-enter", "ant-fade-enter-active");
      card.classList.add("ant-zoom-leave");
      mask.classList.add("ant-fade-leave");
      void card.offsetWidth;
      card.classList.add("ant-zoom-leave-active");
      mask.classList.add("ant-fade-leave-active");
      setTimeout(function () {
        wrap.remove();
        if (callback) callback();
      }, 200);
    }
    if (okBtn) okBtn.addEventListener("click", function () {
      closeWithAnim(opts.onOk);
    });
    if (cancelBtn) cancelBtn.addEventListener("click", function () {
      closeWithAnim();
    });
    wrap.addEventListener("click", function (ev) {
      if (ev.target === wrap || ev.target.classList.contains("mcsm-mask")) closeWithAnim();
    });
    document.addEventListener("keydown", function onKey(ev) {
      if (ev.key === "Escape") {
        document.removeEventListener("keydown", onKey);
        closeWithAnim();
      }
    });
  }

  function showResult(name, j) {
    showAntdConfirm({
      type: "success",
      title: "已上传到 mclo.gs",
      okText: "打开链接",
      cancelText: "关 闭",
      onOk: function () {
        window.open(j.url, "_blank", "noopener");
      },
      contentHTML:
        '<div style="font-size:13px;opacity:.75;margin-bottom:8px">文件：' + name +
        "　|　" + (j.lines || "?") + " 行　|　" + Math.round((j.size || 0) / 1024) + " KB</div>" +
        '<div style="padding:9px 12px;border-radius:6px;background:rgba(22,119,255,.08);border:1px solid rgba(22,119,255,.35);margin-bottom:6px">' +
        '<a href="' + j.url + '" target="_blank" rel="noopener" style="color:#1677ff;font-size:13.5px;word-break:break-all;text-decoration:none">' + j.url + "</a></div>" +
        '链接长期有效（约 1 年），可直接分享给他人用于查看日志。'
    });
  }

  function showError(msg) {
    showAntdConfirm({
      type: "error",
      title: "上传到 mclo.gs 失败",
      okText: "关 闭",
      okPrimary: false,
      contentHTML: '<div style="color:#ff4d4f">' + msg + "</div>"
    });
  }

  function doUpload(rec) {
    var name = rec.name;
    var daemonId = qsFromHash("daemonId");
    var instanceId = qsFromHash("instanceId");
    if (!daemonId || !instanceId) return;
    getToken()
      .then(function (token) {
        var q =
          "daemonId=" + encodeURIComponent(daemonId) +
          "&uuid=" + encodeURIComponent(instanceId) +
          "&file_name=" + encodeURIComponent(rec.fullPath) +
          "&token=" + encodeURIComponent(token);
        return fetch("./api/files/download?" + q, {
          method: "POST",
          headers: { "X-Requested-With": "XMLHttpRequest" },
          credentials: "same-origin"
        })
          .then(function (r) {
            return r.json();
          })
          .then(function (j) {
            if (!j || !j.data || !j.data.password) throw new Error(j && j.data ? String(j.data) : "获取下载凭据失败");
            var url =
              location.protocol + "//" + j.data.addr + "/download/" + encodeURIComponent(j.data.password) + "/" + encodeURIComponent(name);
            return fetch(url, { credentials: "same-origin" });
          });
      })
      .then(function (resp) {
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        return resp.arrayBuffer().then(function (buf) {
          if (/\.log\.gz$/i.test(name)) {
            return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
          }
          return new TextDecoder("utf-8", { fatal: false }).decode(buf);
        });
      })
      .then(function (text) {
        var body = new URLSearchParams();
        body.set("content", text);
        return fetch(API, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: body.toString()
        }).then(function (r) {
          return r.json();
        });
      })
      .then(function (j) {
        if (j && j.success && j.url) {
          showResult(name, j);
        } else {
          showError((j && (j.error || j.message)) || "接口返回异常");
        }
      })
      .catch(function (err) {
        showError(err && err.message ? err.message : "网络错误");
      });
  }

  window.__mclogsUploadConfirm = function (rec) {
    showAntdConfirm({
      type: "confirm",
      title: "你确定要上传日志吗？",
      okText: "确 定",
      contentHTML:
        '<div style="color:#ff4d4f">即将把日志 <b>' + rec.name + "</b> 上传到 mclo.gs，生成公开链接。<br>上传后任何知道链接的人都可查看。是否继续？</div>",
      onOk: function () {
        doUpload(rec);
      }
    });
  };
})();
