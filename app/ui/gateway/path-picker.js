(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    api.install(root);
  }
})(typeof window !== "undefined" ? window : this, function () {
  "use strict";

  var TARGET_LABELS = [
    "Default Save Path (complete)",
    "Default Download Path (incomplete torrents)",
    "Copy .torrent files to",
    "Copy .torrent files for finished downloads to",
    "Monitored Folder",
    "Other Path",
    "Download Path (when incomplete)",
    "Save path (when completed)",
    "New path",
    "Files to include in torrent",
    "Category Save Path",
    "Category Download Path",
    "Created .torrent file location",
    "Output .torrent file",
    "类别保存路径",
    "类别下载路径",
    "已创建的种子文件目标位置",
    "已建立的種子檔案目標位置",
    "Use Alternative WebUI",
    "默认保存路径(完成时)",
    "默认下载路径(未完成的种子)",
    "将 .torrent 文件复制到",
    "将已完成下载的 .torrent 文件复制到",
    "监视文件夹",
    "其他路径",
    "下载路径(未完成时)",
    "保存路径(完成时)",
    "新路径",
    "要包含在种子中的文件",
    "使用备用 WebUI",
    "預設儲存路徑 (完成時)",
    "預設下載路徑 (未完成的種子)",
    "複製 .torrent 檔案到",
    "複製已完成的 .torrent 檔案到",
    "已監視的資料夾",
    "其他路徑",
    "下載路徑 (未完成時)",
    "儲存路徑 (完成時)",
    "新路徑",
    "要包含在 torrent 中的檔案",
    "使用替補 WebUI"
  ];

  var DIALOG_LABELS = [
    "Save Path",
    "保存路径",
    "儲存路徑"
  ];

  function normalizeLabel(value) {
    return String(value || "")
      .normalize("NFKC")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/:$/, "")
      .trim();
  }

  function isTargetLabel(label, input) {
    var normalized = normalizeLabel(label);
    if (TARGET_LABELS.indexOf(normalized) > -1) {
      return true;
    }
    if (DIALOG_LABELS.indexOf(normalized) > -1 && input && input.closest) {
      return !!input.closest("[role='dialog'], .v-dialog");
    }
    return false;
  }

  function normalizeSelection(result) {
    if (typeof result === "string") {
      return result;
    }
    if (Array.isArray(result)) {
      return typeof result[0] === "string" ? result[0] : null;
    }
    if (result && typeof result.data === "string") {
      return result.data;
    }
    if (result && Array.isArray(result.data) && typeof result.data[0] === "string") {
      return result.data[0];
    }
    if (result && Array.isArray(result.paths) && typeof result.paths[0] === "string") {
      return result.paths[0];
    }
    return null;
  }

  function isValidPath(path) {
    if (typeof path !== "string" || path.length === 0 || path.charAt(0) !== "/") {
      return false;
    }
    if (/[\x00-\x1f\x7f]/.test(path)) {
      return false;
    }
    return path.split("/").every(function (part) {
      return part !== "..";
    });
  }

  function inputLabel(input) {
    var labels = input.labels;
    if (labels && labels.length) {
      for (var i = 0; i < labels.length; i++) {
        var text = normalizeLabel(labels[i].textContent);
        if (text) {
          return text;
        }
      }
    }
    var labelledBy = input.getAttribute && input.getAttribute("aria-labelledby");
    if (labelledBy) {
      var ids = labelledBy.split(/\s+/);
      for (var j = 0; j < ids.length; j++) {
        var label = input.ownerDocument && input.ownerDocument.getElementById(ids[j]);
        if (label) {
          var value = normalizeLabel(label.textContent);
          if (value) {
            return value;
          }
        }
      }
    }
    return "";
  }

  function ensureStyle(doc) {
    if (doc.getElementById("__qbFnosPathPickerStyle")) {
      return;
    }
    var style = doc.createElement("style");
    style.id = "__qbFnosPathPickerStyle";
    style.textContent = [
      ".qb-fnos-path-field .v-field__input{min-width:0;}",
      ".qb-fnos-path-picker{flex:0 0 auto;align-self:center;justify-content:center;margin-left:8px;width:40px;height:40px;min-width:40px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--v-theme-on-surface,#1f2937);cursor:pointer;}",
      ".qb-fnos-path-picker .v-icon{width:24px;height:24px;font-size:24px;}",
      ".qb-fnos-path-picker:hover{background:var(--v-theme-surface-variant,rgba(128,128,128,.12));}",
      ".qb-fnos-path-picker:disabled{opacity:.5;cursor:not-allowed;}",
      ".qb-fnos-path-native{font-size:inherit;margin-inline:4px;cursor:pointer;}",
      ".select-watched-folder-editable:has(>.qb-fnos-path-watched:not([hidden]))>select,.select-watched-folder-editable:has(>.qb-fnos-path-watched:not([hidden]))>input{width:calc(100% - 22px)!important;}",
      ".qb-fnos-path-watched{position:absolute;right:0;top:0;width:20px;height:20px;padding:0;margin:0;z-index:3;}",
      ".qb-fnos-path-notice{position:fixed;top:16px;right:16px;z-index:2147483647;padding:10px;background:#1e293b;color:white;border-radius:6px;}"
    ].join("");
    (doc.head || doc.documentElement).appendChild(style);
  }

  function checkDirectory(window, path) {
    if (!isValidPath(path)) {
      return window.Promise.reject(new Error("fnOS 未返回有效的目录路径"));
    }
    var endpoint = window.__qbPickCallback.replace("__qb-pick-callback.html", "api/check-directory");
    return window.fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Qbt-Token": window.__qbtToken },
      body: JSON.stringify({ path: path })
    }).then(function (response) {
      return response.json();
    }).then(function (data) {
      if (typeof data.writable !== "boolean") throw new Error("目录权限检查失败");
      return data.writable;
    });
  }

  function pickWithAuthorization(window, options) {
    return new window.Promise(function (resolve, reject) {
      if (!window.__qbPickCallback) {
        reject(new Error("fnOS 文件选择器不可用"));
        return;
      }
      var state;
      function authUrl(method, path) {
        var random = window.crypto.getRandomValues(new Uint32Array(4));
        state = Array.from(random, function (value) { return value.toString(16).padStart(8, "0"); }).join("");
        var url = new window.URL("/app-auth/" + method, window.location.origin);
        url.searchParams.set("appName", "qbittorrent");
        url.searchParams.set("state", state);
        url.searchParams.set("redirectUri", window.__qbPickCallback);
        if (path) {
          url.searchParams.set("path", path);
        } else {
          url.searchParams.set("sidebarGroup", options.sidebarGroup.join(","));
          if (options.directory) url.searchParams.set("directory", "true");
        }
        return url.href;
      }
      var popup = window.open(authUrl(options.directory ? "pick-file" : "pick-user-file"),
        "_blank", "popup,width=780,height=660");
      if (!popup) {
        reject(new Error("浏览器拦截了选择窗口，请允许本站弹出窗口后重试"));
        return;
      }

      var finished = false;
      var selectedDirectory;
      function finish(path, error) {
        if (finished) return;
        finished = true;
        window.clearTimeout(timeout);
        window.clearInterval(poll);
        window.removeEventListener("message", receive);
        if (!popup.closed) popup.close();
        if (error) {
          reject(error);
        } else {
          resolve(path);
        }
      }

      function receive(event) {
        var data = event.data;
        if (event.origin !== window.location.origin || event.source !== popup ||
            !state || !data || data.type !== "qb:pick" || data.state !== state) {
          return;
        }
        state = null;
        if (data.status === "cancel") {
          finish(null);
        } else if (data.status === "success") {
          var path = selectedDirectory || normalizeSelection(data);
          if (!isValidPath(path)) {
            finish(null, new Error("fnOS 未返回有效的文件路径"));
          } else if (!options.directory || selectedDirectory) {
            finish(path);
          } else {
            checkDirectory(window, path).then(function (writable) {
              if (finished || popup.closed) return;
              if (writable) {
                finish(path);
              } else {
                selectedDirectory = path;
                popup.location.replace(authUrl("authorize-user-file", path));
              }
            }).catch(function (error) { finish(null, error); });
          }
        } else {
          var code = typeof data.error === "string" && /^[a-z0-9_-]{1,64}$/i.test(data.error) ? data.error : "";
          finish(null, new Error("fnOS 文件选择或授权失败" + (code ? "（" + code + "）" : "（未返回错误代码）")));
        }
      }

      window.addEventListener("message", receive);
      var timeout = window.setTimeout(function () {
        finish(null, new Error("文件选择超时"));
      }, 600000);
      var poll = window.setInterval(function () {
        if (popup.closed) finish(null);
      }, 500);
    });
  }

  function nativePathInput(input) {
    return input.id !== "webui_files_location_textarea" &&
      (input.classList.contains("pathDirectory") || input.classList.contains("pathFile") ||
       /^(text_watch_|cb_watch_txt_)/.test(input.id));
  }

  function vuePathInputs(root) {
    var inputs = new WeakMap();
    var seen = new Set();

    function visit(node, inMoveDialog) {
      if (!node || typeof node !== "object" || seen.has(node)) return;
      seen.add(node);
      var name = node.type && (node.type.__name || node.type.name);
      var props = node.props || {};
      if (name === "ServerPathField" || (inMoveDialog && name === "HistoryField")) {
        var input = node.el && node.el.querySelector && node.el.querySelector("input");
        if (input) {
          var output = Array.isArray(props.rules) && props.rules.some(function (rule) {
            return String(rule).includes(".torrent");
          });
          inputs.set(input, { component: node.component, output: output });
        }
      }
      var moving = inMoveDialog || name === "MoveTorrentDialog";
      if (node.component) visit(node.component.subTree, moving);
      if (node.suspense) visit(node.suspense.activeBranch, moving);
      if (Array.isArray(node.children)) {
        node.children.forEach(function (child) { visit(child, moving); });
      }
    }

    visit(root, false);
    return inputs;
  }

  function install(window) {
    if (!window || window.__qbPathPickerInstalled || !window.document) {
      return;
    }
    window.__qbPathPickerInstalled = true;

    var doc = window.document;
    var scheduled = false;
    var hostUnavailable = false;
    var buttons = new WeakMap();
    var vueInputs = new WeakMap();

    function isVisible(input) {
      if (input.hidden) {
        return false;
      }
      var view = input.ownerDocument && input.ownerDocument.defaultView;
      if (view && view.getComputedStyle) {
        var style = view.getComputedStyle(input);
        if (style.display === "none" || style.visibility === "hidden") {
          return false;
        }
      }
      if (typeof input.getClientRects === "function" && input.getClientRects().length === 0) {
        return false;
      }
      return true;
    }

    function fieldFor(input) {
      return input.closest ? input.closest(".v-field") : null;
    }

    function notify(type, message) {
      if (typeof window.__qbToast === "function") {
        window.__qbToast(type, message);
      } else {
        var notice = doc.createElement("div");
        notice.setAttribute("role", type === "error" ? "alert" : "status");
        notice.className = "qb-fnos-path-notice";
        notice.textContent = message;
        doc.body.appendChild(notice);
        window.setTimeout(function () { notice.remove(); }, 4500);
      }
    }

    function setInputValue(input, path) {
      var descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
      if (descriptor && descriptor.set) {
        descriptor.set.call(input, path);
      } else {
        input.value = path;
      }
      // The native WebUI's MooTools replaces window.Event.
      input.dispatchEvent(new window.CustomEvent("input", { bubbles: true }));
      input.dispatchEvent(new window.CustomEvent("change", { bubbles: true }));
    }

    function decorate(input, field, mode, native) {
      var holder = field ? field.querySelector(".v-field__append-inner") || field.querySelector(".v-field__field") || field : input.parentElement;
      var button = buttons.get(input);
      if (!button || !button.isConnected) {
        button = doc.createElement("button");
        button.type = "button";
        button.className = "qb-fnos-path-picker v-btn v-btn--icon v-btn--density-compact v-btn--variant-text";
        button.setAttribute("data-qb-fnos-path-picker", "");
        var label = mode === "file" ? "选择文件" : "选择目录";
        button.setAttribute("aria-label", label);
        button.title = label;
        button.innerHTML = '<i class="mdi mdi-folder-open" aria-hidden="true"></i>';
        button.addEventListener("mousedown", function (event) {
          event.preventDefault();
        });
        button.addEventListener("click", function (event) {
          event.preventDefault();
          event.stopPropagation();
          pickFor(input, button, mode, native);
        });
        if (field) {
          holder.appendChild(button);
        } else {
          button.className = "qb-fnos-path-native";
          button.textContent = mode === "file" ? "选择文件" : "选择目录";
          if (holder.classList.contains("select-watched-folder-editable")) {
            button.classList.add("qb-fnos-path-watched");
            button.textContent = "…";
          }
          input.after(button);
        }
        buttons.set(input, button);
      }
      if (field && !field.classList.contains("qb-fnos-path-field")) {
        field.classList.add("qb-fnos-path-field");
      }
      if (button.hidden) {
        button.hidden = false;
      }
      var shouldDisable = (!native && input.disabled) || input.readOnly || button.getAttribute("aria-busy") === "true";
      if (button.disabled !== shouldDisable) {
        button.disabled = shouldDisable;
      }
    }

    function pickPath(options) {
      var sdk = window.__qbFnOS;
      var useHost = !hostUnavailable && sdk && typeof sdk.pickUserFile === "function" &&
        (typeof sdk.has !== "function" || sdk.has("pickUserFile"));
      var checkOnHost = useHost && options.directory && sdk.has &&
        sdk.has("pickFile") && sdk.has("authorizeUserFile");
      var request = !useHost ? pickWithAuthorization(window, options) :
        checkOnHost ? sdk.pickFile(options) : sdk.pickUserFile(options);
      return window.Promise.resolve(request).then(normalizeSelection, function (error) {
        if (/cancel/i.test(error && error.message)) return null;
        if (useHost && window.__qbPickCallback) {
          hostUnavailable = true;
          throw new Error("fnOS 桌面选择器调用失败，请再点一次打开授权窗口");
        }
        throw error;
      }).then(function (path) {
        if (!path || !checkOnHost) return path;
        return checkDirectory(window, path).then(function (writable) {
          if (writable) return path;
          return sdk.authorizeUserFile(path).then(function (result) {
            if (!result || result.data === false) return null;
            if (result.code !== 0) throw new Error(result.msg || "fnOS 文件授权失败");
            return path;
          });
        });
      });
    }

    window.__qbPickPath = pickPath;

    function pickFor(input, button, mode, native) {
      if (button.disabled) {
        return;
      }
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      var options = {
        multiple: false,
        directory: mode !== "file",
        title: mode === "file" ? "选择文件" : "选择目录",
        okText: "确认选择",
        sidebarGroup: ["myFiles", "otherShare", "external", "remote", "favorites", "team"]
      };
      var promise;
      try {
        promise = pickPath(options);
      } catch (error) {
        promise = window.Promise.reject(error);
      }
      promise.then(function (path) {
        if (!path) {
          return;
        }
        if (!isValidPath(path)) {
          notify("error", "选择的目录路径无效");
          return;
        }
        if (!input.isConnected) {
          notify("warning", "目录已选择，但原输入框已关闭");
          return;
        }
        if (mode === "file-create") {
          var filename = input.value.match(/[^/]+\.torrent$/i);
          path = path.replace(/\/$/, "") + "/" + (filename ? filename[0] : "");
          if (!filename) {
            notify("info", "请输入 .torrent 文件名");
          }
        }
        var vue = vueInputs.get(input);
        if (vue && vue.component && typeof vue.component.emit === "function") {
          vue.component.emit("update:modelValue", path);
        } else {
          setInputValue(input, path);
        }
        if (window.fetch && window.__qbPickCallback && window.__qbtToken) {
          window.fetch(window.__qbPickCallback.replace("__qb-pick-callback.html", "api/convert-path"), {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Qbt-Token": window.__qbtToken },
            body: JSON.stringify({ path: path })
          }).then(function (response) { return response.json(); }).then(function (data) {
            if (data.displayPath && data.displayPath !== path) {
              notify("success", data.displayPath);
            }
          }).catch(function () {});
        }
      }).catch(function (error) {
        notify("error", (error && error.message) || "无法打开文件选择器");
      }).finally(function () {
        button.removeAttribute("aria-busy");
        button.disabled = (!native && input.disabled) || input.readOnly || !input.isConnected;
        button.hidden = !input.isConnected;
      });
    }

    function scan(scope) {
      if (!scope || !scope.querySelectorAll) {
        return;
      }
      var app = doc.getElementById("app");
      vueInputs = vuePathInputs(app && app._vnode);
      var inputs = scope.querySelectorAll("input[type='text'], input:not([type])");
      for (var i = 0; i < inputs.length; i++) {
        var input = inputs[i];
        var field = fieldFor(input);
        var label = inputLabel(input);
        var native = nativePathInput(input);
        var vue = vueInputs.get(input);
        var pathLabel = field && !input.closest(".v-select") && isTargetLabel(label, input);
        var button = buttons.get(input);
        if (!isVisible(input) || input.readOnly || (!native && (input.disabled || !(vue || pathLabel)))) {
          if (button) {
            if (!button.hidden) button.hidden = true;
            if (!button.disabled) button.disabled = true;
          }
          continue;
        }
        var mode = native && input.classList.contains("pathFile") ? "file" : "directory";
        if ((vue && vue.output) || /^(Created \.torrent|Output .*\.torrent|已创建的种子文件目标位置|已建立的種子檔案目標位置)/i.test(label)) {
          mode = "file-create";
        }
        decorate(input, field, mode, native);
      }
    }

    function scheduleScan() {
      if (scheduled) {
        return;
      }
      scheduled = true;
      window.setTimeout(function () {
        scheduled = false;
        scan(doc);
      }, 0);
    }

    ensureStyle(doc);
    if (doc.documentElement) {
      var observer = new window.MutationObserver(scheduleScan);
      observer.observe(doc.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["disabled", "readonly", "hidden", "type", "class", "style"]
      });
    }
    if (doc.readyState === "loading") {
      doc.addEventListener("DOMContentLoaded", scheduleScan);
    } else {
      scheduleScan();
    }
  }

  return {
    install: install,
    normalizeLabel: normalizeLabel,
    isTargetLabel: isTargetLabel,
    normalizeSelection: normalizeSelection,
    isValidPath: isValidPath,
    pickWithAuthorization: pickWithAuthorization
  };
});
