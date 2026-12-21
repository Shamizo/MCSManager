/* 极早期加载（index.html <head> 最前）：hook 所有可能的终端数据通道，
 * 一旦捕获到服务端输出的 EULA 提示文本，就置 window.__eulaConsoleHit=true。
 * 真正的弹窗由 eula-guard.js 轮询这个标志完成（它在 body 末尾，有 UI 能力）。
 * 必须在 module 脚本之前执行，否则 socket.io 已注册好监听，hook 来不及。 */
(function () {
  "use strict";

  window.__eulaConsoleHit = false;

  function isEulaFrame(raw) {
    if (typeof raw !== "string") return false;
    var low = raw.toLowerCase();
    return (
      low.indexOf("you need to agree to the eula") >= 0 ||
      (low.indexOf("instance/stdout") >= 0 && low.indexOf("eula") >= 0 && low.indexOf("agree") >= 0)
    );
  }

  function hit() {
    window.__eulaConsoleHit = true;
  }

  // 1) WebSocket: addEventListener("message")
  if (window.WebSocket) {
    var origAdd = WebSocket.prototype.addEventListener;
    WebSocket.prototype.addEventListener = function (type, fn, opts) {
      if (type === "message") {
        var wrapped = function (ev) {
          try { if (ev && ev.data && isEulaFrame(String(ev.data))) hit(); } catch (e) {}
          return fn.apply(this, arguments);
        };
        return origAdd.call(this, type, wrapped, opts);
      }
      return origAdd.apply(this, arguments);
    };
    // 2) WebSocket: onmessage 赋值
    var d = Object.getOwnPropertyDescriptor(WebSocket.prototype, "onmessage");
    if (d && d.set) {
      Object.defineProperty(WebSocket.prototype, "onmessage", {
        configurable: true,
        get: d.get,
        set: function (fn) {
          if (typeof fn === "function") {
            return d.set.call(this, function (ev) {
              try { if (ev && ev.data && isEulaFrame(String(ev.data))) hit(); } catch (e) {}
              return fn.apply(this, arguments);
            });
          }
          return d.set.call(this, fn);
        }
      });
    }
  }

  // 3) XHR polling（socket.io 降级通道）：在响应文本里找 EULA
  if (window.XMLHttpRequest) {
    var origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u) {
      this.__eulaUrl = String(u || "");
      return origOpen.apply(this, arguments);
    };
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
      var self = this;
      if (self.__eulaUrl && /socket\.io|engine\.io/.test(self.__eulaUrl)) {
        this.addEventListener("load", function () {
          try { if (self.responseText && isEulaFrame(self.responseText)) hit(); } catch (e) {}
        });
      }
      return origSend.apply(this, arguments);
    };
  }
})();
