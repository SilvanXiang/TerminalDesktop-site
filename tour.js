// Run the walkthrough in a separate instance so it never overwrites visitors' files.
const tourBar = byId('tour')
const tourStart = byId('tour-start')
const tourToggle = byId('tour-toggle')
const tourEnd = byId('tour-end')
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const key = (key,ctrl=false) => ({type:'key',key,ctrl})
const type = text => Array.from(text,c=>key(c==='\n'?'Enter':c))
const scenes = [
  ['Press G to see the folder as a grid.', [key('g')]],
  ['Open notes.md from the demo shell.', [{type:'shell'}, ...type('open notes.md\n')]],
  ['Press Ctrl+P to edit the Markdown heading.', [key('p',true), key('End'), ...type(' / Site A')]],
  ['Save with Ctrl+S, then preview the note with Ctrl+P.', [key('s',true),key('p',true)]],
  ['Open chart.png and press + to zoom in.', [{type:'open',name:'chart.png'},key('+')]]
]
let tourWorker, scene, position, stopped, waiting, timer, resumeOnReturn
function toggleLabel(label,icon) {
  tourToggle.querySelector('span').textContent=label
  tourToggle.querySelector('use').setAttribute('href','#'+icon)
}
function endWalkthrough() {
  if (!tourWorker) return
  clearTimeout(timer)
  tourWorker.terminate()
  tourWorker=null
  tourFrame=null
  screenBox.inert=false
  tourBar.hidden=true
  byId('controls').hidden=byId('touchkeys').hidden=false
  tourStart.disabled=false
  screenBox.style.background=frame.base
  transcript.textContent=frame.lines.map(row=>row.map(run=>run[3]).join('').trimEnd()).join('\n')
  fit()
  repaint()
  focus()
}
function step() {
  if(!tourWorker || waiting || stopped)return
  const events=scenes[scene][1]
  if (!position) {
    byId('chapter-number').textContent=(scene+1)+' / '+scenes.length
    byId('caption').textContent=scenes[scene][0]
  }
  const batch=reducedMotion.matches ? events : events.slice(position,position+1)
  position+=batch.length
  waiting=true
  tourWorker.postMessage(batch)
}
function pause() {
  stopped=true
  clearTimeout(timer)
  toggleLabel(reducedMotion.matches?'Next':'Resume','play')
}
function restart() {
  clearTimeout(timer)
  scene=position=0
  byId('elapsed').style.transform='scaleX(0)'
  stopped=waiting=resumeOnReturn=false
  toggleLabel(reducedMotion.matches?'Next':'Pause',reducedMotion.matches?'play':'pause')
  const {cols,rows}=size()
  waiting=true
  tourWorker.postMessage([{type:'init',cols,rows}])
}
function beginWalkthrough() {
  if(tourWorker || !ready || !frame || frame.quit)return
  tourStart.disabled=true
  tourBar.hidden=false
  byId('controls').hidden=byId('touchkeys').hidden=true
  screenBox.inert=true
  byId('caption').textContent='Opening a separate demo…'
  byId('chapter-number').textContent=''
  byId('elapsed').style.transform='scaleX(0)'
  tourToggle.disabled=true
  host.scrollIntoView({block:'center',behavior:reducedMotion.matches?'instant':'smooth'})
  tourWorker = new Worker('render-worker.js')
  const onFailure=()=>{
    endWalkthrough()
    byId('hints').textContent='The walkthrough could not load. You can still use the desktop above.'
  }
  tourWorker.onerror=onFailure
  tourWorker.onmessage=({data})=>{
    if(data.error)return onFailure()
    if(data.ready){tourToggle.disabled=false;tourToggle.focus({preventScroll:true});return restart()}
    waiting=false
    tourFrame=data.frame
    screenBox.style.background=tourFrame.base
    transcript.textContent=tourFrame.lines.map(row=>row.map(run=>run[3]).join('').trimEnd()).join('\n')
    repaint()
    let delay=68
    if (position===scenes[scene][1].length) {
      scene++
      position=0
      delay=1800
      if (reducedMotion.matches)pause()
    }else if(position===0 || scene===3 || scene===4)delay=640
    const partial=scene===scenes.length?0:position/scenes[scene][1].length
    byId('elapsed').style.transform='scaleX('+((scene+partial)/scenes.length)+')'
    if(scene===scenes.length){stopped=true;toggleLabel('Replay','restart');return}
    if (!stopped)timer=setTimeout(step,delay)
  }
}
tourStart.onclick=beginWalkthrough
tourEnd.onclick=endWalkthrough
tourToggle.onclick=()=>{
  resumeOnReturn=false
  if(scene===scenes.length)return restart()
  if(!stopped)return pause()
  stopped=false
  if (!reducedMotion.matches)toggleLabel('Pause','pause')
  step()
}
function checkVisibility(){
  if (!tourWorker || !tourFrame || scene===scenes.length || reducedMotion.matches)return
  const bounds=canvas.getBoundingClientRect()
  if(document.hidden || bounds.bottom<0 || bounds.top>innerHeight){
    if(!stopped){resumeOnReturn=true;pause()}
  }else if(resumeOnReturn)tourToggle.click()
}
document.addEventListener('visibilitychange',checkVisibility)
new IntersectionObserver(checkVisibility).observe(canvas)
document.addEventListener('keydown',e=>{
  if(tourWorker && e.key==='Escape'){e.preventDefault();endWalkthrough()}
})
reducedMotion.addEventListener('change',()=>{if(tourWorker)endWalkthrough()})
