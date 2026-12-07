// Turns a recorded voice note into text on the device, with Whisper (open-source speech model).
// The model downloads once (about 77 MB), then the browser keeps it and it works offline.
import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1";

env.allowLocalModels = false;
const MODELS = ["onnx-community/whisper-base.en", "onnx-community/whisper-tiny.en"];
let asr = null, loading = null;

function load(post) {
  if (asr) return Promise.resolve(asr);
  if (!loading) loading = (async () => {
    let lastErr;
    for (const id of MODELS) {
      try {
        const m = await pipeline("automatic-speech-recognition", id, {
          dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
          device: "wasm",
          progress_callback: p => post({ type: "progress", p: { status: p.status, file: p.file, loaded: p.loaded, total: p.total } })
        });
        post({ type: "model", id });
        return m;
      } catch (e) { lastErr = e; post({ type: "log", msg: id + " failed: " + (e?.message || e) }) }
    }
    throw lastErr;
  })().then(m => (asr = m)).catch(e => { loading = null; throw e });
  return loading;
}

self.onmessage = async ({ data }) => {
  const post = m => self.postMessage({ ...m, id: data.id });
  try {
    const a = await load(post);
    if (data.type === "load") { post({ type: "ready" }); return }
    const out = await a(data.audio, { chunk_length_s: 30, stride_length_s: 5 });
    const text = (Array.isArray(out) ? out.map(o => o.text).join(" ") : out.text || "").replace(/\s+/g, " ").trim();
    post({ type: "done", text });
  } catch (e) {
    post({ type: "error", msg: String(e?.message || e) });
  }
};
