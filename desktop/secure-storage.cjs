'use strict'
// Electron on Linux may report a basic_text fallback. Never accept it for identity data.
function requireSecureStorage(storage,platform=process.platform){
  if(platform==='linux'){
    if(!storage.isEncryptionAvailable() ||
       !['gnome_libsecret','kwallet','kwallet5','kwallet6'].includes(storage.getSelectedStorageBackend?.()))
      throw Error('Unlock GNOME Keyring or KWallet and restart Skippy to use saved data. You can still join as a guest.')
  }else if(!storage.isEncryptionAvailable())throw Error('System encryption is unavailable. Saved data is locked.')
}
module.exports={requireSecureStorage}
