#!/usr/bin/env python3
"""
本地回归测试：qBittorrent.conf 的键名写法兼容性。

背景：qBittorrent 5.x 保存配置时把 WebUI 相关键写在 [WebUI] 段内且不带前缀
（`Port=9090`、`APIKey=xxx`、`AlternativeUIEnabled=true`…），而项目里多处代码
历史上只认 `WebUI\\Port=` 这类带前缀的写法。读不到键的后果都不报错，只是
静默失效：端口发现失效、MCP 鉴权恒 401、UI 切换后缓存不刷新、覆盖安装
把用户端口改回 8080、甚至把死键写进 [WebUI] 段。

本测试覆盖：
  A. cmd/install_callback 的配置合并 awk（端口保留、键写进正确的段）
  B. cmd/config_callback 的 UI 切换 awk（规范键/历史键都不能漏）
  C. cmd/config_init 的当前 UI 与凭据读取（规范键优先）

Rust 网关与 MCP 的配置解析由 gateway/src/qbt_config.rs 和 gateway/src/mcp.rs
的单元测试覆盖。

运行：python3 scripts/test_config_key_forms.py
"""
import os
import re
import subprocess
import sys
import tempfile

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAILURES = []

CANONICAL = """[BitTorrent]
Session\\DefaultSavePath=/downloads/

[Preferences]
General\\Locale=zh_CN

[WebUI]
Address=0.0.0.0
Port=9090
AlternativeUIEnabled=true
RootFolder=/ui/vuetorrent
APIKey=qbt_canonical_key
"""

LEGACY = """[BitTorrent]
Session\\DefaultSavePath=/downloads/

[Preferences]
General\\Locale=zh_CN
WebUI\\Address=0.0.0.0
WebUI\\Port=9090
WebUI\\AlternativeUIEnabled=true
WebUI\\RootFolder=/ui/vuetorrent
WebUI\\APIKey=qbt_legacy_key
"""


def check(name, ok, detail=""):
    print(("  [PASS] " if ok else "  [FAIL] ") + name + (("  " + str(detail)) if detail and not ok else ""))
    if not ok:
        FAILURES.append(name)



# ---------------------------------------------------------------------------
# A. install_callback 的配置合并 awk
# ---------------------------------------------------------------------------
def extract_merge_awk():
    src = open(os.path.join(REPO, "cmd", "install_callback"), encoding="utf-8").read()
    start = src.index("awk -v alt_ui=")
    body_start = src.index("'", start) + 1
    body_end = src.index("' \"$CONFIG_FILE\"", body_start)
    return src[body_start:body_end]


def run_merge(awk_body, config_text, alt_ui="true", cur_port=8080,
              save_path="/downloads", new_pass="", root="/ui/vuetorrent"):
    tmp = tempfile.mkdtemp(prefix="qbt-merge-")
    try:
        conf = os.path.join(tmp, "qBittorrent.conf")
        script = os.path.join(tmp, "merge.awk")
        with open(conf, "w", encoding="utf-8") as f:
            f.write(config_text)
        with open(script, "w", encoding="utf-8") as f:
            f.write(awk_body)
        r = subprocess.run(
            ["awk", "-v", "alt_ui=" + alt_ui, "-v", "save_path=" + save_path,
             "-v", "new_pass=" + new_pass, "-v", "root=" + root,
             "-v", "cur_port=" + str(cur_port), "-f", script, conf],
            capture_output=True, text=True)
        return r.stdout, r.stderr
    finally:
        subprocess.run(["rm", "-rf", tmp])


def migrate_config_text(config_text):
    tmp = tempfile.mkdtemp(prefix="qbt-migrate-")
    try:
        conf = os.path.join(tmp, "qBittorrent.conf")
        with open(conf, "w", encoding="utf-8") as f:
            f.write(config_text)
        subprocess.run(
            ["bash", "-c", 'source "$1"; qbt_migrate_webui_config "$2"', "_",
             os.path.join(REPO, "cmd", "webui_config.sh"), conf],
            check=True, capture_output=True, text=True)
        with open(conf, encoding="utf-8") as f:
            return f.read()
    finally:
        subprocess.run(["rm", "-rf", tmp])


def section_body(text, section):
    m = re.search(r'^\[%s\][ \t]*\n(.*?)(?=^\[|\Z)' % re.escape(section), text,
                  re.MULTILINE | re.DOTALL)
    return m.group(1) if m else ""


