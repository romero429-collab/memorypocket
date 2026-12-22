#!/bin/sh
# Rebuild the WASM core and the JS fallback that Expo Go runs.
set -eu
cd "$(dirname "$0")/.."
cargo build --profile wasm --target wasm32-unknown-unknown --locked -p memorypocket_core
cp target/wasm32-unknown-unknown/wasm/memorypocket_core.wasm app/assets/memorypocket_core.wasm
npx --yes -p binaryen@132 wasm2js app/assets/memorypocket_core.wasm -o app/assets/coreFallback.txt --emscripten
