// Local full-gate and native CI contracts: nothing reaches the host desktop.
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { execFileSync, spawnSync } = require("node:child_process")

const root = path.join(__dirname, "..")
const read = name => fs.readFileSync(path.join(root, name), "utf8")
const headless = read("scripts/test-headless")
const runner = read("tests/run_all.sh")
const pkg = JSON.parse(read("package.json"))

// The local runner reproduces Woodpecker in its own containers.
assert.ok(fs.statSync(path.join(root, "scripts/test-headless")).mode & 0o100)
assert.equal(pkg.scripts["test:headless"], "bash scripts/test-headless")
assert.equal(pkg.scripts["test:portable"], "bash tests/run_all.sh --portable")
assert.match(headless, /step_image\(\) \{[\s\S]*\.woodpecker\/\$1\.yml/, "images come from the Woodpecker files")
assert.doesNotMatch(headless, /@sha256:/, "no second copy of any image pin")
for (const forbidden of [/WAYLAND_DISPLAY/, /XDG_RUNTIME_DIR/, /\/run\/user/, /DBUS/i, /PIPEWIRE_REMOTE/, /\/dev\/dri/, /docker\.sock/, /--privileged/, /--env-host/, /--network[ =]host/])
  assert.doesNotMatch(headless, forbidden, `host desktop or privilege leak: ${forbidden}`)
assert.equal((headless.match(/--volume /g) || []).length, 2, "only the private snapshot is mounted")
assert.match(headless, /bash scripts\/woodpecker-plugin\.sh --prepare/)
assert.match(headless, /run plugin\/plugin "\$\(step_image plugin plugin\)" none 10042/,
  "the runtime gate is offline and unprivileged, as in Woodpecker")
assert.match(headless, /--cap-drop ALL/)
assert.match(headless, /core\.hooksPath=\/dev\/null push --quiet --no-verify/, "snapshots never run repository hooks")
assert.match(headless, /GIT_INDEX_FILE=\$index git -C "\$root" add --all/, "the user's index is untouched")

// Each selectable pipeline names real Woodpecker steps.
for (const [pipeline, step] of [["plugin", "prepare"], ["plugin", "plugin"], ["repository", "source-and-workflow-policy"],
  ["repository", "repository-documents"], ["site", "build-site"], ["site", "accessibility"],
  ["devenv", "development-environment"], ["compatibility", "supported-omarchy-v4-0-1"], ["compatibility", "quattro-canary"]]) {
  assert.match(read(`.woodpecker/${pipeline}.yml`), new RegExp(`^  - name: ${step}\\n    image: \\S+@sha256:[0-9a-f]{64}$`, "m"),
    `${pipeline}/${step} must exist with a pinned image`)
}
const usage = spawnSync("bash", [path.join(root, "scripts/test-headless"), "--help"], { encoding: "utf8" })
assert.equal(usage.status, 0)
assert.match(usage.stdout, /plugin\|repository\|site\|devenv\|compatibility\|all/)
assert.equal(spawnSync("bash", [path.join(root, "scripts/test-headless"), "bogus"], { encoding: "utf8" }).status, 2)

// Without prepared imports the full suite delegates to the container before any host check.
const delegation = runner.indexOf('exec bash "$plugin_dir/scripts/test-headless" plugin')
assert.ok(delegation > 0 && delegation < runner.indexOf("-m unittest") && delegation < runner.indexOf("for test_file in tests/*.test.js"))
assert.ok(runner.indexOf("scripts/lint-qml") > runner.indexOf('if [[ $portable == true ]]'),
  "portable mode never runs qmllint, qmlformat or plugin validation against the host install")
assert.doesNotMatch(runner, /\/home\/panda/, "no machine-specific default paths")
assert.match(runner, /^shell_root=\$\{OMARCHY_SHELL_ROOT:-\}$/m,
  "Omarchy exports OMARCHY_PATH in desktop sessions; only prepared imports select in-process validation")
for (const file of ["tests/run_qml_runtime.sh", "tests/tooling_env.sh", "scripts/lint-qml"])
  assert.doesNotMatch(read(file), /\/home\/panda/, `${file} has a machine-specific default path`)

// An explicit session request cannot run inside the headless container (it has
// no host display); without prepared imports it must fail loudly, not delegate.
{
  const env = { ...process.env, P2P_RUNTIME_TESTS: "always" }
  delete env.OMARCHY_SHELL_ROOT
  const refused = spawnSync("bash", [path.join(root, "tests/run_all.sh")], { cwd: root, encoding: "utf8", env })
  assert.equal(refused.status, 2, "P2P_RUNTIME_TESTS=always must not silently delegate")
  assert.match(refused.stderr, /with-qml-imports\.sh/)
  assert.doesNotMatch(refused.stdout, /running the full gate headless/)
}

// Every required check and its native replacement exist; hosted CI is release-only.
const required = ["plugin", "site", "repository", "devenv"]
for (const name of required) {
  const pipeline = read(`.woodpecker/${name}.yml`)
  assert.match(pipeline, /- event: push\n    branch: main/, `${name} runs on main`)
  assert.match(pipeline, /pull_request/, `${name} reports on every pull request`)
  assert.doesNotMatch(pipeline, /^\s+path:/m, `${name} must always report its required status`)
}
const devenv = read("scripts/woodpecker-devenv.sh")
assert.match(devenv, /CI_PIPELINE_FILES/, "unrelated changes skip quickly but still report success")
assert.match(devenv, /cachix\/devenv\/b904dcb51fe48c30db250038241507f60752f222 -- test/)
assert.match(read("scripts/woodpecker-repository.sh"), /validate-spec-kit\.py" --expected-version current/)
for (const retired of ["compatibility.yml", "changelog.yml", "source-lint.yml"])
  assert.ok(!fs.existsSync(path.join(root, ".github/workflows", retired)), `${retired} moved to Woodpecker`)
assert.doesNotMatch(read(".github/workflows/spec-kit.yml"), /^  (?:pull_request|push):/m)
assert.match(read(".github/workflows/devenv.yml"), /if: runner\.os == 'macOS'\n\s+run: devenv test/)

// Hooks run only the portable suite; the headless full gate is an explicit opt-in.
const preCommit = read("scripts/pre-commit")
assert.match(preCommit, /omarchy plugin validate "\$validation_dir"/)
assert.match(preCommit, /^npm run test:portable$/m)
const hookSandbox = fs.mkdtempSync(path.join(os.tmpdir(), "p2p-push-hook-"))
try {
  const stubs = {
    git: 'printf "%s\\n" "$HOOK_TEST_ROOT"',
    npm: 'printf "%s\\n" "$*"',
    python3: ':',
    actionlint: ':',
    zizmor: ':',
  }
  for (const [name, body] of Object.entries(stubs))
    fs.writeFileSync(path.join(hookSandbox, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
  const env = { ...process.env, PATH: `${hookSandbox}:${process.env.PATH}`, HOOK_TEST_ROOT: root }
  delete env.PLUGIN_PREPUSH_HEADLESS
  const runHook = overrides => execFileSync("bash", [path.join(root, ".githooks/pre-push")], {
    cwd: root, env: { ...env, ...overrides }, encoding: "utf8",
  }).trim().split("\n")
  assert.deepEqual(runHook({}), ["run test:portable", "run build:site"], "ordinary pushes must not touch the live desktop")
  assert.deepEqual(runHook({ PLUGIN_PREPUSH_HEADLESS: "1" }), ["run test:portable", "run test:headless", "run build:site"],
    "the full gate is available before push, in its isolated headless container")
} finally {
  fs.rmSync(hookSandbox, { recursive: true, force: true })
}

console.log("Headless local gate and native CI contracts passed")