def test_install_merge():
    awk = extract_merge_awk()

    # 1) qbt 原生配置 + 用户在 WebUI 里把端口改成 9090 + 本次选择原生 UI
    out, err = run_merge(awk, CANONICAL, alt_ui="false", cur_port=9090)
    webui = section_body(out, "WebUI")
    check("A1 用户端口未被改回 8080", "Port=8080" not in out, out)
    check("A1 端口保持在 [WebUI] 段内", re.search(r'^Port=9090$', webui, re.M) is not None, webui)
    check("A1 UI 开关生效（改为 native）", re.search(r'^AlternativeUIEnabled=false$', webui, re.M) is not None, webui)
    check("A1 未产生 WebUI\\ 死键", "WebUI\\" not in out, out)
    check("A1 保存路径已更新", "Session\\DefaultSavePath=/downloads" in out, out)

    # 2) 历史配置先迁移，再按规范格式更新
    migrated_legacy = migrate_config_text(LEGACY)
    out2, _ = run_merge(awk, migrated_legacy, alt_ui="false", cur_port=9090)
    check("A2 迁移后历史键全部移除", "WebUI\\" not in out2, out2)
    check("A2 迁移后规范 UI 键切换为 native", "AlternativeUIEnabled=false" in section_body(out2, "WebUI"), out2)

    # 3) 配置里完全没有 WebUI 相关键：补键必须落在 [WebUI] 段内而不是文件末尾
    bare = "[BitTorrent]\nSession\\DefaultSavePath=/old/\n\n[RSS]\nAutoDownloader\\DownloadRepacks=true\n"
    out3, _ = run_merge(awk, bare, alt_ui="true", cur_port=7777)
    webui3 = section_body(out3, "WebUI")
    check("A3 缺键时补出 [WebUI] 段", webui3.strip() != "", out3)
    check("A3 补的端口在 [WebUI] 段内", re.search(r'^Port=7777$', webui3, re.M) is not None, webui3)
    check("A3 未追加 WebUI\\ 死键", "WebUI\\Port=" not in out3, out3)

    # 4) 老端口键重复出现时不应产生两条端口
    dup = CANONICAL + "WebUI\\Port=8080\n"
    out4, _ = run_merge(awk, dup, alt_ui="true", cur_port=9090)
    check("A4 段内死键被清除", "WebUI\\Port=" not in out4, out4)
    check("A4 端口只保留一条", len(re.findall(r'^Port=\d+$', out4, re.M)) == 1, out4)



# ---------------------------------------------------------------------------
# B. config_callback 的 UI 切换 awk
# ---------------------------------------------------------------------------
def extract_config_awk():
    src = open(os.path.join(REPO, "cmd", "config_callback"), encoding="utf-8").read()
    start = src.index("awk -v alt_ui=")
    body_start = src.index("'", start) + 1
    body_end = src.index("' \"$CONFIG_FILE\"", body_start)
    return src[body_start:body_end]


def run_config_merge(awk_body, config_text, alt_ui="false", root="/ui/vuetorrent",
                     wizard_user="", wizard_pass=""):
    tmp = tempfile.mkdtemp(prefix="qbt-config-")
    try:
        conf = os.path.join(tmp, "qBittorrent.conf")
        script = os.path.join(tmp, "config.awk")
        with open(conf, "w", encoding="utf-8") as f:
            f.write(config_text)
        with open(script, "w", encoding="utf-8") as f:
            f.write(awk_body)
        r = subprocess.run(
            ["awk", "-v", "alt_ui=" + alt_ui, "-v", "addr=0.0.0.0",
             "-v", "lha=false", "-v", "wizard_user=" + wizard_user,
             "-v", "wizard_pass=" + wizard_pass, "-v", "root=" + root,
             "-f", script, conf],
            capture_output=True, text=True)
        return r.stdout, r.stderr
    finally:
        subprocess.run(["rm", "-rf", tmp])


