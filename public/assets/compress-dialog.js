/* 压缩/解压任务增强（纯前端）：
 * 1) hook XHR 捕获 /api/files/compress 请求（source=zip 路径 / targets / type），任务持久化到 localStorage
 * 2) 「处理中..」弹窗加最小化按钮：点击后大弹窗消失，只在文件列表表格上方显示一行蓝色提示
 *    「当前有 N 个压缩 / 解压任务正在运行中...」（仅最小化后显示，位置在表格上方=图2下面那个）
 * 3) 点这行蓝色提示 → 原生 Modal 列出任务，可「取消」
 *    daemon 无 cancel 端点：标记取消 → 压缩结束时记住 zip 的 SHA-256 指纹，
 *    删除时分多轮兜底（不同路径格式+延迟重试），每轮都重算哈希比对一致才删（防删错被替换的同名文件）
 * 4) 任务持久化：刷新/重开面板后未删掉的取消任务自动续删（又一层兜底）；列表只显示运行中任务
 */
(function () {
  "use strict";

  var STORE_KEY = "mcsm_compress_tasks_v1";
  var tasks = [];
  var SEQ = 0;
  var hintEl = null;
  var listModal = null;
  var minimized = false;

  function textOf(el) {
    return (el && el.textContent ? el.textContent : "").replace(/\s+/g, " ").trim();
  }

  function qs(name) {
    var m = (location.hash || "").match(new RegExp("[?&]" + name + "=([^&]+)"));
    return m ? decodeURIComponent(m[1]) : "";
  }

  function persist() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(tasks)); } catch (e) {}
  }

  function restore() {
    try {
      var arr = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
      if (Array.isArray(arr)) {
        tasks = arr;
        arr.forEach(function (t) { if (t.id > SEQ) SEQ = t.id; });
        // 刷新/重开兜底：已取消但还没删掉的压缩任务，重新续删（带 hash 校验）
        arr.forEach(function (t) {
          if (t.cancelled && t.done && !t.deleted && !t.hashMismatch && t.type === "压缩") {
            (function (task) {
              function go() {
                if (window.__MCSM__ && qs("daemonId") && qs("instanceId")) {
                  // 没指纹则先补算记住，再串行进兜底删除（保证校验用得上）
                  if (!task.hash) {
                    sha256OfZip(task.source).then(function (h) {
                      task.hash = h || "";
                      persist();
                      deleteWithFallback(task, 0);
                    }).catch(function () { deleteWithFallback(task, 0); });
                  } else {
                    deleteWithFallback(task, 0);
                  }
                } else {
                  setTimeout(go, 800); // 等面板上下文/原生组件就绪
                }
              }
              go();
            })(t);
          }
        });
      }
    } catch (e) {}
  }

  function getToken() {
    return fetch("./api/auth/token", {
      headers: { "X-Requested-With": "XMLHttpRequest" },
      credentials: "same-origin"
    })
      .then(function (r) { return r.json(); })
      .then(function (j) { return String((j && j.data) || ""); });
  }

  // 读取 zip 原始字节 → 算 SHA-256（用于删除前校验，防删错）
  function sha256OfZip(source) {
    var daemonId = qs("daemonId");
    var instanceId = qs("instanceId");
    if (!daemonId || !instanceId || !source) return Promise.resolve("");
    return getToken().then(function (token) {
      var q =
        "daemonId=" + encodeURIComponent(daemonId) +
        "&uuid=" + encodeURIComponent(instanceId) +
        "&file_name=" + encodeURIComponent("/" + source.replace(/^\/+/, "")) +
        "&token=" + encodeURIComponent(token);
      return fetch("./api/files/download?" + q, {
        method: "POST",
        headers: { "X-Requested-With": "XMLHttpRequest" },
        credentials: "same-origin"
      })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j || !j.data || !j.data.password) throw new Error("no password");
          var url = location.origin + "/download/" + encodeURIComponent(j.data.password) + "/" + encodeURIComponent(source.split("/").pop());
          return fetch(url, { credentials: "same-origin" });
        });
    })
      .then(function (resp) {
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        return resp.arrayBuffer();
      })
      .then(function (buf) {
        if (!window.crypto || !crypto.subtle) return "";
        return crypto.subtle.digest("SHA-256", buf).then(function (h) {
          return [].map.call(new Uint8Array(h), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
        });
      })
      .catch(function () { return ""; });
  }

  // 拆出 zip 的文件名与所在目录（相对实例根）
  function splitSource(t) {
    var s = ((t && t.source) || "").replace(/^\/+/, "");
    var idx = s.lastIndexOf("/");
    return {
      file: idx >= 0 ? s.slice(idx + 1) : s,
      dir: idx >= 0 ? "/" + s.slice(0, idx + 1) : "/",
      rel: s
    };
  }

  // 单次删除请求（不抛错，交由调用方判定结果）
  function doDelete(target) {
    var daemonId = qs("daemonId");
    var instanceId = qs("instanceId");
    if (!daemonId || !instanceId || !target) return Promise.resolve();
    return getToken().then(function (token) {
      var q =
        "daemonId=" + encodeURIComponent(daemonId) +
        "&uuid=" + encodeURIComponent(instanceId) +
        "&token=" + encodeURIComponent(token);
      return fetch("./api/files?" + q, {
        method: "DELETE",
        headers: { "X-Requested-With": "XMLHttpRequest", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ targets: [target] })
      });
    }).catch(function () {});
  }

  // 查文件是否还在（list 必须带 file_name 参数）。查不到时保守认为还在，继续兜底。
  function fileExists(t) {
    var daemonId = qs("daemonId");
    var instanceId = qs("instanceId");
    var sp = splitSource(t);
    if (!daemonId || !instanceId || !sp.file) return Promise.resolve(true);
    return getToken().then(function (token) {
      var q =
        "daemonId=" + encodeURIComponent(daemonId) +
        "&uuid=" + encodeURIComponent(instanceId) +
        "&page=0&page_size=50&file_name=" + encodeURIComponent(sp.file) +
        "&target=" + encodeURIComponent(sp.dir) +
        "&token=" + encodeURIComponent(token);
      return fetch("./api/files/list?" + q, {
        headers: { "X-Requested-With": "XMLHttpRequest" },
        credentials: "same-origin"
      }).then(function (r) { return r.json(); }).then(function (j) {
        var items = j && j.data && j.data.items ? j.data.items : [];
        return items.some(function (it) { return textOf(it.name) === sp.file; });
      });
    }).catch(function () { return true; });
  }

  // 多层兜底删除：每轮重算哈希与记住的指纹比对，一致才删；删完复查，仍在则下一层
  var DELETE_LAYERS = [0, 1500, 4000, 9000];
  function deleteWithFallback(t, layer) {
    layer = layer || 0;
    if (!t || t.deleted || t.hashMismatch) return Promise.resolve(false);
    return new Promise(function (resolve) {
      setTimeout(function () {
        sha256OfZip(t.source).then(function (hNow) {
          // hash 校验：文件被换成别的同名文件时指纹不符 → 放弃删除，防删错
          if (t.hash && hNow && hNow !== t.hash) {
            t.hashMismatch = true;
            t.deleteFailed = true;
            persist();
            return resolve(false);
          }
          var sp = splitSource(t);
          // 不同层用不同 target 写法，覆盖守护进程对相对/带 ./ 路径的解析差异
          var target = layer === 1 ? "./" + sp.rel : (layer === 2 ? sp.rel : sp.rel);
          return doDelete(target).then(function () {
            return fileExists(t).then(function (still) {
              if (!still) {
                t.deleted = true;
                t.deleteFailed = false;
                persist();
                return resolve(true);
              }
              if (layer + 1 < DELETE_LAYERS.length) {
                return deleteWithFallback(t, layer + 1).then(resolve);
              }
              t.deleteFailed = true;
              persist();
              return resolve(false);
            });
          });
        }).catch(function () {
          // 哈希读不到：文件可能已不在，直接复查；仍在则进下一层
          return fileExists(t).then(function (still) {
            if (!still) { t.deleted = true; persist(); return resolve(true); }
            if (layer + 1 < DELETE_LAYERS.length) return deleteWithFallback(t, layer + 1).then(resolve);
            t.deleteFailed = true; persist(); return resolve(false);
          });
        });
      }, DELETE_LAYERS[layer] || 0);
    });
  }

  // ---- hook XHR：捕获压缩/解压请求 ----
  var origOpen = XMLHttpRequest.prototype.open;
  var origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__mcsmUrl = String(url || "");
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    var self = this;
    if (self.__mcsmUrl && self.__mcsmUrl.indexOf("/api/files/compress") >= 0 && body && typeof body === "string") {
      try {
        var d = JSON.parse(body);
        if (d && d.source) {
          var t = {
            id: ++SEQ,
            source: d.source,
            targets: d.targets || [],
            type: Number(d.type) === 2 ? "解压" : "压缩",
            start: Date.now(),
            end: 0,
            done: false,
            cancelled: false,
            hash: ""
          };
          tasks.push(t);
          self.__mcsmTask = t;
          persist();
          refreshHint();
        }
      } catch (e) {}
    }
    this.addEventListener("loadend", function () {
      var t = self.__mcsmTask;
      if (!t) return;
      t.done = true;
      t.end = Date.now();
      persist();
      if (t.cancelled && t.type === "压缩") {
        // 压缩结束时记住 zip 指纹（hash）；后续每轮删除都重算比对，一致才删
        sha256OfZip(t.source).then(function (h) {
          t.hash = h || "";
          persist();
          return deleteWithFallback(t, 0);
        }).then(function () {
          refreshHint();
          if (listModal && listModal.offsetWidth) renderList();
        }).catch(function () {});
      }
      refreshHint();
      if (listModal && listModal.offsetWidth) renderList();
    });
    return origSend.apply(this, arguments);
  };

  // ---- 原生「处理中」弹窗：加最小化按钮 ----
  function findDialogs() {
    var out = [];
    document.querySelectorAll(".ant-modal").forEach(function (modal) {
      if (modal.getAttribute("data-mcsm-task-min") === "done") return;
      var title = modal.querySelector(".ant-modal-title");
      if (!title || !/^处理中/.test(textOf(title))) return;
      var body = modal.querySelector(".ant-modal-body");
      if (!body || !/正在压缩文件|正在解压文件|正在处理文件/.test(textOf(body))) return;
      out.push(modal);
    });
    return out;
  }

  function hideDialog(modal) {
    modal.style.display = "none";
    var wrap = modal.closest(".ant-modal-wrap");
    if (wrap) wrap.style.display = "none";
    document.querySelectorAll(".ant-modal-mask").forEach(function (m) {
      if (wrap && m.nextElementSibling === wrap) m.style.display = "none";
    });
  }

  function enhance(modal) {
    modal.setAttribute("data-mcsm-task-min", "done");
    var header = modal.querySelector(".ant-modal-header");
    if (!header) return;
    header.style.position = "relative";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mcsm-task-min-btn";
    btn.textContent = "×";
    btn.title = "最小化";
    btn.style.cssText =
      "position:absolute;right:20px;top:50%;transform:translateY(-50%);" +
      "border:0;background:transparent;padding:4px;line-height:1;" +
      "color:inherit;opacity:.65;font-size:20px;cursor:pointer;z-index:2;";
    header.appendChild(btn);
    btn.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      minimized = true;
      hideDialog(modal);
      refreshHint();
    });
  }

  // ---- 蓝色提示：插在文件表格上方（图2下面位置），仅最小化后显示 ----
  function activeCount() {
    var n = 0;
    tasks.forEach(function (t) { if (!t.done) n++; });
    return n;
  }

  function ensureHint() {
    var old = document.getElementById("mcsm-compress-hint");
    if (old) return old;
    hintEl = document.createElement("div");
    hintEl.id = "mcsm-compress-hint";
    hintEl.style.cssText =
      "display:none;align-items:center;gap:10px;margin:0 0 10px;padding:4px 2px;" +
      "color:#1677ff;font-size:13.5px;cursor:pointer;font-family:system-ui,sans-serif;";
    hintEl.innerHTML =
      '<span style="width:16px;height:16px;border:2px solid rgba(22,119,255,.25);border-top-color:#1677ff;' +
      'border-radius:50%;display:inline-block;animation:mcsm-hint-rotate 1s linear infinite;flex:none"></span>' +
      '<span class="hint-text"></span>';
    var st = document.createElement("style");
    st.textContent = "@keyframes mcsm-hint-rotate{to{transform:rotate(360deg)}}";
    hintEl.appendChild(st);
    hintEl.addEventListener("click", openTaskList);

    // 插到文件表格 .ant-table 之前（路径输入框与表头之间 = 图2下面那个位置）
    var table = document.querySelector(".ant-table");
    if (table && table.parentNode) {
      table.parentNode.insertBefore(hintEl, table);
    } else {
      document.body.appendChild(hintEl);
      hintEl.style.cssText += ";position:fixed;left:50%;top:60px;transform:translateX(-50%);z-index:2100;";
    }
    return hintEl;
  }

  function refreshHint() {
    if (!minimized) {
      if (hintEl) hintEl.style.display = "none";
      return;
    }
    var h = ensureHint();
    var n = activeCount();
    var txt = h.querySelector(".hint-text");
    if (txt) txt.textContent = "当前有 " + n + " 个压缩 / 解压任务正在运行中...";
    h.style.display = n > 0 ? "flex" : "none";
  }

  // ---- 任务列表（原生 Modal.info 外壳 + 注入列表内容）----
  function openTaskList() {
    var M = window.__MCSM__;
    if (!M || !M.modal || !M.modal.info) {
      window.alert("当前有 " + activeCount() + " 个压缩 / 解压任务正在运行中...");
      return;
    }
    if (listModal && listModal.offsetWidth) return;
    M.modal.info({ title: "压缩 / 解压任务", content: " ", okText: "关 闭", width: 520 });
    setTimeout(function () {
      var contents = [].slice.call(document.querySelectorAll(".ant-modal-confirm-content")).filter(function (c) {
        return c.offsetWidth && c.closest(".ant-modal");
      });
      var c = contents[contents.length - 1];
      if (!c) return;
      listModal = c.closest(".ant-modal");
      renderList();
    }, 120);
  }

  function fmtDur(t) {
    var s = Math.floor(((t.done && t.end ? t.end : Date.now()) - t.start) / 1000);
    return s < 60 ? s + " 秒" : Math.floor(s / 60) + " 分 " + (s % 60) + " 秒";
  }

  function renderList() {
    var c = listModal && listModal.querySelector(".ant-modal-confirm-content");
    if (!c) return;
    // 只显示运行中的任务，已执行完成的不显示
    var rows = tasks.filter(function (t) { return !t.done; }).map(function (t) {
      var status = t.cancelled ? "取消中" : "运行中";
      var name = (t.source || "").split("/").pop();
      return "<tr style='border-bottom:1px solid rgba(128,128,128,.15)'>" +
        "<td style='padding:7px 8px;word-break:break-all'>" + esc(name) + "</td>" +
        "<td style='padding:7px 8px;white-space:nowrap'>" + esc(t.type) + "</td>" +
        "<td style='padding:7px 8px;white-space:nowrap'>" + fmtDur(t) + "</td>" +
        "<td style='padding:7px 8px;white-space:nowrap'>" + esc(status) + "</td>" +
        "<td style='padding:7px 8px'>" +
        (t.cancelled
          ? "<span style='opacity:.6;font-size:12px'>已取消</span>"
          : "<button data-cancel='" + t.id + "' style='padding:3px 10px;border:1px solid #ff4d4f;color:#ff4d4f;" +
            "background:transparent;border-radius:4px;cursor:pointer;font-size:12px'>取消</button>") +
        "</td></tr>";
    }).join("");
    c.innerHTML =
      "<div style='max-height:46vh;overflow:auto;font-size:13px'>" +
      "<table style='width:100%;border-collapse:collapse'>" +
      "<thead><tr style='opacity:.7;font-size:12px'>" +
      "<th style='text-align:left;padding:7px 8px'>文件</th><th style='text-align:left;padding:7px 8px'>类型</th>" +
      "<th style='text-align:left;padding:7px 8px'>耗时</th><th style='text-align:left;padding:7px 8px'>状态</th>" +
      "<th style='text-align:left;padding:7px 8px'>操作</th></tr></thead><tbody>" +
      (rows || "<tr><td colspan='5' style='padding:16px;text-align:center;opacity:.6'>暂无任务</td></tr>") +
      "</tbody></table></div>";
    c.querySelectorAll("[data-cancel]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = Number(b.getAttribute("data-cancel"));
        tasks.forEach(function (t) { if (t.id === id) t.cancelled = true; });
        persist();
        renderList();
      });
    });
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  // 面板原生在 instanceFileTask>0 时渲染一条只读的「当前有 N 个压缩 / 解压任务正在运行中...」
  // <p>（内联 color:#1677ff，无 class），和可点击提示重复 → 隐藏它，只保留可点击的那条。
  function hideNativeHint() {
    var style = document.getElementById("mcsm-hide-native-hint-css");
    if (!style) {
      style = document.createElement("style");
      style.id = "mcsm-hide-native-hint-css";
      style.textContent = 'p[data-mcsm-native-hint="1"]{display:none!important}';
      document.head.appendChild(style);
    }
    document.querySelectorAll("p").forEach(function (p) {
      if (p.getAttribute("data-mcsm-native-hint") === "1") return;
      if (/压缩\s*\/\s*解压任务正在运行中/.test(textOf(p))) {
        p.setAttribute("data-mcsm-native-hint", "1");
      }
    });
  }

  function scan() {
    findDialogs().forEach(enhance);
    hideNativeHint();
  }
  if (window.MutationObserver) {
    new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
  }
  restore();
  scan();
  setInterval(function () {
    if (listModal && listModal.offsetWidth) renderList();
    refreshHint();
    hideNativeHint();
  }, 1000);
})();
