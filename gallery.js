// Browser transport for tdesk. All app state, window geometry and hit testing live in Rust.
const byId = id => document.getElementById(id)
const host = byId('playground')
const screenBox = byId('screen')
const canvas = byId('terminal')
const input = byId('keys')
const transcript = byId('transcript')
const sample = byId('sample')
const palette = byId('palette')
const fullscreen = byId('fullscreen')
const notice = byId('notice')
const retry = notice.querySelector('button')
const ctx = canvas.getContext('2d', {alpha: false})
const fontFace = '"Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace'
const segmenter = new Intl.Segmenter(undefined, {granularity:'grapheme'})
let frame, tourFrame, worker, pending = [], busy = false, ready = false
let requested = {}, pointer = null, dockHover = null, internalClipboard = false

// Size from the measured terminal box. Every mouse coordinate uses the same grid as the canvas.
function size() {
  const {width, height} = canvas.getBoundingClientRect()
  const target = width < 550 ? 8 : width < 850 ? 8.6 : 9.45
  const cols = Math.max(48,Math.min(240,Math.floor(width / target)))
  const rows = Math.max(12,Math.min(96,Math.round(height / (width / cols * 1.96))))
  return {cols,rows}
}
function send(event) {
  if (!ready) return
  if (event.type === 'mouse' && ['drag','move'].includes(event.kind) && pending.at(-1)?.kind === event.kind) pending.pop()
  if (event.type === 'resize' && pending.at(-1)?.type === 'resize') pending.pop()
  pending.push(event)
  flush()
}
function flush() {
  if (!busy && pending.length) {
    worker.postMessage(pending)
    pending = []
    busy = true
  }
}
function showNotice(message, action) {
  notice.querySelector('span').textContent = message
  retry.textContent = action
  retry.hidden = !action
  notice.hidden = false
  input.disabled = sample.disabled = palette.disabled = true
}
function failure(message) {
  console.error(message)
  ready = false
  showNotice('Could not load the terminal demo.', 'Retry')
}
function reset() {
  pending = []
  pointer = dockHover = null
  internalClipboard = false
  requested = size()
  const events = [{type:'init', example:true, ...requested}]
  if (requested.cols >= 88 && (requested.cols < 96 || requested.rows < 24)) events.push({type:'open', name:'main.rs'}, {type:'tile'})
  pending.push(...events)
  flush()
}
function boot() {
  worker?.terminate()
  ready = busy = false
  showNotice('Loading tdesk…', '')
  if (location.protocol === 'file:') {
    showNotice('Open the hosted demo or serve this folder over HTTP.', '')
    return
  }
  worker = new Worker('render-worker.js')
  worker.onerror = failure
  worker.onmessage = ({data}) => {
    busy = false
    if (data.error) return failure(data.error)
    if (data.ready) {
      ready = true
      return reset()
    }
    frame = data.frame
    if (frame.quit) { byId('tour-start').disabled = true; return showNotice('The demo has closed.', 'Start again') }
    notice.hidden = true
    input.disabled = false
    sample.disabled = palette.disabled = frame.modal
    palette.value = frame.theme
    screenBox.style.background = frame.base
    screenBox.toggleAttribute('data-light', ['Paper','One Half Light'].includes(frame.theme))
    transcript.textContent = frame.lines.map(row=>row.map(s=>s[3]).join('').trimEnd()).join('\n')
    byId('tour-start').disabled = false
    canvas.dataset.grid = frame.cols + 'x' + frame.rows
    repaint()
    flush()
  }
}

