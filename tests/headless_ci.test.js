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
assert.match(headless, /python3 "\$root\/scripts\/woodpecker-steps\.py" "\$root\/\.woodpecker\/\$1\.yml"/,
  "every image, command, user and network comes from the Woodpecker files")
assert.doesNotMatch(headless, /@sha256:/, "no second copy of any image pin")
assert.doesNotMatch(headless, /woodpecker-(?:plugin|repository)\.sh/, "no second copy of any step command")
for (const forbidden of [/WAYLAND_DISPLAY/, /XDG_RUNTIME_DIR/, /\/run\/user/, /DBUS/i, /PIPEWIRE_REMOTE/, /\/dev\/dri/, /docker\.sock/, /--privileged/, /--env-host/, /--network[ =]host/])
  assert.doesNotMatch(headless, forbidden, `host desktop or privilege leak: ${forbidden}`)
assert.equal((headless.match(/--volume /g) || []).length, 2, "only the private snapshot is mounted")
assert.match(headless, /--cap-drop ALL/)
assert.match(headless, /core\.hooksPath=\/dev\/null push --quiet --no-verify/, "snapshots never run repository hooks")
assert.match(headless, /GIT_INDEX_FILE=\$index git -C "\$root" add --all/, "the user's index is untouched")

// The step reader reproduces each pipeline; the runtime gate stays offline and unprivileged.
const steps = name => {
  const result = spawnSync("python3", [path.join(root, "scripts/woodpecker-steps.py"), path.join(root, `.woodpecker/${name}.yml`)], { encoding: "utf8" })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}
const plugin = steps("plugin").steps
assert.deepEqual(plugin.map(step => [step.name, step.user, step.network]),
  [["prepare", "root", "default"], ["plugin", "10042:10042", "none"]])
assert.deepEqual(plugin[0].commands.slice(1), ["bash scripts/woodpecker-plugin.sh --prepare"])
assert.deepEqual(plugin[1].commands.slice(1), ["bash scripts/woodpecker-plugin.sh --offline"])
for (const scope of ["plugin", "site"]) {
  for (const step of steps(scope).steps) {
    assert.ok(step.commands[0].includes(`node scripts/ci-scope.cjs ${scope}`))
    for (const [event, files, skip] of [
      ["pull_request", '["docs/index.html"]', scope === "plugin"],
      ["pull_request", '["Button.qml"]', scope === "site"],
      ["pull_request", '["Button.qml","docs/index.html"]', false],
      ["pull_request", "[]", false],
      ["pull_request", "invalid", false],
      ["manual", '["specs/plan.md"]', false]
    ]) {
      const probe = spawnSync("sh", ["-ec", step.commands[0] + "\necho run"], {
        cwd: root, encoding: "utf8", env: { ...process.env, CI_PIPELINE_EVENT: event, CI_PIPELINE_FILES: files }
      })
      assert.equal(probe.status, 0, probe.stderr)
      assert.equal(probe.stdout.trim(), skip ? `No ${scope} inputs changed` : "run")
    }
  }
}
assert.deepEqual(steps("compatibility").steps.map(step => step.failure), ["fail", "ignore"], "only the canary may fail")
assert.deepEqual(steps("repository").steps.map(step => step.name), ["source-and-workflow-policy", "repository-documents"])
assert.deepEqual(steps("site").steps.map(step => step.name), ["build-site", "accessibility"])
const [development] = steps("devenv").steps
assert.equal(development.name, "development-environment")
assert.equal(development.environment.DEVENV_INPUTS, "^(backend/|p2p-control$)", "backend and control CLI changes validate devenv")
// Tagged pins are refreshed by the image workflow; the qualified toolchain image stays digest-only.
for (const file of fs.readdirSync(path.join(root, ".woodpecker"))) {
  if (["macos.yaml", "packaging.yaml"].includes(file)) {
    const local = read(`.woodpecker/${file}`)
    assert.match(local, /^  backend: local$/m)
    assert.doesNotMatch(local, /pull_request|from_secret|privileged:/)
    assert.ok(local.includes(file === "macos.yaml" ? "runner: mac01" : "runner: build01"))
    assert.match(local, /^    image: bash$/m)
  }
  for (const [, image] of read(`.woodpecker/${file}`).matchAll(/^\s+image: (\S+)$/gm)) {
    if (["macos.yaml", "packaging.yaml"].includes(file) && image === "bash") continue
    assert.match(image, /^(?:ghcr\.io\/bolens\/omarchy-plugin-ci@sha256:[0-9a-f]{64}|[^@\s]+:[A-Za-z0-9_][A-Za-z0-9_.-]*@sha256:[0-9a-f]{64})$/,
      `${file}: ${image} must be name:tag@sha256 (or the frozen toolchain image)`)
  }
}
const usage = spawnSync("bash", [path.join(root, "scripts/test-headless"), "--help"], { encoding: "utf8" })
assert.equal(usage.status, 0)
assert.match(usage.stdout, /Pipelines: compatibility devenv plugin repository site/)
assert.equal(spawnSync("bash", [path.join(root, "scripts/test-headless"), "bogus"], { encoding: "utf8" }).status, 2)

// Shared CI files are vendored from the pinned bolens/.github revision and checked for drift.
const repositoryScript = read("scripts/woodpecker-repository.sh")
const tooling = repositoryScript.match(/^revision=([0-9a-f]{40})$/m)[1]
assert.match(repositoryScript, /sync-omarchy-plugin-ci\.py" check "\$PWD"/)
// The committed changelog page must match a fresh render of CHANGELOG.md.
assert.match(repositoryScript, /^bash scripts\/check-changelog-page\.sh$/m)
const images = read(".github/workflows/woodpecker-images.yml")
assert.match(images, new RegExp(`reusable-woodpecker-images\\.yml@${tooling}\\n[\\s\\S]*tooling-ref: ${tooling}`))
assert.match(images, /schedule:/)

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
const hosted = read(".github/workflows/devenv.yml")
assert.match(hosted, /runs-on: macos-latest/)
assert.match(hosted, /run: devenv test/)
assert.doesNotMatch(hosted, /ubuntu-|docker build|development-container/)
assert.match(read(".woodpecker/packaging.yaml"), /runner: build01/)
assert.match(read(".woodpecker/macos.yaml"), /runner: mac01/)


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
