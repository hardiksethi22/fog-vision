/* Object detector worker: MediaPipe Tasks Vision (Apache-2.0) with EfficientDet-Lite0, all files self-hosted. */
import { FilesetResolver, ObjectDetector } from './vendor/vision_bundle.mjs';
const WANT = ['person', 'bicycle', 'car', 'motorcycle', 'bus', 'truck', 'train', 'dog', 'horse', 'sheep', 'cow', 'elephant'];
const NAME = { car: 'vehicle', truck: 'vehicle', bus: 'vehicle', train: 'vehicle' };   // it often mixes these up in fog
let det = null, busy = null;
async function start() {
  const files = await FilesetResolver.forVisionTasks(new URL('./vendor', self.location.href).href, true);
  det = await ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: new URL('./vendor/efficientdet_lite0.tflite', self.location.href).href, delegate: 'CPU' },
    runningMode: 'IMAGE', scoreThreshold: 0.2, maxResults: 20, categoryAllowlist: WANT,
  });
  self.postMessage({ ready: true });
}
self.onmessage = async (m) => {
  try {
    if (!det) { busy = busy || start(); await busy; }
    const { image, t } = m.data; if (!image) return;
    const t0 = performance.now(), w = image.width, h = image.height, r = det.detect(image); image.close();
    self.postMessage({ t, ms: performance.now() - t0, boxes: r.detections.map((d) => ({ x: d.boundingBox.originX / w, y: d.boundingBox.originY / h, w: d.boundingBox.width / w, h: d.boundingBox.height / h, name: NAME[d.categories[0].categoryName] || d.categories[0].categoryName, score: d.categories[0].score })) });
  } catch (e) { self.postMessage({ error: String((e && e.message) || e) }); }
};
