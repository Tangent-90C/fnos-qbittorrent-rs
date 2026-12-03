#!/usr/bin/env python3
"""Regression tests for one-time migration to qBittorrent 5.x WebUI config."""
import os
import re
import subprocess
import sys
import tempfile

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MIGRATOR = os.path.join(REPO, "cmd", "webui_config.sh")
FAILURES = []


def check(name, ok, detail=""):
    print(("  [PASS] " if ok else "  [FAIL] ") + name + (("  " + str(detail)) if detail and not ok else ""))
    if not ok:
        FAILURES.append(name)


def run_migration(config_text):
    tmp = tempfile.mkdtemp(prefix="qbt-webui-migrate-")
    try:
        conf = os.path.join(tmp, "qBittorrent.conf")
        with open(conf, "w", encoding="utf-8") as f:
            f.write(config_text)
        script = 'source "$1"; qbt_migrate_webui_config "$2"'
        first = subprocess.run(["bash", "-c", script, "_", MIGRATOR, conf],
                               capture_output=True, text=True)
        with open(conf, encoding="utf-8") as f:
            migrated = f.read()
        second = subprocess.run(["bash", "-c", script, "_", MIGRATOR, conf],
                                capture_output=True, text=True)
        with open(conf, encoding="utf-8") as f:
            repeated = f.read()
        return first, second, migrated, repeated
    finally:
        subprocess.run(["rm", "-rf", tmp])


def section_body(text, section):
    match = re.search(r'^\[%s\][ \t]*\n(.*?)(?=^\[|\Z)' % re.escape(section), text,
                      re.MULTILINE | re.DOTALL)
    return match.group(1) if match else ""


def test_migrates_all_legacy_keys():
    legacy = """[BitTorrent]
Session\\DefaultSavePath=/downloads
[Preferences]
General\\Locale=zh_CN
WebUI\\Address=127.0.0.1
WebUI\\Port=9090
WebUI\\LocalHostAuth=true
WebUI\\Username=admin
WebUI\\Password_PBKDF2=@ByteArray(test)
WebUI\\AlternativeUIEnabled=false
WebUI\\RootFolder=/ui/vuetorrent
WebUI\\APIKey=legacy-key
WebUI\\ClickjackingProtection=false
WebUI\\CSRFProtection=false
WebUI\\FutureSetting=keep-me
"""
    first, second, migrated, repeated = run_migration(legacy)
    webui = section_body(migrated, "WebUI")
    check("M1 迁移成功", first.returncode == 0, first.stderr)
    check("M1 规范段包含端口", "Port=9090" in webui, webui)
    check("M1 规范段包含监听地址", "Address=127.0.0.1" in webui, webui)
    check("M1 规范段包含认证设置", "LocalHostAuth=true" in webui, webui)
    check("M1 规范段包含凭据", "Username=admin" in webui and "Password_PBKDF2=@ByteArray(test)" in webui, webui)
    check("M1 规范段包含 UI 模式", "AlternativeUIEnabled=false" in webui, webui)
    check("M1 规范段包含 RootFolder", "RootFolder=/ui/vuetorrent" in webui, webui)
    check("M1 规范段包含 APIKey", "APIKey=legacy-key" in webui, webui)
    check("M1 未知 WebUI 键也迁移", "FutureSetting=keep-me" in webui, webui)
    check("M1 旧键全部移除", "WebUI\\" not in migrated, migrated)
    check("M1 其他 Preferences 设置保留", "General\\Locale=zh_CN" in migrated, migrated)
    check("M1 第二次执行内容不变", repeated == migrated, repeated)
    check("M1 第二次执行不再报告迁移", "已迁移" not in second.stdout, second.stdout)


def test_canonical_keys_win():
    mixed = """[Preferences]
WebUI\\Port=7000
WebUI\\Address=0.0.0.0
WebUI\\AlternativeUIEnabled=true
WebUI\\APIKey=legacy-api
WebUI\\WebAPIKey=legacy-webapi
[WebUI]
Port=8080
Address=127.0.0.1
AlternativeUIEnabled=false
APIKey=canonical-api
"""
    first, _, migrated, _ = run_migration(mixed)
    webui = section_body(migrated, "WebUI")
    check("M2 规范 Port 优先", "Port=8080" in webui and "Port=7000" not in migrated, migrated)
    check("M2 规范 Address 优先", "Address=127.0.0.1" in webui and "Address=0.0.0.0" not in webui, webui)
    check("M2 规范 UI 模式优先", "AlternativeUIEnabled=false" in webui and "AlternativeUIEnabled=true" not in webui, webui)
    check("M2 规范 APIKey 优先", "APIKey=canonical-api" in webui and "legacy-api" not in migrated and "legacy-webapi" not in migrated, migrated)
    check("M2 旧键全部移除", "WebUI\\" not in migrated, migrated)


def test_api_key_alias_rules():
    canonical_webapi = """[Preferences]
WebUI\\APIKey=legacy-api
[WebUI]
WebAPIKey=canonical-webapi
"""
    _, _, migrated, _ = run_migration(canonical_webapi)
    webui = section_body(migrated, "WebUI")
    check("M3 规范 WebAPIKey 阻止旧 APIKey 迁入", "WebAPIKey=canonical-webapi" in webui and "APIKey=legacy-api" not in migrated, migrated)

    legacy_aliases = """[Preferences]
WebUI\\WebAPIKey=legacy-webapi
WebUI\\APIKey=legacy-api
"""
    _, _, migrated2, _ = run_migration(legacy_aliases)
    webui2 = section_body(migrated2, "WebUI")
    check("M3 旧 APIKey 优先于旧 WebAPIKey", "APIKey=legacy-api" in webui2 and "WebAPIKey=legacy-webapi" not in migrated2, migrated2)


def test_creates_webui_section_and_removes_dead_keys():
    no_webui = """[Preferences]
General\\Locale=en
WebUI\\Port=8080
WebUI\\AlternativeUIEnabled=true
"""
    _, _, migrated, _ = run_migration(no_webui)
    check("M4 自动创建 [WebUI] 段", section_body(migrated, "WebUI") != "", migrated)
    check("M4 新段使用裸键", "Port=8080" in section_body(migrated, "WebUI") and "WebUI\\" not in migrated, migrated)

    dead = """[WebUI]
Port=8080
WebUI\\Port=7000
WebUI\\Address=0.0.0.0
"""
    _, _, migrated2, _ = run_migration(dead)
    check("M4 删除 [WebUI] 内死键", "WebUI\\" not in migrated2 and "Port=8080" in migrated2, migrated2)


def main():
    print("qBittorrent WebUI 配置迁移回归测试")
    print("=" * 62)
    for fn in (test_migrates_all_legacy_keys, test_canonical_keys_win,
               test_api_key_alias_rules, test_creates_webui_section_and_removes_dead_keys):
        print(fn.__name__)
        fn()
    print("=" * 62)
    if FAILURES:
        print("失败 %d 项：%s" % (len(FAILURES), ", ".join(FAILURES)))
        return 1
    print("全部通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())
