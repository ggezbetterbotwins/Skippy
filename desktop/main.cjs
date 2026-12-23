'use strict'
const {app, BrowserWindow, protocol, ipcMain, session, clipboard, safeStorage,desktopCapturer} = require('electron')
const {randomUUID}=require('node:crypto')
const {dialog}=require('electron')
const {parseMedia}=require('./attachments.cjs')
const {Contacts}=require('./contacts.cjs')
const {Profile}=require('./profile.cjs')
const path = require('node:path')
const fs = require('node:fs/promises')
const {interfaces} = require('./network.cjs')
const {Receiver} = require('./invites.cjs')
const {Room} = require('./room.cjs')
const root = path.join(__dirname,'..','dist')
const origin = 'skippy://local/'
protocol.registerSchemesAsPrivileged([{scheme:'skippy',privileges:{standard:true,secure:true,supportFetchAPI:true}}])
app.setName('Skippy')
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
let win, room, receiver, lastInvite, contacts,contactKey
let picker
const canShare=()=>room&&!room.closed&&room.roomId&&(!room.stage||room.stage.isHost)
const capture=new Map()
function finishPicker(key){
  if(!picker)return
  const {callback,choices,timer,active}=picker
  picker=null
  clearTimeout(timer)
  const source=active===room&&canShare()&&choices.get(key)
  if(source)capture.set('screen',active)
  callback(source?{video:source}:null)
}
function releaseMedia(){
  finishPicker()
  capture.clear()
}
function resetKeys() {
  receiver?.destroy()
  receiver=null
  lastInvite=null
}
const isLocal = url => url === origin || url === origin+'index.html'
function leave() {
  releaseMedia()
  room?.close()
  room = null
  resetKeys()
}
function send(event,...args) {
  if (!win?.isDestroyed()) win.webContents.send(event,...args)
}
function trusted(event) {
  return event.sender === win?.webContents && event.senderFrame === win.webContents.mainFrame && isLocal(event.senderFrame.url)
}
function handle(name,handler) {
  ipcMain.handle(name, async (event,...args)=>{
    if (!trusted(event)) throw Error('Untrusted document')
    try { return {value:await handler(...args)} }
    catch (e) {
      return {error: e.code === 'EADDRINUSE' ? 'That UDP port is in use. Try another one.' :
        e.code ? 'Connection failed. Check your selected network and port.' : e.message.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[address]')}
    }
  })
}
handle('start',options=>{
  if(room) throw Error('Leave the current room first.')
  if(!['tor','local','direct'].includes(options?.network))throw Error('Choose a network.')
  const personal=options.useContact && options.code?contacts.receiver():null
  let active
  try {active=room=new Room(options,personal||receiver,path.join(app.getPath('userData'),'tor-network'))}
  finally {personal?.destroy()}
  active.on('progress',status=>send('progress',status))
  active.on('state',s=>{
    if(receiver) resetKeys()
    send('state',s)
  })
  active.on('failure',why=>{ if(room===active) {releaseMedia();room=null;send('failure',why)} })
  active.on('video',(id,kind,bytes)=>send('videoFrame',id,kind,bytes))
  active.on('post',(p,remove)=>send('post',p,remove))
  active.on('audio',(id,frame,_count,speaking)=>send('frame',id,frame,speaking))
  active.changed()
})
handle('leave',leave)
handle('post',(text,photo)=>room.post(text,photo))
handle('inspectFile',value=>{
  if(!canShare())throw Error('Only the host can attach files on Stage.')
  const media=parseMedia(value)
  if(!media)throw Error('Unsupported or damaged file. Use a smaller GIF, WebM or MP4 video up to 8 MiB.')
  return media.mime
})
handle('transferStatus',()=>{
  let sending=0,receiving=0
  if(room)for(const link of room.links.values()){
    const files=link.files
    if(files?.queue.length)sending++
    if(files?.incoming)receiving++
  }
  return {sending,receiving}
})
// Only export media from a retained, verified post. Neither sender nor
// renderer supplies a destination, extension or arbitrary filesystem path.
handle('saveMedia',async sig=>{
  const current=room
  const post=current?.history.find(m=>m.sig===sig)
  const file=post&&parseMedia(post.photo)
  if(!file)throw Error('This attachment is no longer available.')
  const ext=file.extension
  const result=await dialog.showSaveDialog(win,{
    title:'Save a local copy',defaultPath:'Skippy-'+sig.slice(0,12)+'.'+ext,
    filters:[{name:ext.toUpperCase(),extensions:[ext]}],properties:['dontAddToRecent']
  })
  if(result.canceled||room!==current||!current.history.includes(post))return false
  if(path.extname(result.filePath).toLowerCase()!=='.'+ext||path.basename(result.filePath).includes(':'))
    throw Error('Choose a new file ending in .'+ext)
  try{
    await fs.writeFile(result.filePath,file.bytes,{flag:'wx',mode:0o600})
  }catch(e){throw Error(e.code==='EEXIST'?'Choose a new file name. Existing files are protected.':'Could not save this attachment. Check folder permissions and free space.')}
  return true
})
handle('voice',(inVoice,muted)=>room.setVoice(inVoice,muted))
handle('camera',()=>{
  if(!canShare())throw Error('Only the host can broadcast video on Stage.')
  capture.set('camera',room)
})
handle('pick',key=>finishPicker(key))
handle('stopVideo',kind=>{
  if(kind==='screen')finishPicker()
  if(room&&capture.get(kind)===room)room.video.send(kind,Buffer.alloc(0))
  capture.delete(kind)
})
ipcMain.on('video',(event,kind,data)=>{
  if(trusted(event)&&canShare()&&capture.get(kind)===room)room.video.send(kind,data)
})
handle('networks',()=>interfaces().map(({label,id,scope})=>({label,id,scope})))
handle('request',()=>{
  if(room) throw Error('Already in a room.')
  receiver ??= new Receiver()
  return receiver.request
})
handle('contacts',()=>contacts.list())
handle('profile',()=>new Profile(app.getPath('userData'),safeStorage).load())
handle('saveProfile',p=>new Profile(app.getPath('userData'),safeStorage).save(p))
handle('editContacts',(action,input)=>{
  const result=contacts.update(action,input)
  if(action==='forget')contactKey=null
  return result
})
handle('personalKey',()=>{
  const personal=contacts.receiver()
  contactKey=personal.request
  personal.destroy()
  return contactKey
})
handle('stageAction',id=>room.stage?.action(id))
handle('invite',async request=>{
  const current=room
  const code=await current.invite(request)
  if(current!==room)throw Error('Room closed.')
  lastInvite=code
  return lastInvite
})
handle('revoke',()=>{
  if(room.stage)room.stage.revoke()
  else room.tickets.clear()
  lastInvite=null
})
handle('copy',value=>{
  if(typeof value !== 'string' || (value!==lastInvite && value!==receiver?.request && value!==contactKey)) throw Error('Code is no longer active.')
  clipboard.writeText(value)
})
ipcMain.on('audio',(event,bytes)=>{ if(trusted(event)) room?.audio(bytes) })

app.whenReady().then(()=>{
  contacts=new Contacts(app.getPath('userData'),safeStorage)
  const ses = session.fromPartition('skippy-volatile',{cache:false})
  const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.woff2':'font/woff2','.svg':'image/svg+xml'}
  ses.protocol.handle('skippy',async request=>{
    const url = new URL(request.url)
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
    if (url.host!=='local' || !/^(assets\/)?[\w.-]+$/.test(file) || !mime[path.extname(file)])
      return new Response(null,{status:404})
    try {
      return new Response(await fs.readFile(path.join(root,file)),{headers:{
        'Content-Type':mime[path.extname(file)],'Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src blob:; font-src 'self'; worker-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
      }})
    } catch {return new Response(null,{status:404})}
  })
  const allowed=(wc,perm,type)=>!!(wc&&wc===win?.webContents&&isLocal(wc.getURL())&&room&&(
    perm==='display-capture'&&type==='video'&&canShare()||
    perm==='media'&&(type==='audio'&&room.me.voice&&(!room.stage||room.stage.allowed)||
      type==='video'&&canShare()&&capture.get('camera')===room)))
  ses.setPermissionRequestHandler((wc,perm,cb,details)=>cb(
    details.mediaTypes?.length===1 && allowed(wc,perm,details.mediaTypes[0])))
  ses.setPermissionCheckHandler((wc,perm,origin,details)=>allowed(wc,perm,details.mediaType))
  ses.setDisplayMediaRequestHandler(async(request,callback)=>{
    if(!request.userGesture||!request.videoRequested||request.audioRequested||
       !request.frame||request.frame!==win?.webContents.mainFrame||!isLocal(request.frame.url)||
       !canShare()||picker||capture.has('screen'))return callback(null)
    const pending=picker={active:room,choices:new Map(),callback,timer:setTimeout(()=>finishPicker(),90000)}
    try{
      const sources=await desktopCapturer.getSources({types:['window','screen'],thumbnailSize:{width:0,height:0}})
      if(picker!==pending)return
      if(!sources.length)return finishPicker()
      const choices=sources.slice(0,128).map(source=>{
        const key=randomUUID()
        pending.choices.set(key,source)
        const screen=source.id.startsWith('screen:')
        return {key,screen,name:source.name.replace(/[\p{Cc}\p{Cf}]/gu,'').slice(0,160)||(screen?'Display':'Window')}
      })
      send('sources',choices)
    }catch{if(picker===pending)finishPicker()}
  })
  win = new BrowserWindow({
    ...(process.platform==='linux' && app.isPackaged?{icon:path.join(__dirname,'..','skippy.png')}:{}),
    title:'Skippy',width:1160,height:790,minWidth:900,minHeight:660,
    show:false,backgroundColor:'#F3F4FC',autoHideMenuBar:true,
    titleBarStyle:'hidden',titleBarOverlay:{color:'#00000000',symbolColor:'#696980',height:38},
    webPreferences:{session:ses,preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,
      sandbox:true,contextIsolation:true,webSecurity:true,backgroundThrottling:false,spellcheck:false,
      devTools:!app.isPackaged}
  })
  win.removeMenu()
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  win.webContents.on('render-process-gone',leave)
  win.webContents.on('did-start-navigation',leave)
  win.on('closed',()=>{leave();app.quit()})
  win.once('ready-to-show',()=>win.show())
  win.loadURL(origin)
})
app.on('before-quit',leave)
