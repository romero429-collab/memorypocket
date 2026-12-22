#!/bin/sh
# Rebuild the WASM core and the JS fallback that Expo Go runs.
# Panic paths inside dependency crates include the Cargo home, which differs
# between machines. Remap those paths so the committed bytes stay stable.
set -eu
cd "$(dirname "$0")/.."
cargo_home="${CARGO_HOME:-$HOME/.cargo}"
export RUSTFLAGS="${RUSTFLAGS:+$RUSTFLAGS }--remap-path-prefix=${cargo_home}=/cargo --remap-path-prefix=$(pwd)=/memorypocket -C link-arg=--export-memory"
cargo build --profile wasm --target wasm32-unknown-unknown --locked -p memorypocket_core
cp target/wasm32-unknown-unknown/wasm/memorypocket_core.wasm app/assets/memorypocket_core.wasm
npx --yes -p binaryen@132 wasm2js app/assets/memorypocket_core.wasm -o app/assets/coreFallback.txt --emscripten
