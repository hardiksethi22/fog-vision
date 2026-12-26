#!/usr/bin/env bash
# Downloads the AI detector files used by /test (not stored in git). Apache-2.0: MediaPipe Tasks Vision, EfficientDet-Lite0.
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p vendor; T="$(mktemp -d)"
curl -sSfL https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-1.5.0.tgz | tar xz -C "$T"
cp "$T"/package/{vision_bundle.mjs,LICENSE,wasm/vision_wasm_module_internal.js,wasm/vision_wasm_module_internal.wasm} vendor/
curl -sSfL -o vendor/efficientdet_lite0.tflite https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/latest/efficientdet_lite0.tflite
ls -la vendor
