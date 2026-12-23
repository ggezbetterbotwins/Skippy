type UserProfile={name:string,avatar:number,bio:string,picture:string,motion?:number[]}
type Person = UserProfile & {id:string, voice:boolean, muted:boolean, connected:boolean}
type Network = {id:string,label:string,scope:'local'|'tor'|'direct'}
type VideoKind='screen'|'camera'
type ShareChoice={key:string,screen:boolean,name:string}
type Contact={name:string,key:string}
type Guest=Pick<Person,'id'|'name'|'avatar'>
type StageInfo={open:boolean,ready:boolean,protected:boolean,recovering:boolean,stranded:boolean,stats?:{blocks:number,peak:number},live:number,count:number,speaker:Guest,allowed:boolean,raised:boolean,requests:Guest[],downstream:number}
type State = {id:string, host:string, room:string, port:number, people:Person[],incomplete:boolean,scope:Network['scope'],capacity:number,stage?:StageInfo}
type Post = UserProfile & {author:string,text:string,photo:string,at:number,sig:string}
type Stop = ()=>void
interface Window {
  skippy:{
    inspectFile(value:string):Promise<string>
    saveMedia(sig:string):Promise<boolean>
    transferStatus():Promise<{sending:number,receiving:number}>
    start(options:UserProfile & {room?:string,code?:string,port:number,network:string,mode:'call'|'stage'|'open',seats:number,useContact:boolean,publicIP?:string,directConsent?:boolean}):Promise<void>
    camera():Promise<void>
    pick(key?:string):Promise<void>
    stopVideo(kind:VideoKind):Promise<void>
    video(kind:VideoKind,data:Uint8Array):void
    onSources(fn:(choices:ShareChoice[])=>void):Stop
    onVideo(fn:(id:string,kind:VideoKind,data:Uint8Array)=>void):Stop
    profile():Promise<UserProfile|null>
    saveProfile(p:UserProfile|null):Promise<UserProfile|null>
    contacts():Promise<Contact[]>
    editContacts(action:'save'|'remove'|'import'|'forget',input:Contact|string):Promise<Contact[]>
    personalKey():Promise<string>
    stageAction(id?:string):Promise<void>
    leave():Promise<void>
    voice(on:boolean,muted:boolean):Promise<void>
    post(text:string,photo:string):Promise<void>
    invite(request:string):Promise<string>
    onProgress(fn:(text:string)=>void):Stop
    copy(value:string):Promise<void>
    request():Promise<string>
    revoke():Promise<void>
    networks():Promise<Network[]>
    audio(data:Uint8Array):void
    onState(fn:(s:State)=>void):Stop
    onPost(fn:(p:Post,remove:string[])=>void):Stop
    onFailure(fn:(why:string)=>void):Stop
    onAudio(fn:(id:string,frame:Uint8Array,active?:string)=>void):Stop
  }
}
