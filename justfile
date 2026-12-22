set dotenv-load := true
set positional-arguments := true

mod ops

api := "packages/api"

# list recipes
default:
    @just --list --list-submodules

# install dependencies
install:
    pnpm install

# type-check the library, tests and examples
check: ops::quality::check

# run the offline test suite
test *args:
    @just ops quality test "$@"

# check + test: the gate for every step
gate: ops::quality::gate

# run speed and memory profiling benchmarks
bench *args:
    @just ops bench run "$@"

# opt-in live tests against real provider APIs (uses .env; costs money)
live *args:
    @just ops quality live "$@"

# run an example, e.g. `just example triage`
example name:
    cd {{api}} && node --env-file-if-exists=../../.env examples/{{name}}.ts

# run a cookbook offline (add `--live` for live TypeSafe Jev), e.g. `just cookbook llms-and-agents/function-calling`
cookbook path *args:
    node --env-file-if-exists=.env cookbooks/{{path}}/index.ts "$@"

# type-check, test and run every cookbook offline
cookbooks-check:
    cd cookbooks && pnpm exec tsc -p tsconfig.json --noEmit
    cd cookbooks && node --test 'test/*.test.ts'
    @set -e; count=0; for f in cookbooks/*/*/index.ts; do echo "=== $f ==="; node "$f" > /dev/null; count=$((count + 1)); done; echo "All $count cookbooks passed!"

# Show, check, set, or bump the package version.
version *args:
    node ops/version/version.mjs "$@"

# Build an installable JavaScript and TypeScript declaration archive.
package destination="dist":
    @just ops package build "$@"

# Publish the current version and compiled package to the GitHub release for origin.
release *args:
    @just ops release publish "$@"
