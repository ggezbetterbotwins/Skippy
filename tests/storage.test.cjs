'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {requireSecureStorage}=require('../desktop/secure-storage.cjs')
test('Linux rejects unavailable, basic and unknown storage backends',()=>{
  const storage=(backend,active=true)=>({isEncryptionAvailable:()=>active,getSelectedStorageBackend:()=>backend})
  for(const name of ['basic_text','unknown',undefined,'future']){
    assert.throws(()=>requireSecureStorage(storage(name),'linux'),/Keyring/)
  }
  for(const name of ['gnome_libsecret','kwallet','kwallet5','kwallet6']){
    assert.throws(()=>requireSecureStorage(storage(name,false),'linux'),/Keyring/)
    requireSecureStorage(storage(name),'linux')
  }
  requireSecureStorage({isEncryptionAvailable:()=>true},'win32')
  assert.throws(()=>requireSecureStorage(storage(null,false),'win32'),/unavailable/)
})
