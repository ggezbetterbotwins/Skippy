'use strict'
const {isIPv4}=require('node:net')
// Only numeric global unicast addresses. Never resolve a name from an invite.
function publicIPv4(host){
  if(typeof host!=='string'||!isIPv4(host))return false
  const [a,b,c]=host.split('.').map(Number)
  return a>0 && a<224 && a!==10 && a!==127 &&
    !(a===100&&b>=64&&b<=127) && !(a===169&&b===254) &&
    !(a===172&&b>=16&&b<=31) && !(a===192&&(b===168||
      b===0&&(c===0||c===2)||b===88&&c===99||b===31&&c===196||b===52&&c===193||b===175&&c===48)) &&
    !(a===198&&(b===18||b===19||b===51&&c===100)) && !(a===203&&b===0&&c===113)
}
const virtualPort=45454
const onion=host=>typeof host==='string' && host.length===62 && /^[a-z2-7]{56}\.onion$/.test(host)
function interfaces(){
  return [
    {id:'tor',label:'Private internet · Tor',scope:'tor',allows:onion},
    {id:'local',label:'This computer only',scope:'local',bind:'127.0.0.1',allows:ip=>ip==='127.0.0.1'},
    {id:'direct',label:'Direct internet · IP visible',scope:'direct',bind:'0.0.0.0',allows:publicIPv4}
  ]
}
function selectNetwork(id='local') {
  const selected=interfaces().find(n=>n.id===id)
  if(!selected) throw Error('Unsupported network. No connection was attempted.')
  return selected
}
module.exports={interfaces,selectNetwork,onion,virtualPort,publicIPv4}
