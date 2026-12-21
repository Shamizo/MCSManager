/* 启动服务端前检查 eula.txt：若为 eula=false → 用 mcsm 原生 Modal.confirm
 * 弹出「同意 Minecraft® EULA 协议」（提示语抄自 Pterodactyl 汉化版），
 * 点击「我接受」写入 eula=true 并自动继续启动；「不接受」则取消启动。
 * 全程使用面板原生 antd UI，不手绘弹窗。 */
(function () {
  "use strict";

  var BYPASS = "data-eula-bypass";
  var EULA_FILE = "eula.txt";
  var busy = false;

  function textOf(el) {
    return (el && el.textContent ? el.textContent : "").replace(/\s+/g, " ").trim();
  }

  function qsFromHash(name) {
    var m = (location.hash || "").match(new RegExp("[?&]" + name + "=([^&]+)"));
    return m ? decodeURIComponent(m[1]) : "";
  }

  function getToken() {
    return fetch("./api/auth/token", {
      headers: { "X-Requested-With": "XMLHttpRequest" },
      credentials: "same-origin"
    })
      .then(function (r) { return r.json(); })
      .then(function (j) { return String((j && j.data) || ""); });
  }

  // 读取实例根目录文件原始内容
  function readFile(name) {
    var daemonId = qsFromHash("daemonId");
    var instanceId = qsFromHash("instanceId");
    if (!daemonId || !instanceId) return Promise.reject(new Error("无法获取实例信息"));
    return getToken().then(function (token) {
      var q =
        "daemonId=" + encodeURIComponent(daemonId) +
        "&uuid=" + encodeURIComponent(instanceId) +
        "&file_name=/" + encodeURIComponent(name) +
        "&token=" + encodeURIComponent(token);
      return fetch("./api/files/download?" + q, {
        method: "POST",
        headers: { "X-Requested-With": "XMLHttpRequest" },
        credentials: "same-origin"
      })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j || !j.data || !j.data.password) throw new Error("获取文件凭据失败");
          return fetch(location.origin + "/download/" + encodeURIComponent(j.data.password) + "/" + encodeURIComponent(name), {
            credentials: "same-origin"
          });
        });
    }).then(function (resp) {
      if (!resp.ok) throw new Error("读取 eula.txt 失败 HTTP " + resp.status);
      return resp.text();
    });
  }

  // 写入文件（先 touch 保证存在，再 PUT，target 为实例内相对路径）
  function writeFile(name, text) {
    var daemonId = qsFromHash("daemonId");
    var instanceId = qsFromHash("instanceId");
    return getToken().then(function (token) {
      var q =
        "daemonId=" + encodeURIComponent(daemonId) +
        "&uuid=" + encodeURIComponent(instanceId) +
        "&token=" + encodeURIComponent(token);
      var headers = { "X-Requested-With": "XMLHttpRequest", "Content-Type": "application/json" };
      return fetch("./api/files/touch?" + q, {
        method: "POST",
        headers: headers,
        credentials: "same-origin",
        body: JSON.stringify({ target: name })
      })
        .then(function (r) { return r.json(); })
        .then(function () {
          return fetch("./api/files?" + q, {
            method: "PUT",
            headers: headers,
            credentials: "same-origin",
            body: JSON.stringify({ target: name, text: text })
          });
        })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j || Number(j.status) !== 200) throw new Error("写入 eula.txt 失败");
        });
    });
  }

  function nativeError(msg) {
    try {
      var M = window.__MCSM__;
      if (M && M.modal && M.modal.error) {
        M.modal.error({
          centered: true,
          closable: true,
          title: M.t ? M.t("TXT_CODE_permission.forbiddenInstance") : "[Forbidden] [中间件] 参数不正确或非法访问实例",
          content: String(msg)
        });
        return;
      }
    } catch (e) {}
    window.alert(msg);
  }

  // 在原生弹窗内容里把 EULA 文本变成可点链接（仅为补链接，UI 仍是原生 modal）
  function linkify() {
    document.querySelectorAll(".ant-modal-confirm-content").forEach(function (n) {
      if (n.getAttribute("data-eula-linked") === "1") return;
      var t = textOf(n);
      if (!/我接受/.test(t) || !/EULA/.test(t)) return;
      n.innerHTML =
        '请点击下面的 "我接受" 来表示你同意 ' +
        '<a href="https://www.minecraft.net/eula" target="_blank" rel="noreferrer noopener" style="color:#1677ff">Minecraft® EULA 协议</a>' +
        "，否则服务器将无法正常启动";
      n.setAttribute("data-eula-linked", "1");
    });
  }
  if (window.MutationObserver) {
    new MutationObserver(linkify).observe(document.documentElement, { childList: true, subtree: true });
  }

  function isStartButton(btn) {
    if (!btn || !/^(开启|启动)$/.test(textOf(btn))) return false;
    var row = btn.closest("div.mb-24");
    return !!(row && row.querySelectorAll(".ant-btn").length >= 2);
  }

  function reClick(btn, autoConfirm) {
    // Vue 重渲染后原节点可能已失效，重新查询当前开启按钮
    var fresh = null;
    var all = document.querySelectorAll("button.ant-btn");
    for (var i = 0; i < all.length; i++) {
      if (!/^(开启|启动)$/.test(textOf(all[i]))) continue;
      var row = all[i].closest("div.mb-24");
      if (row && row.querySelectorAll(".ant-btn").length >= 2) { fresh = all[i]; break; }
    }
    if (!fresh) fresh = btn;
    fresh.setAttribute(BYPASS, "1");
    fresh.click();
    setTimeout(function () { fresh.removeAttribute(BYPASS); }, 0);

    // 真正「一键」：同意 EULA 后自动点掉面板原生的 Popconfirm「确 定」
    if (autoConfirm) {
      var tries = 0;
      var timer = setInterval(function () {
        var pop = document.querySelector(".ant-popconfirm");
        if (pop && /你确定要执行此操作吗/.test(textOf(pop))) {
          var yes = null;
          var bs = pop.querySelectorAll("button");
          for (var j = 0; j < bs.length; j++) {
            if (/确\s*定/.test(textOf(bs[j]))) { yes = bs[j]; break; }
          }
          if (yes) { clearInterval(timer); yes.click(); return; }
        }
        if (++tries > 30) clearInterval(timer);
      }, 50);
    }
  }

  // 终端页找一个「开启」按钮（控制台触发时用，同意 EULA 后自动重启实例）
  function findStartButton() {
    var all = document.querySelectorAll("button.ant-btn");
    for (var i = 0; i < all.length; i++) {
      if (!/^(开启|启动)$/.test(textOf(all[i]))) continue;
      var row = all[i].closest("div.mb-24");
      if (row && row.querySelectorAll(".ant-btn").length >= 2) return all[i];
    }
    return null;
  }

  var eulaShown = false; // 防止控制台重复输出导致重复弹窗
  function askEula(btn, fromConsole) {
    if (fromConsole && eulaShown) return;
    if (fromConsole) eulaShown = true;
    var M = window.__MCSM__;
    if (!M || !M.modal || !M.modal.confirm) {
      if (btn) reClick(btn); // 原生组件未就绪时放行
      return;
    }
    M.modal.confirm({
      centered: true,
      title: "同意 Minecraft® EULA 协议",
      content: '请点击下面的 "我接受" 来表示你同意 https://www.minecraft.net/eula，否则服务器将无法正常启动',
      okText: "我接受",
      cancelText: "不接受",
      onOk: function () {
        return writeFile(EULA_FILE, "eula=true\n")
          .then(function () {
            // 等原生 EULA 弹窗销毁动画结束后再重放/重启，否则会被弹窗层吞掉
            setTimeout(function () {
              if (btn) {
                reClick(btn, true);
              } else if (fromConsole) {
                // 控制台触发：同意后自动重启实例
                var tries = 0;
                function start() {
                  var s = findStartButton();
                  if (s) {
                    reClick(s, true);
                  } else if (++tries < 20) {
                    setTimeout(start, 500); // 等终端页渲染
                  } else {
                    // 始终找不到按钮（如从卡片页启动）：提示用户 eula 已同意，请手动启动
                    try {
                      var M2 = window.__MCSM__;
                      if (M2 && M2.modal && M2.modal.success) {
                        M2.modal.success({ centered: true, title: "EULA 已同意", content: "已写入 eula=true，请点击「开启」重新启动实例。" });
                      }
                    } catch (e) {}
                  }
                }
                start();
              }
            }, 300);
          })
          .catch(function (err) {
            nativeError("同意 EULA 失败：" + (err && err.message ? err.message : "未知错误"));
            eulaShown = false;
          });
      },
      onCancel: function () {
        // 与翼龙一致：不接受则保持离线，不自动启动
        eulaShown = false;
      }
    });
    setTimeout(linkify, 60);
  }

  function intercept(ev) {
    var t = ev.target;
    var btn = t && t.closest ? t.closest("button.ant-btn") : null;
    if (!btn) return;
    if (btn.closest("[" + BYPASS + "]")) return;
    if (busy) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      return;
    }
    if (!isStartButton(btn)) return;

    ev.preventDefault();
    ev.stopPropagation();
    if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();

    busy = true;
    readFile(EULA_FILE)
      .then(function (text) {
        busy = false;
        if (/\beula\s*=\s*true\b/i.test(text)) {
          reClick(btn); // 已同意，正常启动
        } else {
          askEula(btn); // eula=false 或无 eula=true → 弹窗
        }
      })
      .catch(function () {
        busy = false;
        reClick(btn); // 读不到文件（非 MC 实例等）放行，不干扰原生流程
      });
  }

  document.addEventListener("click", intercept, true);

  // 控制台兜底（翼龙原版做法）：早期 hook 脚本 eula-socket-hook.js 在 <head> 捕获到
  // 服务端输出的 EULA 文本后置 window.__eulaConsoleHit=true。这里轮询它并弹窗。
  // 这样无论从「开启」按钮还是实例卡片启动，只要服务端输出 EULA 提示就会弹窗。
  var consoleHitSeen = false;
  setInterval(function () {
    if (!window.__eulaConsoleHit || consoleHitSeen) return;
    if (eulaShown || busy) return;
    consoleHitSeen = true;
    askEula(null, true); // 无按钮模式：同意后写 eula=true 并自动重启
  }, 700);
})();
