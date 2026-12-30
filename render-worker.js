// Only the in-memory Rust desktop runs here. The worker has no access to a system shell.
const encoder = new TextEncoder()
const decoder = new TextDecoder()

function processEvent(api, event) {
  const input = encoder.encode(JSON.stringify(event))
  const offset = api.reserve(input.length)
  new Uint8Array(api.memory.buffer, offset, input.length).set(input)
  const length = api.dispatch()
  const frame = JSON.parse(decoder.decode(new Uint8Array(api.memory.buffer, api.output(), length)))
  if (frame.error) throw new Error(frame.error)
  return frame
}

async function boot() {
  const response = await fetch('renderer.wasm', {cache: 'no-cache'})
  if (!response.ok) throw new Error('Renderer download failed (' + response.status + ')')
  const {instance} = await WebAssembly.instantiate(await response.arrayBuffer())
  onmessage = ({data}) => {
    try {
      let frame
      for (const event of data) frame = processEvent(instance.exports, event)
      postMessage({frame})
    } catch (error) {
      postMessage({error: error.message})
    }
  }
  postMessage({ready: true})
}
boot().catch(error => postMessage({error: error.message}))
