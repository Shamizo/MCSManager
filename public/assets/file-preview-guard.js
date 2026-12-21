/* 文件管理器点击行为处理
 * 1) *.log.gz → 双重流程预览：
 *    拉取下载 passport → fetch 原始字节 → DecompressionStream('gzip') 解压
 *    → PUT /api/files 写入临时文件 .mcsm_log_preview.txt（先 touch 再写，file/edit 校验要求目标已存在）
 *    → 登记 window.__mcsmPreviewMap[完整路径] → bypass 重放点击
 *    → 面板原生编辑器打开临时文件（标题显示原 .log.gz 名）
 *    → MutationObserver 隐藏该编辑器的「保存」按钮（只读）
 * 2) 其他压缩类文件：静默拦截（点击/双击无反应、无提示）
 * 3) 普通文件 / 目录：不干预，面板原生行为
 * 解压内容超 2MB 自动截断（防大日志卡死）。
 */
(function () {
  "use strict";

  var RE = /\.(zip|jar|war|ear|apk|tar|gz|tgz|bz2|xz|zst|7z|rar|iso|br|lz4|sz|db|db3|sqlite|sqlite2|sqlite3|sqlitedb|h2|mdb|accdb)$/i;
  var LOG_GZ = /\.log\.gz$/i;
  var BYPASS = "data-fpg-bypass";
  var CAP = 2 * 1024 * 1024;
  var TEMP_NAME = ".mcsm_log_preview.txt";
  var toastTimer = null;

  function textOf(el) {
    return (el && el.textContent ? el.textContent : "").replace(/\s+/g, " ").trim();
  }

  function qsFromHash(name) {
    var m = (location.hash || "").match(new RegExp("[?&]" + name + "=([^&]+)"));
    return m ? decodeURIComponent(m[1]) : "";
  }

  function currentCwd() {
    var parts = [];
    document.querySelectorAll(".file-breadcrumbs-item").forEach(function (e) {
      var t = textOf(e);
      if (t) parts.push(t);
    });
    var p = parts.join("").replace(/\/{2,}/g, "/");
    if (!p) p = "/";
    if (!/\/$/.test(p)) p += "/";
    return p;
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

  // 优先使用 mcsm 自带的 antd message（原生 UI），未就绪时回退到自绘 toast
  function nativeMsg(msg, type) {
    try {
      var M = window.__MCSM__;
      if (M && M.message && typeof M.message[type || "error"] === "function") {
        M.message[type || "error"](String(msg));
        return;
      }
    } catch (e) {}
    var old = document.getElementById("mcsm-fpg-toast");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var t = document.createElement("div");
    t.id = "mcsm-fpg-toast";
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

  function gunzip(resp) {
    var reader = resp.body.pipeThrough(new DecompressionStream("gzip")).getReader();
    var chunks = [];
    var total = 0;
    var capped = false;
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) {
          var buf = new Uint8Array(total);
          var off = 0;
          for (var i = 0; i < chunks.length; i++) {
            buf.set(chunks[i], off);
            off += chunks[i].length;
          }
          return {
            text: new TextDecoder("utf-8", { fatal: false }).decode(buf),
            capped: capped
          };
        }
        total += r.value.length;
        chunks.push(r.value);
        if (total >= CAP) {
          capped = true;
          try {
            reader.cancel();
          } catch (e) {}
          return { capped: true };
        }
        return pump();
      });
    }
    return pump();
  }

  function previewLogGz(link) {
    var name = textOf(link);
    var cwd = currentCwd();
    var fullPath = cwd + name;
    var tempPath = TEMP_NAME;
    var daemonId = qsFromHash("daemonId");
    var instanceId = qsFromHash("instanceId");
    if (!daemonId || !instanceId) return;
    getToken()
      .then(function (token) {
        var q =
          "daemonId=" + encodeURIComponent(daemonId) +
          "&uuid=" + encodeURIComponent(instanceId) +
          "&file_name=" + encodeURIComponent(fullPath) +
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
        if (!resp.body) throw new Error("浏览器不支持流式读取");
        return gunzip(resp);
      })
      .then(function (gz) {
        if (gz.capped) {
          showTooLargeModal(name);
          return;
        }
        return getToken().then(function (token) {
          var q =
            "daemonId=" + encodeURIComponent(daemonId) +
            "&uuid=" + encodeURIComponent(instanceId) +
            "&token=" + encodeURIComponent(token);
          return fetch("./api/files/touch?" + q, {
            method: "POST",
            headers: { "X-Requested-With": "XMLHttpRequest", "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ target: tempPath })
          })
            .then(function (r) {
              return r.json();
            })
            .then(function () {
              return fetch("./api/files?" + q, {
                method: "PUT",
                headers: {
                  "X-Requested-With": "XMLHttpRequest",
                  "Content-Type": "application/json"
                },
                credentials: "same-origin",
                body: JSON.stringify({ target: tempPath, text: gz.text })
              })
                .then(function (r) {
                  return r.json();
                })
                .then(function (j) {
                  if (!j || Number(j.status) !== 200) throw new Error(j && j.data ? String(j.data) : "写入临时文件失败");
                  window.__mcsmPreviewMap = window.__mcsmPreviewMap || {};
                  window.__mcsmPreviewMap[fullPath] = { path: tempPath, name: name };
                  link.setAttribute(BYPASS, "1");
                  link.click();
                  setTimeout(function () {
                    link.removeAttribute(BYPASS);
                  }, 0);
                  if (gz.capped) showToast("日志过大，仅显示前 2MB 内容");
                });
            });
        });
      })
      .catch(function (err) {
        showToast("预览失败：" + (err && err.message ? err.message : "未知错误"));
      });
  }

  // ---- 大日志拒绝预览弹窗（优先 mcsm 原生 Modal.error，未就绪时回退自绘） ----
  function showTooLargeModal(name) {
    try {
      var M = window.__MCSM__;
      if (M && M.modal && M.modal.error) {
        var ttl = M.t ? M.t("TXT_CODE_permission.forbiddenInstance") : "[Forbidden] [中间件] 参数不正确或非法访问实例";
        M.modal.error({
          centered: true,
          closable: true,
          title: ttl,
          content: "日志 " + name + " 解压后超过 2MB，面板不支持大日志在线预览。请使用文件列表中的「下载」按钮下载原文件后在本地查看。"
        });
        return;
      }
    } catch (e) {}
    var dark = document.body.classList.contains("app-dark-theme");
    var old = document.getElementById("mcsm-log-toolarge");
    if (old) old.remove();
    var overlay = document.createElement("div");
    overlay.id = "mcsm-log-toolarge";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.45);" +
      "display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,sans-serif;";
    overlay.innerHTML =
      '<div style="background:var(--background-color-white,#fff);color:var(--color-gray-12,rgba(0,0,0,.88));' +
      'width:min(440px,92%);border-radius:8px;box-shadow:0 12px 40px rgba(0,0,0,.35);overflow:hidden;' +
      'animation:mcsm-ant-zoom-in .2s cubic-bezier(.08,.82,.17,1) both">' +
      '<div style="display:flex;align-items:center;gap:10px;padding:16px 20px 0">' +
      '<span style="color:#faad14;font-size:22px;line-height:1">' +
      '<svg viewBox="64 64 896 896" width="22" height="22" fill="currentColor" aria-hidden="true">' +
      '<path d="M512 64C264.6 64 64 264.6 64 512s200.6 448 448 448 448-200.6 448-448S759.4 64 512 64zm0 820c-205.4 0-372-166.6-372-372s166.6-372 372-372 372 166.6 372 372-166.6 372-372 372z"></path>' +
      '<path d="M464 688a48 48 0 1096 0 48 48 0 10-96 0zm24-112h48c4.4 0 8-3.6 8-8V296c0-4.4-3.6-8-8-8h-48c-4.4 0-8 3.6-8 8v272c0 4.4 3.6 8 8 8z"></path></svg></span>' +
      '<b style="font-size:16px">日志过大，无法在线预览</b></div>' +
      '<div style="padding:10px 20px 4px;font-size:13.5px;line-height:1.8;opacity:.85">日志 <b>' + name + "</b> 解压后超过 2MB，面板不支持大日志在线预览。<br>" +
      "请使用文件列表中的「下载」按钮下载原文件后在本地查看。</div>" +
      '<div style="display:flex;justify-content:flex-end;padding:10px 20px 16px">' +
      '<button data-r="ok" style="padding:5px 18px;border-radius:6px;border:1px solid #1677ff;background:#1677ff;color:#fff;font-size:14px;cursor:pointer">知道了</button>' +
      "</div>";
    overlay.addEventListener("click", function (ev) {
      if (ev.target === overlay || (ev.target.getAttribute && ev.target.getAttribute("data-r") === "ok")) {
        if (overlay.parentNode) overlay.remove();
      }
    });
    document.body.appendChild(overlay);
  }

  // ---- 隐藏 .log.gz 预览编辑器的「保存」按钮 ----
  function hideSaveButtons() {
    var modals = document.querySelectorAll(".ant-modal");
    for (var i = 0; i < modals.length; i++) {
      var modal = modals[i];
      if (!(modal.offsetWidth || modal.offsetHeight)) continue;
      var title = modal.querySelector(".ant-modal-title, .ant-modal-confirm-title");
      var isLogGz = title && /\.log\.gz$/i.test(textOf(title));
      var footBtns = modal.querySelectorAll(".ant-modal-footer button, .ant-modal-confirm-btns button");
      for (var j = 0; j < footBtns.length; j++) {
        var b = footBtns[j];
        if (isLogGz) {
          if (b.getAttribute("data-fpg-hidden") !== "1") {
            b.setAttribute("data-fpg-hidden", "1");
            b.style.display = "none";
          }
        } else if (b.getAttribute("data-fpg-hidden") === "1") {
          b.removeAttribute("data-fpg-hidden");
          b.style.display = "";
        }
      }
    }
  }

  function handler(ev) {
    var link = ev.target && ev.target.closest ? ev.target.closest(".file-name") : null;
    if (!link) return;
    if (link.getAttribute(BYPASS) === "1") return;
    var name = textOf(link);
    if (LOG_GZ.test(name)) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      previewLogGz(link);
      return;
    }
    if (RE.test(name)) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
    }
  }

  document.addEventListener("click", handler, true);
  document.addEventListener("dblclick", handler, true);

  // 操作栏「编辑」：db/jar/zip 等压缩或数据库文件不允许编辑，弹 mcsm 原生错误框（UI 同款，文案自定义）
  var EDIT_BLOCK_RE = RE;
  var lastRightName = "";
  var lastOpName = "";

  // 记录当前行文件名：右键 / 点「操作」下拉时
  document.addEventListener("contextmenu", function (ev) {
    var tr = ev.target && ev.target.closest ? ev.target.closest("tr") : null;
    var link = tr ? tr.querySelector(".file-name") : null;
    lastRightName = link ? textOf(link) : "";
  }, true);
  document.addEventListener("click", function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest("button") : null;
    if (!btn || !/^操作/.test(textOf(btn))) return;
    var tr = btn.closest("tr");
    var link = tr ? tr.querySelector(".file-name") : null;
    if (link) lastOpName = textOf(link);
  }, true);

  var lastBlockName = "";
  var lastBlockAt = 0;
  function showEditBlocked(name) {
    // mousedown/click 多监听器会重复触发，同一文件短时间只弹一次
    var now = Date.now();
    if (lastBlockName === name && now - lastBlockAt < 800) return;
    lastBlockName = name;
    lastBlockAt = now;
    var title = "不支持编辑该文件";
    var content = "文件 " + name + " 为数据库或压缩文件，面板不支持在线编辑。请使用「下载」将文件下载到本地后编辑。";
    try {
      var M = window.__MCSM__;
      if (M && M.modal && M.modal.error) {
        M.modal.error({ centered: true, closable: true, title: title, content: content });
        return;
      }
    } catch (e) {}
    window.alert(title + "\n" + content);
  }

  function closeDropdownMenu() {
    // 同步直接隐藏当前可见的下拉菜单（真机上 antd 的「点外部关闭」未必触发，不能只靠合成事件）
    function hideNow() {
      document.querySelectorAll(".ant-dropdown").forEach(function (el) {
        if (el.offsetWidth || el.style.display !== "none") el.style.display = "none";
      });
    }
    hideNow();
    setTimeout(hideNow, 0);
    setTimeout(hideNow, 100);
  }

  function blockEdit(ev, name) {
    if (!name || !EDIT_BLOCK_RE.test(name)) return false;
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
    closeDropdownMenu();
    showEditBlocked(name);
    return true;
  }

  function editGuard(ev) {
    var t = ev.target;
    // 1) 桌面端操作栏的编辑图标按钮
    var btn = t && t.closest ? t.closest("button") : null;
    if (btn) {
      var isEdit =
        btn.getAttribute("aria-label") === "edit" ||
        (btn.querySelector && (btn.querySelector(".anticon-edit") || btn.querySelector('[aria-label="edit"]')));
      if (isEdit) {
        var tr = btn.closest("tr");
        var link = tr ? tr.querySelector(".file-name") : null;
        if (blockEdit(ev, link ? textOf(link) : "")) return;
      }
    }
    // 2) 「操作」下拉菜单 / 右键菜单中的文本「编辑」（移动端下拉在 portal 中，用 lastOpName/lastRightName 定位文件）
    var item = t && t.closest ? t.closest("li[role=menuitem], .ant-dropdown-menu-item, .ant-menu-item, .ant-dropdown-menu-title-content") : null;
    if (item && textOf(item) === "编辑") {
      var inTr = item.closest("tr");
      var inLink = inTr ? inTr.querySelector(".file-name") : null;
      blockEdit(ev, inLink ? textOf(inLink) : (lastOpName || lastRightName));
    }
  }

  // mousedown + click 双阶段拦截（部分组件在 mousedown 就打开编辑器）
  document.addEventListener("mousedown", editGuard, true);
  document.addEventListener("click", editGuard, true);

  // 对每个新出现的编辑按钮直接挂捕获监听，彻底绕开 Vue 的处理器注册顺序
  function bindEditButtons() {
    document.querySelectorAll(".ant-table-row button, .file-row button").forEach(function (btn) {
      if (btn.getAttribute("data-edit-guard") === "1") return;
      var isEdit =
        btn.getAttribute("aria-label") === "edit" ||
        (btn.querySelector && (btn.querySelector(".anticon-edit") || btn.querySelector('[aria-label="edit"]')));
      if (!isEdit) return;
      btn.setAttribute("data-edit-guard", "1");
      function guard(ev) {
        var tr = btn.closest("tr");
        var link = tr ? tr.querySelector(".file-name") : null;
        blockEdit(ev, link ? textOf(link) : "");
      }
      btn.addEventListener("mousedown", guard, true);
      btn.addEventListener("click", guard, true);
    });
  }
  if (window.MutationObserver) {
    new MutationObserver(function () { bindEditButtons(); }).observe(document.documentElement, { childList: true, subtree: true });
  }
  bindEditButtons();

  // 「操作 → 压缩」未勾选任何文件时，自动勾选当前行文件，避免反人类的「请先选择文件」
  document.addEventListener("click", function (ev) {
    var t = ev.target;
    var item = t && t.closest ? t.closest(".ant-dropdown-menu-item, li[role=menuitem], .ant-menu-item") : null;
    if (!item || !/^压缩$/.test(textOf(item))) return;
    var checked = document.querySelectorAll(".ant-table-selection-column input.ant-checkbox-input:checked");
    if (checked.length) return; // 用户已勾选，保持原样
    if (!lastOpName) return;
    var links = document.querySelectorAll(".file-name");
    var link = null;
    for (var i = 0; i < links.length; i++) {
      if (textOf(links[i]) === lastOpName) { link = links[i]; break; }
    }
    if (!link) return;
    var tr = link.closest("tr");
    var cb = tr ? tr.querySelector("input.ant-checkbox-input") : null;
    if (cb && !cb.checked) cb.click();
  }, true);

  var obsT = null;
  function schedule() {
    if (obsT) return;
    obsT = setTimeout(function () {
      obsT = null;
      hideSaveButtons();
    }, 60);
  }

  if (window.MutationObserver) {
    var observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", schedule);
  } else {
    schedule();
  }
})();
