#!/usr/bin/env bash
set -euo pipefail

plugin_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$plugin_dir"
portable=false
if [[ ${1:-} == --portable ]]; then portable=true; shift; fi
[[ $# -eq 0 ]] || { printf 'Usage: tests/run_all.sh [--portable]\n' >&2; exit 2; }

# The full gate lints and runs against the pinned, prepared Omarchy imports
# (OMARCHY_SHELL_ROOT, set by woodpecker-plugin.sh and with-qml-imports.sh).
# Omarchy exports OMARCHY_PATH in every desktop session, so it never selects
# the host shell here. Without prepared imports, run the identical CI gate in
# its isolated container: an owned headless compositor, never the host desktop.
shell_root=${OMARCHY_SHELL_ROOT:-}
if [[ $portable == false && -z $shell_root && ${P2P_RUNTIME_TESTS:-never} == always ]]; then
  # The container never sees the host display, so session runs cannot be
  # delegated; refuse instead of silently dropping the explicit request.
  # shellcheck disable=SC2016 # the command is printed literally for the user
  printf 'Session P2P runtime tests need prepared imports: %s\n' \
    'bash scripts/with-qml-imports.sh "$OMARCHY_PATH/shell" npm test' >&2
  exit 2
fi
if [[ $portable == false && -z $shell_root ]]; then
  printf 'No prepared Omarchy imports; running the full gate headless (scripts/test-headless).\n'
  exec bash "$plugin_dir/scripts/test-headless" plugin
fi
# shellcheck disable=SC1091
source "$plugin_dir/tests/tooling_env.sh"
python_bin="$(find_command "${PYTHON_BIN:-}" python3)"

"$python_bin" -m unittest discover -s tests -p '*_test.py'
"$python_bin" -m unittest discover -s tests -p 'test_*.py'
for test_file in tests/*.test.js; do
  node "$test_file"
done
scripts/check-plugin-suite "$plugin_dir"
ruby scripts/validate-issue-forms.rb
"$python_bin" -m py_compile p2p-control backend/*.py scripts/update-screenshot-metadata

if [[ $portable == true ]]; then
  printf 'Portable validation passed; QML tooling and runtime checks skipped.\n'
  exit 0
fi

qmlformat_bin=${QMLFORMAT:-/usr/lib/qt6/bin/qmlformat}
[[ -x "$qmlformat_bin" ]] || { printf 'Qt 6 qmlformat not found: %s\n' "$qmlformat_bin" >&2; exit 1; }
scripts/lint-qml
"$qmlformat_bin" -n Button.qml WidgetButton.qml BarHostAccess.qml BarWidget.qml Service.qml P2P*.qml SettingsSurface.qml IntegerSetting.qml tests/qml/Runtime*.qml >/dev/null
validation_dir=$(mktemp -d)
trap 'rm -rf -- "$validation_dir"' EXIT
git archive HEAD | tar -x -C "$validation_dir"
if [[ -n ${OMARCHY_PLUGIN_VALIDATE:-} ]]; then
  "$OMARCHY_PLUGIN_VALIDATE" "$validation_dir"
else
  omarchy plugin validate "$validation_dir"
fi
rm -rf -- "$validation_dir"
trap - EXIT

# Session harnesses are opt-in only: they attach to the current Wayland session
# and are visible there. The owned headless runtime suite is the default gate.
# `auto` is accepted for compatibility and no longer probes the desktop.
runtime_mode=${P2P_RUNTIME_TESTS:-never}
case "$runtime_mode" in
  always)
    printf 'Running session QML harnesses on the current Wayland display (P2P_RUNTIME_TESTS=always).\n'
    tests/run_qml_runtime.sh
    ;;
  never|auto) printf 'Runtime QML tests skipped; the owned headless runtime runs in scripts/test-headless (set P2P_RUNTIME_TESTS=always for session harnesses).\n' ;;
  *) printf 'P2P_RUNTIME_TESTS must be always or never.\n' >&2; exit 2 ;;
esac