def test_config_callback():
    awk = extract_config_awk()

    out, _ = run_config_merge(awk, CANONICAL, alt_ui="false")
    webui = section_body(out, "WebUI")
    check("B1 规范 UI 键切换为 native", re.search(r'^AlternativeUIEnabled=false$', webui, re.M) is not None, webui)
    check("B1 规范段内不产生 WebUI\\ 死键", "WebUI\\" not in webui, webui)
    check("B1 切换 native 保留 RootFolder", "RootFolder=/ui/vuetorrent" in webui, webui)

    migrated_legacy = migrate_config_text(LEGACY)
    out2, _ = run_config_merge(awk, migrated_legacy, alt_ui="false")
    check("B2 迁移后旧键全部移除", "WebUI\\" not in out2, out2)
    check("B2 迁移后规范 UI 键切换为 native", "AlternativeUIEnabled=false" in section_body(out2, "WebUI"), out2)

    out3, _ = run_config_merge(awk, CANONICAL, alt_ui="true", root="/new/vuetorrent")
    check("B3 切回 VueTorrent 更新规范 RootFolder", "RootFolder=/new/vuetorrent" in section_body(out3, "WebUI"), out3)

    tightened = CANONICAL.replace("Address=0.0.0.0", "Address=127.0.0.1") + "LocalHostAuth=true\n"
    out4, _ = run_config_merge(awk, tightened, alt_ui="false")
    webui4 = section_body(out4, "WebUI")
    check("B4 保留用户收紧的 Address", "Address=127.0.0.1" in webui4, webui4)
    check("B4 保留用户收紧的 LocalHostAuth", "LocalHostAuth=true" in webui4, webui4)

    bare = "[BitTorrent]\nSession\\DefaultSavePath=/old/\n\n[RSS]\nAutoDownloader\\DownloadRepacks=true\n"
    out5, _ = run_config_merge(awk, bare, alt_ui="false")
    webui5 = section_body(out5, "WebUI")
    check("B5 缺少 [WebUI] 时创建规范段", "AlternativeUIEnabled=false" in webui5, webui5)
    check("B5 新规范段不写历史前缀", "WebUI\\AlternativeUIEnabled=" not in out5, out5)


# ---------------------------------------------------------------------------
# C. config_init 的当前 UI / 凭据读取
# ---------------------------------------------------------------------------
def run_config_init(config_text):
    tmp = tempfile.mkdtemp(prefix="qbt-config-init-")
    try:
        config_dir = os.path.join(tmp, "qBittorrent", "config")
        os.makedirs(config_dir)
        with open(os.path.join(config_dir, "qBittorrent.conf"), "w", encoding="utf-8") as f:
            f.write(config_text)
        env = os.environ.copy()
        env["TRIM_PKGVAR"] = tmp
        r = subprocess.run(
            ["bash", os.path.join(REPO, "cmd", "config_init")],
            capture_output=True, text=True, env=env)
        return r.stdout, r.stderr
    finally:
        subprocess.run(["rm", "-rf", tmp])


def test_config_init():
    canonical = CANONICAL.replace("AlternativeUIEnabled=true", "AlternativeUIEnabled=false")
    canonical += "Username=admin\nPassword_PBKDF2=@ByteArray(test)\n"
    out, _ = run_config_init(canonical)
    check("C1 规范键读出 native", "wizard_ui_type=native" in out, out)
    check("C1 规范键读出已有凭据", "wizard_has_credentials=true" in out, out)

    legacy = LEGACY.replace("WebUI\\AlternativeUIEnabled=true", "WebUI\\AlternativeUIEnabled=false")
    legacy += "WebUI\\Username=admin\nWebUI\\Password_PBKDF2=@ByteArray(test)\n"
    migrated_legacy = migrate_config_text(legacy)
    out2, _ = run_config_init(migrated_legacy)
    check("C2 迁移后读出 native", "wizard_ui_type=native" in out2, out2)
    check("C2 迁移后读出已有凭据", "wizard_has_credentials=true" in out2, out2)

    mixed = LEGACY.replace("WebUI\\AlternativeUIEnabled=true", "WebUI\\AlternativeUIEnabled=true")
    mixed += "\n[WebUI]\nAlternativeUIEnabled=false\nUsername=admin\nPassword_PBKDF2=@ByteArray(test)\n"
    migrated_mixed = migrate_config_text(mixed)
    out3, _ = run_config_init(migrated_mixed)
    check("C3 迁移时规范键优先于历史键", "wizard_ui_type=native" in out3, out3)
    check("C3 迁移后不残留历史键", "WebUI\\" not in migrated_mixed, migrated_mixed)



def main():
    print("qBittorrent.conf 键名写法兼容性回归测试")
    print("=" * 62)
    for fn in (test_install_merge, test_config_callback, test_config_init):
        print(fn.__name__ + "  " + (fn.__doc__ or "").strip())
        fn()
    print("=" * 62)
    if FAILURES:
        print("失败 %d 项：%s" % (len(FAILURES), ", ".join(FAILURES)))
        return 1
    print("全部通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())