// Paint using the exact foreground, background, modifiers and starting column of each Rust run.
function repaint() {
  const visible = tourFrame ?? frame
  if (!visible || visible.quit) return
  const {width,height} = canvas.getBoundingClientRect()
  const w = Math.round(width * devicePixelRatio), h = Math.round(height * devicePixelRatio)
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const cw = w / visible.cols, ch = h / visible.rows
  const x = col => Math.round(col * cw), y = row => Math.round(row * ch)
  ctx.font = '100px ' + fontFace
  const fontSize = Math.min(ch * .89, cw * 100 / ctx.measureText('M').width)
  const fonts = ['','bold ','italic ','bold italic '].map(s=>s+fontSize+'px '+fontFace)
  ctx.font = fonts[0]
  const metrics = ctx.measureText('Hg')
  const baseline = (ch + metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'center'
  const thickness = Math.max(1, Math.round(fontSize / 14))
  ctx.fillStyle = visible.base
  ctx.fillRect(0,0,w,h)
  function strokeLine(left,right,top,bottom,glyph) {
    const cx = Math.round((left+right-thickness)/2)
    const cy = Math.round((top+bottom-thickness)/2)
    if ('╭╮╰╯'.includes(glyph)) {
      const sx=cx+thickness/2, sy=cy+thickness/2
      ctx.beginPath()
      ctx.moveTo('╭╰'.includes(glyph) ? right : left,sy)
      ctx.quadraticCurveTo(sx,sy,sx,'╭╮'.includes(glyph) ? bottom : top)
      ctx.lineWidth=thickness
      ctx.strokeStyle=ctx.fillStyle
      ctx.stroke()
    }
    if ('─┼├┬┴'.includes(glyph)) ctx.fillRect(cx,cy,right-cx,thickness)
    if ('─┼┤┬┴'.includes(glyph)) ctx.fillRect(left,cy,cx+thickness-left,thickness)
    if ('│┼├┤┴'.includes(glyph)) ctx.fillRect(cx,top,thickness,cy+thickness-top)
    if ('│┼├┤┬'.includes(glyph)) ctx.fillRect(cx,cy,thickness,bottom-cy)
  }
  visible.lines.forEach((row,r)=>{
    const top=y(r), bottom=y(r+1), mid=Math.round((top+bottom)/2)
    row.forEach(([fg,bg,flags,text,start],i)=>{
      const end=row[i+1]?.[4] ?? visible.cols
      const left=x(start), right=x(end)
      ctx.fillStyle=bg
      ctx.fillRect(left,top,right-left,bottom-top)
      ctx.fillStyle=fg
      ctx.font=fonts[flags&3]
      const simple=/^[\x20-\x7e]*$/.test(text)
      const letters=simple?text:Array.from(segmenter.segment(text),part=>part.segment)
      const stride=(end-start)/letters.length
      for(let j=0;j<letters.length;j++){
        const glyph=letters[j]
        if(glyph===' ') continue
        const l=x(start+j*stride), rr=x(start+(j+1)*stride)
        if('─│┼├┤┴┬╭╮╰╯'.includes(glyph)) strokeLine(l,rr,top,bottom,glyph)
        else if(glyph==='▀') ctx.fillRect(l,top,rr-l,mid-top)
        else if(glyph==='▄') ctx.fillRect(l,mid,rr-l,bottom-mid)
        else if(glyph==='█') ctx.fillRect(l,top,rr-l,bottom-top)
        else ctx.fillText(glyph,(l+rr)/2,Math.round(top+baseline),Math.max(cw*stride,rr-l))
      }
      if(flags&4)ctx.fillRect(left,bottom-thickness*2,right-left,thickness)
      if(flags&8)ctx.fillRect(left,mid,right-left,thickness)
    })
  })
  const [col,row] = visible.cursor || [0,0]
  input.style.left=canvas.offsetLeft+width*col/visible.cols+'px'
  input.style.top=canvas.offsetTop+height*row/visible.rows+'px'
  if (visible.cursor && (tourFrame || document.activeElement === input)) {
    ctx.fillStyle=visible.accent
    ctx.fillRect(x(col),y(row),thickness*2,y(row+1)-y(row))
  }
}

function fit() {
  if(tourFrame) { repaint(); return }
  if(!ready || frame?.quit)return
  const next=size()
  if(next.cols!==requested.cols || next.rows!==requested.rows){
    requested=next
    send({type:'resize',...next})
  } else repaint()
}
new ResizeObserver(fit).observe(canvas)
function toggleSize(){
  const expanded=host.classList.toggle('expanded')
  fullscreen.querySelector('use').setAttribute('href',expanded?'#shrink':'#expand')
  fullscreen.setAttribute('aria-label',expanded?'Leave full screen':'Enter full screen')
  fullscreen.title=fullscreen.getAttribute('aria-label')
  document.querySelectorAll('header, .lead, #hints, .chapter, footer').forEach(el=>el.inert=expanded)
  fit()
}
fullscreen.onclick=toggleSize
retry.onclick=()=>ready?reset():boot()
byId('reset').onclick=()=>ready?reset():boot()
const focus=()=>input.focus({preventScroll:true})
sample.onchange=()=>{
  send({type:'open',name:sample.value})
  sample.value=''
  focus()
}
palette.onchange=()=>{
  send({type:'theme',index:palette.selectedIndex})
  focus()
}

function at(e) {
  const b=canvas.getBoundingClientRect()
  return {
    x:Math.max(0,Math.min(frame.cols-1,Math.floor((e.clientX-b.left)*frame.cols/b.width))),
    y:Math.max(0,Math.min(frame.rows-1,Math.floor((e.clientY-b.top)*frame.rows/b.height)))
  }
}
const modifiers=e=>({ctrl:e.ctrlKey||e.metaKey,shift:e.shiftKey})
function mouse(e,kind,button=0) {
  send({type:'mouse',kind,button,...at(e),...modifiers(e),time:performance.now()})
}
canvas.oncontextmenu=canvas.onauxclick=e=>e.preventDefault()
canvas.onpointerdown=e=>{
  if (!ready || !frame || pointer || ![0,1,2].includes(e.button)) return
  e.preventDefault()
  focus()
  canvas.setPointerCapture(e.pointerId)
  pointer={id:e.pointerId,button:e.button,...at(e)}
  mouse(e,'down',pointer.button)
}
function hoverDock(pos) {
  if (!ready || !frame || frame.quit || tourFrame) return
  const col = pos && pos.y===frame.rows-1 && frame.dock.includes(pos.x) ? pos.x : null
  if (col===dockHover) return
  dockHover=col
  send({type:'mouse',kind:'move',x:col??0,y:col===null?0:frame.rows-1,time:performance.now()})
}
canvas.onpointerleave=()=>{if(!pointer)hoverDock(null)}
canvas.onpointermove=e=>{
  if (!pointer) {
    if (frame && e.pointerType!=='touch' && !e.buttons) hoverDock(at(e))
    return
  }
  if(pointer.id!==e.pointerId||pointer.button!==0)return
  const pos=at(e)
  if(pos.x===pointer.x&&pos.y===pointer.y)return
  Object.assign(pointer,pos)
  mouse(e,'drag')
}
canvas.onpointerup=canvas.onpointercancel=e=>{
  if(pointer?.id!==e.pointerId)return
  mouse(e,'up',pointer.button)
  pointer=null
  const b=canvas.getBoundingClientRect()
  const inside=e.clientX>=b.left&&e.clientX<b.right&&e.clientY>=b.top&&e.clientY<b.bottom
  if(inside&&e.pointerType!=='touch')hoverDock(at(e))
  else hoverDock(null)
}
canvas.addEventListener('wheel',e=>{
  if (!frame || !ready || document.activeElement!==input || e.ctrlKey || !e.deltaY) return
  e.preventDefault()
  mouse(e,e.deltaY<0?'wheelup':'wheeldown')
},{passive:false})

const special=/^(Backspace|Enter|Tab|Escape|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right)|Delete|F([1-9]|1[0-2]))$/
input.onfocus=input.onblur=repaint
input.onkeydown=e=>{
  if(e.isComposing || e.keyCode===229 || e.altKey) return
  if(e.shiftKey && e.key==='Tab'){
    if(host.classList.contains('expanded'))toggleSize()
    return
  }
  if(!(special.test(e.key)||Array.from(e.key).length===1))return
  const {ctrl,shift}=modifiers(e)
  let key=ctrl ? e.key.toLowerCase() : e.key
  if(ctrl){
    if(key==='r')key='h'
    if(key==='f'||key==='h')internalClipboard=false
    if(key==='v'&&!internalClipboard)return
    if(key==='x'||key==='c')internalClipboard=true
  }
  e.preventDefault()
  send({type:'key',key,ctrl,shift})
}
input.onpaste=e=>{
  e.preventDefault()
  internalClipboard=false
  send({type:'paste',text:e.clipboardData.getData('text/plain')})
}
input.onbeforeinput=e=>{
  const key={deleteContentBackward:'Backspace',deleteContentForward:'Delete',insertLineBreak:'Enter'}[e.inputType]
  if(!key || e.isComposing)return
  e.preventDefault()
  send({type:'key',key})
}
function commitText(){
  if(!input.value)return
  const text=input.value
  input.value=''
  send(Array.from(text).length===1?{type:'key',key:text}:{type:'paste',text})
}
input.oncompositionend=()=>requestAnimationFrame(commitText)
input.oninput=e=>{if(!e.isComposing)commitText()}
for(const btn of document.querySelectorAll('#touchkeys button')){
  btn.onpointerdown=e=>e.preventDefault()
  btn.onclick=()=>{
    send({type:'key',key:btn.dataset.key,ctrl:btn.hasAttribute('data-ctrl')})
    focus()
  }
}
boot()
