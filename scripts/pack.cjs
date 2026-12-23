'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {Resvg} = require('@resvg/resvg-js')
const {NtExecutable,NtExecutableResource,Resource,Data} = require('resedit')
const {execFileSync} = require('node:child_process')
const pkg = require('../package.json')
const lock = require('../package-lock.json')
const out = path.resolve('release',pkg.version,'Skippy')
const app = path.join(out,'resources','app')
if(process.platform!=='win32'||process.arch!=='x64') throw Error('Package on Windows x64')
fs.mkdirSync(app,{recursive:true})
const runtime = path.dirname(require('electron'))
fs.cpSync(runtime,out,{recursive:true,filter:f=>!['electron.exe','default_app.asar'].includes(path.basename(f))})
const exe=NtExecutable.from(fs.readFileSync(require('electron')),{ignoreCert:true})
const res=NtExecutableResource.from(exe)
const svg=fs.readFileSync('public/bunny.svg')
const icons=[16,24,32,48,64,128,256].map(n=>{
  const png=new Resvg(svg,{fitTo:{mode:'width',value:n}}).render().asPng()
  return Data.RawIconItem.from(png,n,n,32)
})
Resource.IconGroupEntry.replaceIconsForResource(res.entries,1,1033,icons)
const vi=Resource.VersionInfo.fromEntries(res.entries)[0]
const [maj,min,patch]=pkg.version.split('.').map(Number)
vi.setFileVersion(maj,min,patch,0,1033)
vi.setProductVersion(maj,min,patch,0,1033)
vi.setStringValues({lang:1033,codepage:1200},{
 CompanyName:'Skippy',FileDescription:'Skippy',ProductName:'Skippy',
 OriginalFilename:'Skippy.exe',InternalName:'Skippy',LegalCopyright:'See included licenses'
})
vi.outputToResourceEntries(res.entries)
res.outputResource(exe)
fs.writeFileSync(path.join(out,'Skippy.exe'),Buffer.from(exe.generate()))
fs.writeFileSync(path.join(app,'package.json'),JSON.stringify({
  name:pkg.name,productName:'Skippy',version:pkg.version,main:pkg.main,dependencies:pkg.dependencies
}))
for(const dir of ['dist','desktop','vendor'])fs.cpSync(dir,path.join(app,dir),{recursive:true,filter:f=>path.basename(f)!=='linux-x64'})
for(const [dir,entry] of Object.entries(lock.packages)){
  if(!dir||entry.dev) continue
  fs.cpSync(dir,path.join(app,dir),{recursive:true,filter:file=>
    !file.endsWith('.bare') && (!file.includes('prebuilds'+path.sep)||file.includes('win32-x64'))})
}
let notices=''
for(const dep of ['react','react-dom','scheduler','lucide-react','@fontsource-variable/inter','@fontsource-variable/manrope']){
 notices+=dep+'\n'+fs.readFileSync(path.join('node_modules',dep,'LICENSE'),'utf8')+'\n\n'
}
fs.writeFileSync(path.join(out,'UI-LICENSES.txt'),notices)
fs.copyFileSync('README.md',path.join(out,'README.md'))
console.log('Portable app ready:',out)
// A repeat build can leave older hashed Vite chunks on the developer's PC.
const stale=fs.readdirSync(path.join(app,'dist','assets'))
  .filter(name=>!fs.existsSync(path.join('dist','assets',name)))
  .map(name=>'--exclude=Skippy/resources/app/dist/assets/'+name)
execFileSync('tar.exe',['-a','-cf','Skippy-win-x64.zip',...stale,'Skippy'],{cwd:path.dirname(out)})
console.log('Archive ready')
