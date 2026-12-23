const {ipcRenderer,contextBridge} = require('electron')
const call = name => async (...args) => {
  const result = await ipcRenderer.invoke(name,...args)
  if (result.error) throw Error(result.error)
  return result.value
}
const listen = channel => callback => {
  const handler = (_, ...args) => callback(...args)
  ipcRenderer.on(channel,handler)
  return ()=>ipcRenderer.removeListener(channel,handler)
}
contextBridge.exposeInMainWorld('skippy',{
  inspectFile:call('inspectFile'),saveMedia:call('saveMedia'),transferStatus:call('transferStatus'),
  camera:call('camera'),pick:call('pick'),stopVideo:call('stopVideo'),
  video:(kind,data)=>ipcRenderer.send('video',kind,data),onVideo:listen('videoFrame'),onSources:listen('sources'),
  profile:call('profile'),saveProfile:call('saveProfile'),
  contacts:call('contacts'),editContacts:call('editContacts'),personalKey:call('personalKey'),stageAction:call('stageAction'),
  start:call('start'),leave:call('leave'),post:call('post'),voice:call('voice'),
  networks:call('networks'),request:call('request'),invite:call('invite'),copy:call('copy'),revoke:call('revoke'),
  onState:listen('state'),onPost:listen('post'),onFailure:listen('failure'),onAudio:listen('frame'),onProgress:listen('progress'),
  audio:bytes=>ipcRenderer.send('audio',bytes)
})
