use serde_json::json;

const COMPAT_SCRIPT: &str = include_str!("../../app/ui/gateway/compat.js");
const SYS_LANG_TEMPLATE: &str = include_str!("../../app/ui/gateway/sys-lang.js");
pub const PICK_CALLBACK: &str = include_str!("../../app/ui/gateway/pick-callback.html");
pub const PICK_CALLBACK_PATH: &str = "/__qb-pick-callback.html";
const BOOT_PLACEHOLDER: &str = include_str!("../../app/ui/gateway/boot.html");
const INJECT_TEMPLATE: &str = include_str!("../../app/ui/gateway/inject.js");
const PATH_PICKER_SCRIPT: &str = concat!(
    "<script>",
    include_str!("../../app/ui/gateway/path-picker.js"),
    "</script>"
);
const UPDATE_CHECK_JS: &str = include_str!("../../app/ui/update-check.js");

const SUPPORTED_LOCALES: &[&str] = &[
    "cs", "de", "en", "es", "fr", "hu", "it", "ja", "ko", "nl", "pl", "ru", "tr", "uk", "pt-BR",
    "ro-RO", "zh-Hans", "zh-Hant",
];

pub fn system_language_script(raw: &str) -> String {
    SYS_LANG_TEMPLATE
        .replace("__KEY__", &json!("vuetorrent_webuiSettings").to_string())
        .replace("__MARK__", &json!("qb_syslang").to_string())
        .replace("__LOCALES__", &json!(SUPPORTED_LOCALES).to_string())
        .replace("__RAW__", &json!(raw).to_string())
}

pub fn injection_script(version: &str, arch: &str, prefix: &str) -> String {
    let mut script = INJECT_TEMPLATE
        .replacen("%s", arch, 1)
        .replacen("%s", version, 1)
        .replacen("%s", prefix, 1)
        .replacen("%s", prefix, 1);
    script = script.replace("/* __QB_UPDATE_CHECK__ */", UPDATE_CHECK_JS);
    script
}

pub fn head_scripts(
    raw_language: &str,
    version: &str,
    arch: &str,
    prefix: &str,
    token: &str,
) -> String {
    format!(
        "<script>window.__qbtToken={};window.__qbPickCallback={};</script>{}{}{}{}",
        json!(token),
        json!(format!("{prefix}{PICK_CALLBACK_PATH}")),
        system_language_script(raw_language),
        COMPAT_SCRIPT,
        injection_script(version, arch, prefix),
        PATH_PICKER_SCRIPT
    )
}

pub fn body_scripts(is_home: bool) -> &'static str {
    if is_home { BOOT_PLACEHOLDER } else { "" }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn injection_replaces_all_placeholders() {
        let script = injection_script("5.3.1.1", "amd64", "/app/qbittorrent");
        assert!(!script.contains("%s"));
        assert!(!script.contains("__QB_UPDATE_CHECK__"));
        assert!(script.contains("5.3.1.1"));
        assert!(script.contains("/app/qbittorrent"));
    }

    #[test]
    fn head_scripts_include_path_picker_after_bridge() {
        let script = head_scripts(
            "zh-CN",
            "5.3.1.0",
            "amd64",
            "/app/qbittorrent",
            "test-token",
        );
        let bridge = script.find("window.__qbFnOS=").expect("fnOS bridge export");
        let picker = script
            .find("data-qb-fnos-path-picker")
            .expect("path picker script");
        assert!(script.find("window.__qbtToken=").unwrap() < bridge);
        assert!(bridge < picker);
        assert!(!script.contains("__QB_UPDATE_CHECK__"));
    }

    #[test]
    fn language_script_replaces_all_placeholders() {
        let script = system_language_script("zh-CN");
        assert!(!script.contains("__KEY__"));
        assert!(!script.contains("__MARK__"));
        assert!(!script.contains("__LOCALES__"));
        assert!(!script.contains("__RAW__"));
    }
}
