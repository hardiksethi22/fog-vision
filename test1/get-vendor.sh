#!/usr/bin/env bash
# Downloads the AI files used by /test1 (not stored in git):
#   ONNX Runtime Web 1.31.1 (MIT) and the AnimeGANv3 Hayao model (Asher Chan: free for non-commercial use, unmodified).
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p vendor; T="$(mktemp -d)"
curl -sSfL https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.31.1.tgz | tar xz -C "$T"
cp "$T"/package/dist/{ort.webgpu.bundle.min.mjs,ort-wasm-simd-threaded.asyncify.wasm,ort-wasm-simd-threaded.asyncify.mjs,ort.wasm.bundle.min.mjs,ort-wasm-simd-threaded.wasm,ort-wasm-simd-threaded.mjs} vendor/
curl -sSfL -o vendor/hayao_36.onnx https://github.com/TachibanaYoshino/AnimeGANv3/releases/download/v1.1.0/AnimeGANv3_Hayao_36.onnx
echo "95ba7b219073fd5b12f569bc38056ffd3019cf4caf15b1feb9f73d1286c9f69d  vendor/hayao_36.onnx" | sha256sum -c
ls -la vendor
