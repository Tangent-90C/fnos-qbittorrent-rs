#!/bin/bash
# cmd/webui_config.sh - 一次性迁移旧版 qBittorrent WebUI 配置
#
# qBittorrent 5.x 使用 [WebUI] 段内的裸键；旧版本使用 [Preferences] 段内的
# WebUI\...。安装/升级时调用本脚本完成迁移，运行时只保留规范格式。

qbt_migrate_webui_config() {
    local config_file="${1:-}"
    [ -n "$config_file" ] && [ -f "$config_file" ] || return 0

    local tmp_file rc
    tmp_file=$(mktemp "${config_file}.migrate.XXXXXX") || return 1

    awk '
        function trim(s) {
            sub(/^[ \t]+/, "", s)
            sub(/[ \t\r]+$/, "", s)
            return s
        }
        {
            line = $0
            sub(/\r$/, "", line)
            lines[NR] = line
            if (line ~ /^\[/) {
                section = line
                sections[NR] = section
                if (section == "[WebUI]") webui_seen = 1
                next
            }
            sections[NR] = section
            eq = index(line, "=")
            if (!eq) next
            key = trim(substr(line, 1, eq - 1))
            value = substr(line, eq + 1)

            if (section == "[WebUI]") {
                if (key ~ /^WebUI\\/) {
                    changed = 1
                    next
                }
                if (!(key in canonical)) canonical[key] = value
                next
            }

            if (section == "[Preferences]" && key ~ /^WebUI\\/) {
                changed = 1
                bare = substr(key, 7)
                if (bare == "APIKey") {
                    if (!legacy_api_seen) {
                        legacy_api = value
                        legacy_api_seen = 1
                        if (!(bare in migrated)) migrated_order[++migrated_count] = bare
                    }
                } else if (bare == "WebAPIKey") {
                    if (!legacy_webapi_seen) {
                        legacy_webapi = value
                        legacy_webapi_seen = 1
                        if (!(bare in migrated)) migrated_order[++migrated_count] = bare
                    }
                } else if (!(bare in migrated)) {
                    migrated[bare] = value
                    migrated_order[++migrated_count] = bare
                }
            }
        }
        END {
            # APIKey/WebAPIKey 是同一能力的历史别名。规范键存在时不再迁移旧别名；
            # 否则优先采用旧 APIKey，再回退到旧 WebAPIKey。
            if (!("APIKey" in canonical) && !("WebAPIKey" in canonical)) {
                if (legacy_api_seen) migrated["APIKey"] = legacy_api
                else if (legacy_webapi_seen) migrated["WebAPIKey"] = legacy_webapi
            }

            inserted = 0
            for (i = 1; i <= NR; i++) {
                line = lines[i]
                section = sections[i]

                if (line ~ /^\[/) {
                    print line
                    if (section == "[WebUI]" && !inserted) {
                        for (j = 1; j <= migrated_count; j++) {
                            key = migrated_order[j]
                            if ((key in migrated) && !(key in canonical)) {
                                print key "=" migrated[key]
                                changed = 1
                            }
                        }
                        inserted = 1
                    }
                } else if (section == "[Preferences]" && line ~ /^[ \t]*WebUI\\[^=]*=/) {
                    continue
                } else if (section == "[WebUI]" && line ~ /^[ \t]*WebUI\\[^=]*=/) {
                    continue
                } else {
                    print line
                }
            }

            if (!webui_seen) {
                print "[WebUI]"
                for (j = 1; j <= migrated_count; j++) {
                    key = migrated_order[j]
                    if (key in migrated) {
                        print key "=" migrated[key]
                        changed = 1
                    }
                }
            } else if (!inserted) {
                for (j = 1; j <= migrated_count; j++) {
                    key = migrated_order[j]
                    if ((key in migrated) && !(key in canonical)) {
                        print key "=" migrated[key]
                        changed = 1
                    }
                }
            }

            exit(changed ? 0 : 10)
        }
    ' "$config_file" > "$tmp_file"
    rc=$?

    if [ "$rc" -eq 10 ]; then
        rm -f "$tmp_file"
        return 0
    fi
    if [ "$rc" -ne 0 ]; then
        rm -f "$tmp_file"
        echo "错误：WebUI 配置迁移失败: $config_file" >&2
        return "$rc"
    fi

    chmod --reference="$config_file" "$tmp_file" 2>/dev/null || true
    chown --reference="$config_file" "$tmp_file" 2>/dev/null || true
    mv "$tmp_file" "$config_file" || {
        rm -f "$tmp_file"
        return 1
    }
    echo "已迁移旧版 WebUI 配置: $config_file"
}
