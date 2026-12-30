#!/usr/bin/env bash
# Downloads the AI files used by /test1 (not stored in git):
#   ONNX Runtime Web 1.31.1 (MIT). They are the backup for jsDelivr, see worker.js. After an update, change version and fingerprints there.
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p vendor; T="$(mktemp -d)"
curl -sSfL https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.31.1.tgz | tar xz -C "$T"
cp "$T"/package/dist/{ort.webgpu.bundle.min.mjs,ort-wasm-simd-threaded.asyncify.wasm,ort-wasm-simd-threaded.asyncify.mjs,ort.wasm.bundle.min.mjs,ort-wasm-simd-threaded.wasm,ort-wasm-simd-threaded.mjs} vendor/
ls -la vendor
