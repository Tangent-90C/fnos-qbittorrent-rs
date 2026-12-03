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
      ".qb-fnos-path-picker:disabled{opacity:.5;cursor:not-allowed;}"
    ].join("");
    (doc.head || doc.documentElement).appendChild(style);
  }

  function install(window) {
    if (!window || window.__qbPathPickerInstalled || !window.document) {
      return;
    }
    window.__qbPathPickerInstalled = true;

    var doc = window.document;
    var scheduled = false;

    function isVisible(input) {
      if (!input || input.hidden || input.disabled || input.readOnly) {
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

    function existingButton(input) {
      var field = fieldFor(input);
      if (!field) {
        return null;
      }
      var holder = field.querySelector(".v-field__field") || field;
      return holder.querySelector("[data-qb-fnos-path-picker]");
    }

    function notify(type, message) {
      if (typeof window.__qbToast === "function") {
        window.__qbToast(type, message);
      } else {
        console.warn("[qB]", message);
      }
    }

    function setInputValue(input, path) {
      var descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
      if (descriptor && descriptor.set) {
        descriptor.set.call(input, path);
      } else {
        input.value = path;
      }
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
      input.dispatchEvent(new window.Event("change", { bubbles: true }));
    }

    function decorate(input) {
      var field = fieldFor(input);
      if (!field) {
        return;
      }
      var holder = field.querySelector(".v-field__field") || field;
      var button = holder.querySelector("[data-qb-fnos-path-picker]");
      if (!button) {
        button = doc.createElement("button");
        button.type = "button";
        button.className = "qb-fnos-path-picker v-btn v-btn--icon v-btn--density-compact v-btn--variant-text";
        button.setAttribute("data-qb-fnos-path-picker", "");
        button.setAttribute("aria-label", "选择目录");
        button.title = "选择目录";
        button.innerHTML = '<i class="mdi mdi-folder-open" aria-hidden="true"></i>';
        button.addEventListener("mousedown", function (event) {
          event.preventDefault();
        });
        button.addEventListener("click", function (event) {
          event.preventDefault();
          event.stopPropagation();
          pickFor(input, button);
        });
        holder.appendChild(button);
      }
      if (!field.classList.contains("qb-fnos-path-field")) {
        field.classList.add("qb-fnos-path-field");
      }
      if (button.hidden) {
        button.hidden = false;
      }
      var shouldDisable = input.disabled || input.readOnly;
      if (button.disabled !== shouldDisable) {
        button.disabled = shouldDisable;
      }
    }

    function pickFor(input, button) {
      var sdk = window.__qbFnOS;
      if (!sdk || typeof sdk.pickUserFile !== "function") {
        notify("error", "fnOS 文件选择器不可用");
        return;
      }
      if (button.disabled) {
        return;
      }
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      var promise;
      try {
        promise = sdk.pickUserFile({
          multiple: false,
          directory: true,
          title: "选择目录",
          okText: "确认选择",
          sidebarGroup: ["myFiles", "otherShare", "external", "remote", "favorites", "team"]
        });
      } catch (error) {
        promise = window.Promise.reject(error);
      }
      window.Promise.resolve(promise).then(function (result) {
        var path = normalizeSelection(result);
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
        setInputValue(input, path);
      }, function (error) {
        var message = (error && error.message) || "无法打开文件选择器";
        if (message.indexOf("cancel") > -1 || message.indexOf("canceled") > -1) {
          return;
        }
        notify("error", "选择目录失败: " + message);
      }).then(function () {
        button.removeAttribute("aria-busy");
        button.disabled = input.disabled || input.readOnly || !input.isConnected;
        button.hidden = !input.isConnected;
      });
    }

    function scan(scope) {
      if (!scope || !scope.querySelectorAll) {
        return;
      }
      var inputs = scope.querySelectorAll("input[type='text']");
      for (var i = 0; i < inputs.length; i++) {
        var input = inputs[i];
        if (!fieldFor(input)) {
          continue;
        }
        var button = existingButton(input);
        if (!isVisible(input) || !isTargetLabel(inputLabel(input), input)) {
          if (button) {
            if (!button.hidden) {
              button.hidden = true;
            }
            if (!button.disabled) {
              button.disabled = true;
            }
          }
          continue;
        }
        decorate(input);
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
    isValidPath: isValidPath
  };
});
