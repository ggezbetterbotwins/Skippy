'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const {Resvg}=require('@resvg/resvg-js')
const pkg=require('../package.json')
const lock=require('../package-lock.json')
if(process.platform!=='linux'||process.arch!=='x64')throw Error('Package on Linux x64')
process.umask(0o022)
const release=path.resolve('release',pkg.version)
fs.mkdirSync(release,{recursive:true})
const stage=fs.mkdtempSync(path.join(release,'.build-'))
const root=path.join(stage,'deb')
const out=path.join(root,'opt','Skippy')
const app=path.join(out,'resources','app')
function write(file,bytes){
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,bytes)
}
try{
  const runtime=path.dirname(require('electron'))
  fs.cpSync(runtime,out,{recursive:true,filter:f=>path.basename(f)!=='default_app.asar'})
  fs.renameSync(path.join(out,'electron'),path.join(out,'skippy'))
  write(path.join(app,'package.json'),JSON.stringify({
    name:pkg.name,productName:'Skippy',version:pkg.version,main:pkg.main,dependencies:pkg.dependencies
  }))
  for(const name of ['desktop','dist','vendor/linux-x64','vendor/docs','vendor/data','vendor/README.md'])
    fs.cpSync(name,path.join(app,name),{recursive:true})
  for(const [dir,entry] of Object.entries(lock.packages)){
    if(!dir||entry.dev)continue
    fs.cpSync(dir,path.join(app,dir),{recursive:true,filter:file=>
      !file.endsWith('.bare')&&(!file.includes('/prebuilds/')||file.split('/prebuilds/')[1].split('/')[0]==='linux-x64')})
  }
  for(const name of ['sodium-native','udx-native'])
    fs.accessSync(path.join(app,'node_modules',name,'prebuilds','linux-x64',name+'.node'))
  const icon=new Resvg(fs.readFileSync('public/bunny.svg'),{fitTo:{mode:'width',value:256}}).render().asPng()
  write(path.join(app,'skippy.png'),icon)
  let notices=''
  for(const dep of ['react','react-dom','scheduler','lucide-react','@fontsource-variable/inter','@fontsource-variable/manrope']){
    notices+=dep+'\n'+fs.readFileSync(path.join('node_modules',dep,'LICENSE'),'utf8')+'\n\n'
  }
  write(path.join(out,'UI-LICENSES.txt'),notices)
  fs.copyFileSync('README.md',path.join(out,'README.md'))
  // Normalize checkout permissions. Never install an elevated Electron helper.
  execFileSync('find',[out,'-type','f','-exec','chmod','0644','{}','+'])
  execFileSync('find',[out,'-type','d','-exec','chmod','0755','{}','+'])
  for(const file of ['skippy','chrome-sandbox','chrome_crashpad_handler','resources/app/vendor/linux-x64/tor'])
    fs.chmodSync(path.join(out,file),0o755)
  const archive='Skippy-linux-x64.tar.gz'
  execFileSync('tar',['--owner=0','--group=0','-I','gzip -3','-cf',path.join(stage,archive),'-C',path.dirname(out),'Skippy'])
  write(path.join(root,'usr/share/icons/hicolor/256x256/apps/skippy.png'),icon)
  write(path.join(root,'usr/share/applications/skippy.desktop'),`[Desktop Entry]
Type=Application
Name=Skippy
Comment=Private group voice calls and chat
Exec=/opt/Skippy/skippy
Icon=skippy
Terminal=false
Categories=Network;Chat;AudioVideo;
StartupWMClass=Skippy
`)
  fs.mkdirSync(path.join(root,'usr/bin'))
  fs.symlinkSync('/opt/Skippy/skippy',path.join(root,'usr/bin/skippy'))
  // Scope Ubuntu's Chromium user namespace permission to the root-owned install.
  write(path.join(root,'etc/apparmor.d/skippy'),`abi <abi/4.0>,
include <tunables/global>
profile skippy /opt/Skippy/skippy flags=(unconfined) {
  userns,
  include if exists <local/skippy>
}
`)
  const size=execFileSync('du',['-sk',root],{encoding:'utf8'}).split(/\s/)[0]
  write(path.join(root,'DEBIAN/control'),`Package: skippy
Version: ${pkg.version}
Architecture: amd64
Section: net
Priority: optional
Installed-Size: ${size}
Maintainer: Skippy Build <build@skippy.invalid>
Depends: libc6 (>= 2.35), libstdc++6, libgcc-s1, libatomic1, zlib1g, libglib2.0-0t64 | libglib2.0-0, libgtk-3-0t64 | libgtk-3-0, libnss3, libnspr4, libasound2t64 | libasound2, libpulse0, libsecret-1-0, libgbm1, libx11-6, libxext6, libxkbcommon0, libatk-bridge2.0-0t64 | libatk-bridge2.0-0, libcups2t64 | libcups2, libxcomposite1, libxdamage1, libxfixes3, libxrandr2, libxcb1, libdbus-1-3, libudev1, libexpat1
Recommends: gnome-keyring | ksecretd | kwalletmanager
Description: Invite-only voice calls and chat
 Account-free group calls, photos and experimental Stage rooms with Tor.
`)
  const deb='skippy_'+pkg.version+'_amd64.deb'
  execFileSync('dpkg-deb',['--root-owner-group','-Zgzip','-z3','--build',root,path.join(stage,deb)],{stdio:'inherit'})
  for(const file of [archive,deb])fs.renameSync(path.join(stage,file),path.join(release,file))
  console.log('Linux packages ready in',release)
}finally{
  fs.rmSync(stage,{recursive:true,force:true})
}
