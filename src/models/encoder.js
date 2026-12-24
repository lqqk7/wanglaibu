import { Tokenizer } from './vendor/tokenizers.min.mjs';
import * as ort from './vendor/ort.wasm.min.mjs';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('./vendor/', import.meta.url).href;
const json = (bytes) => JSON.parse(new TextDecoder().decode(bytes));
export const dot = (x, y) => x.reduce((sum, v, i) => sum + v * y[i], 0);

export async function createEncoder(name, files) {
  if (!['bge', 'e5'].includes(name)) throw Error('Unknown model');
  const bge = name === 'bge';
  const tokenizer = new Tokenizer(json(files['tokenizer.json']), json(files['tokenizer_config.json']));
  const session = await ort.InferenceSession.create(new Uint8Array(files['model_int8.onnx']), { executionProviders: ['wasm'] });
  async function encode(text, query = false) {
    const prefix = bge ? (query ? '为这个句子生成表示以用于检索相关文章：' : '') : (query ? 'query: ' : 'passage: ');
    const { ids } = tokenizer.encode(prefix + text);
    if (ids.length > 512) { ids[511] = ids.at(-1); ids.length = 512; }
    const feed = {};
    for (const key of session.inputNames) {
      if (!['input_ids', 'attention_mask', 'token_type_ids'].includes(key)) throw Error(key);
      const data = BigInt64Array.from(ids, (id) => key === 'input_ids' ? BigInt(id) : key === 'attention_mask' ? 1n : 0n);
      feed[key] = new ort.Tensor('int64', data, [1, ids.length]);
    }
    const out = await session.run(feed);
    const matrix = out.last_hidden_state || out[session.outputNames[0]];
    const [batch, tokens, dim] = matrix.dims;
    if (batch !== 1 || tokens !== ids.length || dim !== (bge ? 512 : 384)) throw Error(matrix.dims.join());
    // 单条推理无补齐，均值池化中的除数在归一化时抵消。
    const v = new Float64Array(dim);
    for (let t = 0; t < (bge ? 1 : tokens); t++) {
      for (let j = 0; j < dim; j++) v[j] += matrix.data[t * dim + j];
    }
    const norm = Math.sqrt(dot(v, v));
    if (!Number.isFinite(norm) || !norm) throw Error('Invalid embedding');
    return v.map((x) => x / norm);
  }
  return { encode, release: () => session.release() };
}
